import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const ROOT = path.join(__dirname, '..', '..', '..');
const DATA = path.join(ROOT, '.data-e2e');
const DOC = '\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\\end{document}\n';

/** Takes the server its right to write this project's file and the collab snapshots, or gives it back. */
function writable(id: string, yes: boolean, file = 'main.tex') {
  const pending = path.join(DATA, '.pending-writes');
  fs.mkdirSync(pending, { recursive: true });
  for (const dir of [pending, path.join(ROOT, '.secrets-e2e', 'yjs')]) fs.chmodSync(dir, yes ? 0o755 : 0o555);
  const abs = path.join(DATA, 'projects', id, file);
  if (fs.existsSync(abs)) fs.chmodSync(abs, yes ? 0o644 : 0o444);
}

/** Closes the tab as a person does; whether it asked first. The question is answered with "leave". */
async function closeTab(page: Page): Promise<boolean> {
  let asked = false;
  page.once('dialog', (d) => { asked = d.type() === 'beforeunload'; void d.accept(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
  return asked;
}

test('a server that cannot write to its disk says so in every tab, loses nothing, and stores the text once it can', async ({ context, request }) => {
  test.skip(!!process.env.ALDINE_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const id = await createProject(request, 'Disk Refuses');
  const file = () => fs.readFileSync(path.join(DATA, 'projects', id, 'main.tex'), 'utf8');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
    const author = await context.newPage(), coauthor = await context.newPage();
    for (const p of [author, coauthor]) {
      await openProject(p, id);
      await expect(p.getByTestId('sync-status')).toHaveText('Saved');
    }

    writable(id, false);
    await author.locator('.cm-line', { hasText: 'First paragraph.' }).click();
    await author.keyboard.press('End');
    await author.keyboard.type(' Only in memory.');
    for (const p of [author, coauthor]) {
      await expect(p.getByTestId('sync-status')).toHaveText('Not saved');
      // read with the keyboard, not only in a tip under the pointer
      await p.getByTestId('sync-status').getByRole('button', { name: 'Not saved' }).press('Enter');
      await expect(p.getByTestId('toasts')).toContainText(/cannot write to its disk.*Keep this tab open and tell whoever runs the server/);
    }
    expect(file()).toBe(DOC);

    // someone who opens the project now is not shown an empty one
    const late = await context.newPage();
    await late.goto(`/p/${id}`);
    await expect(late.getByTestId('files-error')).toContainText('The file list could not be loaded');
    await expect(late.getByTestId('empty-project')).toHaveCount(0);
    await late.getByTestId('files-error-retry').press('Enter');
    await expect(late.getByTestId('files-error-retry')).toHaveText('Try again');
    await expect(late.getByTestId('files-error-retry')).toBeFocused();
    await expect(late.getByTestId('files-error')).toBeVisible();

    // the last tabs with the text close, and only then the disk works again
    expect(await closeTab(author)).toBe(true);
    expect(await closeTab(coauthor)).toBe(true);
    writable(id, true);
    await expect(late.locator('.cm-content')).toContainText('First paragraph. Only in memory.', { timeout: 30_000 });
    await expect(late.getByTestId('sync-status')).toHaveText('Saved', { timeout: 30_000 });
    await expect.poll(file, { timeout: 30_000 }).toBe(DOC.replace('First paragraph.', 'First paragraph. Only in memory.'));
    await expect(late.locator('.cm-content')).toBeFocused(); // the button is gone
    expect(await closeTab(late)).toBe(false);
  } finally {
    writable(id, true);
    await cleanup(request, id);
  }
});

test('while the file list cannot be loaded, a file opened from a comment stays open, and retries raise no notices', async ({ context, request }) => {
  test.skip(!!process.env.ALDINE_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const id = await createProject(request, 'Disk Refuses Comment');
  const from = DOC.indexOf('First');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'figure.svg', content: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' } });
    const c = await (await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from, to: from + 5, quote: 'First' }, body: 'Look here' } })).json();
    const author = await context.newPage();
    await openProject(author, id);
    await expect(author.getByTestId('sync-status')).toHaveText('Saved');
    writable(id, false);
    await author.locator('.cm-line', { hasText: 'First paragraph.' }).click();
    await author.keyboard.press('End');
    await author.keyboard.type(' Author.');
    await expect(author.getByTestId('sync-status')).toHaveText('Not saved');
    // nothing hides it: closing would still ask
    await author.getByTestId('source-only').click();
    await author.getByTestId('file-figure.svg').click();
    await expect(author.locator('.cm-content')).toHaveCount(0);
    await expect(author.getByTestId('sync-status')).toHaveText('Not saved');

    const late = await context.newPage();
    let lists = 0;
    late.on('request', (r) => { if (r.url().includes('/files?')) lists++; });
    await late.goto(`/p/${id}`);
    await expect(late.getByTestId('files-error')).toBeVisible();
    await late.getByTestId('tab-review').click();
    await late.getByTestId(`comment-${c.id}`).getByRole('button', { name: /First/ }).click();
    await expect(late.locator('.cm-content')).toContainText('First paragraph. Author.');
    // the comment's words are selected a moment after the file is there; typing before that would replace them
    await expect.poll(() => late.evaluate(() => getSelection()?.toString())).toBe('First');
    await late.locator('.cm-line', { hasText: 'First paragraph.' }).click();
    await late.keyboard.press('End');
    await late.keyboard.type(' Late');
    const before = lists;
    await expect.poll(() => lists, { timeout: 20_000 }).toBeGreaterThan(before + 1);
    await late.keyboard.type(' comer.');
    await expect(late.locator('.cm-content')).toContainText('First paragraph. Author. Late comer.');

    // the server cannot be reached at all: the page says that, once, and not the disk
    await late.getByTestId('tab-files').click();
    await expect(late.getByTestId('files-failed')).toBeVisible();
    const other = await context.newPage();
    await other.goto(`/p/${id}`);
    await expect(other.getByTestId('files-error')).toBeVisible();
    let refused = 0;
    await other.route('**/api/**', (r) => { if (/\/files\?/.test(r.request().url())) refused++; return r.abort(); });
    await expect.poll(() => refused, { timeout: 20_000 }).toBeGreaterThan(1);
    await expect(other.getByTestId('files-error')).toContainText('Could not reach the server');
    await expect(other.getByTestId('files-error')).not.toContainText('disk');
    await expect(other.locator('.toast[data-kind="error"]').filter({ hasText: 'refresh the project' })).toHaveCount(0);
    await other.close();

    writable(id, true);
    await expect(late.getByTestId('files-failed')).toHaveCount(0, { timeout: 30_000 });
    await expect(late.locator('.cm-content')).toContainText('First paragraph. Author. Late comer.');
    await expect.poll(() => fs.readFileSync(path.join(DATA, 'projects', id, 'main.tex'), 'utf8'), { timeout: 30_000 }).toBe(DOC.replace('First paragraph.', 'First paragraph. Author. Late comer.'));
  } finally {
    writable(id, true);
    await cleanup(request, id);
  }
});

