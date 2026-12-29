import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const ROOT = path.join(__dirname, '..', '..', '..');
const DATA = path.join(ROOT, '.data-e2e');
const DOC = '\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\\end{document}\n';

/** Closes the tab as a person does; whether it asked first. */
async function closeTab(page: Page): Promise<boolean> {
  let asked = false;
  page.once('dialog', (d) => { asked = d.type() === 'beforeunload'; void d.accept(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
  return asked;
}

test('a merge that fails halfway and cannot be taken back: open tabs never say Saved, say why, and store the text once the project opens', async ({ context, request }) => {
  test.skip(!!process.env.ALDINE_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const id = await createProject(request, 'Shut While Open');
  const dir = path.join(DATA, 'projects', id), pending = path.join(DATA, '.pending-writes');
  const file = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
  // Git writes a/one.txt and is refused b/two.txt; nothing can be prepared to put a/one.txt back.
  const refuse = (yes: boolean) => { fs.mkdirSync(pending, { recursive: true }); for (const d of [path.join(dir, 'b'), pending]) if (fs.existsSync(d)) fs.chmodSync(d, yes ? 0o555 : 0o755); };
  const put = (branch: string, p: string, content: string) => request.put(`/api/projects/${id}/file`, { data: { branch, path: p, content } });
  try {
    for (const [p, content] of [['main.tex', DOC], ['a/one.txt', 'Old.\n'], ['b/two.txt', 'Old.\n']]) expect((await put('main', p, content)).ok()).toBe(true);
    expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Start' } })).ok()).toBe(true);
    expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'draft', from: 'main' } })).ok()).toBe(true);
    for (const p of ['a/one.txt', 'b/two.txt']) expect((await put('draft', p, 'New.\n')).ok()).toBe(true);
    const author = await context.newPage(), coauthor = await context.newPage();
    for (const p of [author, coauthor]) {
      await openProject(p, id);
      await expect(p.getByTestId('sync-status')).toHaveText('Saved');
    }

    refuse(true);
    const merged = await request.post(`/api/projects/${id}/merge`, { data: { from: 'draft', into: 'main' } });
    expect(await merged.text()).toContain('cannot yet put back this project’s files');
    expect(file('a/one.txt')).toBe('New.\n');
    for (const p of [author, coauthor]) {
      await expect(p.getByTestId('sync-status')).toHaveText('Not saved');
      await expect(p.getByTestId('toasts')).toContainText('The server cannot yet put back this project’s files');
    }
    await author.locator('.cm-line', { hasText: 'First paragraph.' }).click();
    await author.keyboard.press('End');
    await author.keyboard.type(' Typed meanwhile.');
    await expect(coauthor.locator('.cm-content')).toContainText('Typed meanwhile.');
    // longer than any save takes
    const until = Date.now() + 12_000;
    while (Date.now() < until) {
      for (const p of [author, coauthor]) expect(await p.getByTestId('sync-status').textContent()).toContain('Not saved');
      await author.waitForTimeout(500);
    }
    expect(file('main.tex')).toBe(DOC);
    expect(await closeTab(coauthor)).toBe(true);

    await author.evaluate(() => { (window as unknown as { same: boolean }).same = true; });
    refuse(false);
    await expect(author.getByTestId('sync-status')).toHaveText('Saved', { timeout: 60_000 });
    await expect(author.getByTestId('toasts').getByText('cannot yet put back')).toHaveCount(0);
    expect(await author.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true);
    await expect.poll(() => file('main.tex')).toBe(DOC.replace('First paragraph.', 'First paragraph. Typed meanwhile.'));
    expect(file('a/one.txt')).toBe('Old.\n');
    await expect(author.locator('.cm-content')).toContainText('First paragraph. Typed meanwhile.');
    expect(await closeTab(author)).toBe(false);
  } finally {
    refuse(false);
    await cleanup(request, id);
  }
});
