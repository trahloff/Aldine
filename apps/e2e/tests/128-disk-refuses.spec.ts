import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const ROOT = path.join(__dirname, '..', '..', '..');
const DATA = path.join(ROOT, '.data-e2e');
const DOC = '\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\\end{document}\n';

/** Takes the server its right to write this project's file and the collab snapshots, or gives it back. */
function writable(id: string, yes: boolean) {
  const pending = path.join(DATA, '.pending-writes');
  fs.mkdirSync(pending, { recursive: true });
  for (const dir of [pending, path.join(ROOT, '.secrets-e2e', 'yjs')]) fs.chmodSync(dir, yes ? 0o755 : 0o555);
  fs.chmodSync(path.join(DATA, 'projects', id, 'main.tex'), yes ? 0o644 : 0o444);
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
      await expect(p.getByTestId('sync-status')).toHaveAttribute('data-tip', /cannot write to its disk.*Keep this tab open and tell whoever runs the server/);
    }
    expect(file()).toBe(DOC);

    // someone who opens the project now is not shown an empty one
    const late = await context.newPage();
    await late.goto(`/p/${id}`);
    await expect(late.getByTestId('files-error')).toContainText('The file list could not be loaded');
    await expect(late.getByTestId('empty-project')).toHaveCount(0);
    await late.getByTestId('files-error-retry').click();
    await expect(late.getByTestId('files-error-retry')).toHaveText('Try again');
    await expect(late.getByTestId('files-error')).toBeVisible();

    // the last tabs with the text close, and only then the disk works again
    expect(await closeTab(author)).toBe(true);
    expect(await closeTab(coauthor)).toBe(true);
    writable(id, true);
    await expect(late.locator('.cm-content')).toContainText('First paragraph. Only in memory.', { timeout: 30_000 });
    await expect(late.getByTestId('sync-status')).toHaveText('Saved', { timeout: 30_000 });
    await expect.poll(file, { timeout: 30_000 }).toBe(DOC.replace('First paragraph.', 'First paragraph. Only in memory.'));
    expect(await closeTab(late)).toBe(false);
  } finally {
    writable(id, true);
    await cleanup(request, id);
  }
});