test.describe('a file with edits the server cannot save', () => {
  test.skip(!!process.env.ALDINE_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const PART = 'Second file.\n';

  async function openPart(page: Page, id: string) {
    await openProject(page, id);
    await page.getByTestId('file-part.tex').click();
    await expect(page.locator('.cm-content')).toContainText('Second file.');
  }
  async function typeUnsaved(page: Page, id: string) {
    writable(id, false, 'part.tex');
    await page.locator('.cm-line', { hasText: 'Second file.' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Unsaved.');
    await expect(page.getByTestId('sync-status')).toHaveText('Not saved');
  }

  test('deleting it says what is lost, and only the co-author is asked about the edits afterwards', async ({ context, request }) => {
    const id = await createProject(request, 'Disk Refuses Delete');
    const part = path.join(DATA, 'projects', id, 'part.tex');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'part.tex', content: PART } });
      const author = await context.newPage(), coauthor = await context.newPage();
      await openPart(author, id);
      await openPart(coauthor, id);
      await typeUnsaved(author, id);
      await expect(coauthor.getByTestId('sync-status')).toHaveText('Not saved');

      await author.getByTestId('file-part.tex').click({ button: 'right' });
      await author.getByTestId('file-menu-delete').click();
      await expect(author.getByTestId('app-dialog')).toContainText('the latest edits to this file will be lost. The project history may still have an earlier version.');
      await author.getByTestId('dialog-confirm').click();
      await expect(author.getByTestId('toasts')).toContainText('Deleted part.tex');
      await expect(author.getByTestId('delete-undo')).toHaveCount(0);
      expect(fs.existsSync(part)).toBe(false);
      writable(id, true);

      await expect(author.getByTestId('sync-status')).toHaveText('Saved', { timeout: 30_000 });
      await expect(coauthor.getByTestId('deleted-file-banner')).toContainText('It has edits that are saved nowhere else.', { timeout: 40_000 });
      await expect(coauthor.locator('.cm-content')).toContainText('Unsaved.');
      await coauthor.getByTestId('deleted-file-close').click();
      await expect(coauthor.getByTestId('app-dialog')).toContainText('edits to part.tex could not be saved', { timeout: 40_000 });
      // by now this person would have been asked as well
      await expect(author.getByTestId('app-dialog')).toHaveCount(0);
      await expect(author.getByTestId('unsent-edits')).toHaveCount(0);
      await coauthor.getByRole('button', { name: 'Discard' }).click();
      await coauthor.waitForTimeout(8000);
      await expect(coauthor.getByTestId('app-dialog')).toHaveCount(0); // asked once
      await expect(coauthor.getByTestId('sync-status')).toHaveText('Saved');

      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'part.tex', content: 'Made again.\n' } });
      await author.getByTestId('file-part.tex').click();
      await expect(author.locator('.cm-content')).toContainText('Made again.');
      await author.locator('.cm-line', { hasText: 'Made again.' }).click();
      await author.keyboard.press('End');
      await author.keyboard.type(' And edited.');
      await expect.poll(() => fs.readFileSync(part, 'utf8'), { timeout: 20_000 }).toBe('Made again. And edited.\n');
      expect(await closeTab(author)).toBe(false);
    } finally {
      writable(id, true, 'part.tex');
      await cleanup(request, id);
    }
  });

  test('deleted and brought back by someone else at once, it connects again', async ({ context, request }) => {
    const id = await createProject(request, 'Disk Refuses Undo');
    const part = path.join(DATA, 'projects', id, 'part.tex');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'part.tex', content: PART } });
      const author = await context.newPage();
      await openPart(author, id);
      await typeUnsaved(author, id);
      const { commit } = await (await request.delete(`/api/projects/${id}/file?branch=main&path=part.tex`)).json();
      expect(commit).toBeTruthy();
      await author.waitForTimeout(500); // its connection is refused by now
      expect((await request.post(`/api/projects/${id}/revert`, { data: { branch: 'main', hashes: [commit] } })).ok()).toBe(true);
      writable(id, true, 'part.tex');
      // the text goes back into the file, or the person is asked to take it
      const asks = author.getByTestId('app-dialog');
      await expect.poll(async () => (await asks.count()) > 0 || fs.readFileSync(part, 'utf8').includes('Unsaved.'), { timeout: 60_000 }).toBe(true);
      if (await asks.count()) {
        await expect(asks).toContainText('edits to part.tex could not be saved');
        await asks.getByRole('button', { name: 'Discard' }).click();
      }
      await expect(author.getByTestId('sync-status')).toHaveText('Saved', { timeout: 30_000 });
      await author.getByTestId('file-part.tex').click();
      await expect(author.locator('.cm-content')).toContainText('Second file.');
      await expect(author.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    } finally {
      writable(id, true, 'part.tex');
      await cleanup(request, id);
    }
  });
});
