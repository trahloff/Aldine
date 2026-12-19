import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, typeset, cleanup } from './helpers';

const put = (request: APIRequestContext, id: string, path: string, content: string) =>
  request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
const listing = async (request: APIRequestContext, id: string): Promise<string[]> => {
  const { files } = (await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: { path: string; type: string }[] };
  return files.filter((f) => f.type === 'file').map((f) => f.path);
};
const withoutAutoTypeset = (page: Page) => page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));

/**
 * The sidebar's panels share one head (name and actions) and one body
 * (design audit 2026-12, batch 5b): the + menu of Files, History's
 * checkpoint field, a thread's … menu and the problems list's divider.
 */
test.describe('sidebar panels', () => {
  test('Files: the + menu opens from the keyboard and each item does its job; the drop hint only while the project is nearly empty', async ({ page, request }) => {
    const id = await createProject(request, 'Panel Files');
    try {
      for (const p of (await listing(request, id)).filter((p) => p !== 'main.tex')) {
        expect((await request.delete(`/api/projects/${id}/file?branch=main&path=${encodeURIComponent(p)}`)).ok()).toBe(true);
      }
      await openProject(page, id);
      const files = page.getByRole('region', { name: 'Files' });
      await expect(files.getByRole('heading', { name: 'Files' })).toBeVisible();
      // one file: the hint teaches the drop
      await expect(page.getByTestId('tree-drop-hint')).toBeVisible();

      const add = page.getByTestId('tree-add');
      await add.focus();
      await add.press('Enter');
      const menu = page.getByTestId('tree-add-menu');
      await expect(menu).toBeVisible();
      await expect(page.getByTestId('new-file')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('new-folder')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(add).toBeFocused();

      // New file
      await add.press('Enter');
      await page.keyboard.press('Enter');
      const name = page.getByTestId('new-file-name');
      await expect(name).toBeFocused();
      await name.fill('notes.tex');
      await name.press('Enter');
      await expect(page.getByTestId('file-notes.tex')).toBeVisible();
      // two files: the hint is gone
      await expect(page.getByTestId('tree-drop-hint')).toHaveCount(0);

      // New folder
      await add.click();
      await page.getByTestId('new-folder').click();
      await expect(page.getByTestId('new-folder-name')).toBeFocused();
      await page.getByTestId('new-folder-name').press('Escape');

      // Upload files and Upload a folder open the system's pickers
      await add.click();
      let chooser = page.waitForEvent('filechooser');
      await page.getByTestId('upload-file').click();
      expect((await chooser).isMultiple()).toBe(true);
      await add.click();
      chooser = page.waitForEvent('filechooser');
      await page.getByTestId('upload-folder').click();
      await chooser;
      expect(await page.getByTestId('upload-folder-input').evaluate((el: HTMLInputElement) => el.webkitdirectory)).toBe(true);
    } finally { await cleanup(request, id); }
  });

  test('History: + opens the checkpoint field, Escape or a second + closes it, a save hands the keyboard back to +', async ({ page, request }) => {
    const id = await createProject(request, 'Panel History');
    try {
      await openProject(page, id);
      await openSidebarTab(page, 'history');
      const plus = page.getByTestId('history-new-checkpoint');
      await expect(page.getByTestId('commit-message')).toHaveCount(0);
      await expect(plus).toHaveAttribute('aria-expanded', 'false');

      await plus.click();
      await expect(page.getByTestId('commit-message')).toBeFocused();
      await expect(plus).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('commit-message')).toHaveCount(0);
      await expect(plus).toBeFocused();
      await expect(plus).toHaveAttribute('aria-expanded', 'false');

      // a second + on the empty field takes it away
      await plus.click();
      await expect(page.getByTestId('commit-message')).toBeVisible();
      await plus.click();
      await expect(page.getByTestId('commit-message')).toHaveCount(0);
      await expect(plus).toHaveAttribute('aria-expanded', 'false');

      await put(request, id, 'main.tex', '\\documentclass{article}\\begin{document}Changed.\\end{document}\n');
      await plus.click();
      await page.getByTestId('commit-message').fill('Named one');
      await page.getByTestId('commit-message').press('Enter');
      await expect(page.getByTestId('history-panel')).toContainText('Named one', { timeout: 10_000 });
      await expect(page.getByTestId('commit-message')).toHaveCount(0);
      await expect(plus).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('History: a long list of checkpoints scrolls inside the panel, never the page', async ({ page, request }) => {
    const id = await createProject(request, 'Panel History Long');
    try {
      for (let i = 0; i < 40; i++) {
        await put(request, id, 'main.tex', `\\documentclass{article}\\begin{document}Version ${i}.\\end{document}\n`);
        expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: `Checkpoint ${i}` } })).ok()).toBe(true);
      }
      await page.setViewportSize({ width: 1280, height: 600 });
      await openProject(page, id);
      await openSidebarTab(page, 'history');
      await expect(page.getByTestId('checkpoint-mark').nth(20)).toBeAttached({ timeout: 10_000 });
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(2);
    } finally { await cleanup(request, id); }
  });

  test('Comments: a thread is deleted from its … menu', async ({ page, request }) => {
    const id = await createProject(request, 'Panel Comments');
    try {
      const res = await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 9, quote: '\\document' }, body: 'Drop this?' } });
      expect(res.ok()).toBe(true);
      const { id: cid } = await res.json();
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await expect(page.getByRole('region', { name: 'Comments' }).getByRole('heading', { name: 'Comments' })).toBeVisible();
      await expect(page.getByTestId(`comment-${cid}`)).toBeVisible();
      await page.getByTestId(`thread-more-${cid}`).click();
      await expect(page.getByTestId(`thread-more-${cid}-menu`)).toBeVisible();
      await page.getByTestId(`delete-${cid}`).click();
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId(`comment-${cid}`)).toHaveCount(0);
      await expect(page.getByTestId('review-empty')).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  test('Problems: the divider over the list changes its height from the keyboard, and the height is kept', async ({ page, request }) => {
    const id = await createProject(request, 'Panel Problems');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\end{document}\n');
      await withoutAutoTypeset(page);
      await page.addInitScript(() => window.localStorage.removeItem('aldine.problemsHeight'));
      await openProject(page, id);
      await typeset(page);
      const list = page.getByTestId('errors-panel');
      await expect(list).toHaveAttribute('data-open', 'true', { timeout: 60_000 });
      const resizer = page.getByTestId('problems-resizer');
      await expect(resizer).toHaveAttribute('aria-orientation', 'horizontal');
      // as tall as one problem needs, under the 200px it may take before a resize
      const before = (await list.boundingBox())!.height;
      expect(before).toBeLessThan(200);
      // a step up from what is drawn, never from under the 96px least
      const after = Math.max(96, Math.round(before)) + 16;
      await resizer.focus();
      await page.keyboard.press('ArrowUp');
      await expect.poll(async () => Math.round((await list.boundingBox())!.height)).toBe(after);
      expect(Number(await resizer.getAttribute('aria-valuenow'))).toBeLessThanOrEqual(Number(await resizer.getAttribute('aria-valuemax')));
      await expect.poll(() => page.evaluate(() => window.localStorage.getItem('aldine.problemsHeight'))).toBe(String(after));
      // the toggle reads as two parts
      await expect(page.getByTestId('errors-toggle')).toHaveText(/^Problems, 1 error$/);
    } finally { await cleanup(request, id); }
  });

  test('Problems: a stored height out of range is clamped; the sign-off is said on the error TeX stopped at', async ({ page, request }) => {
    const id = await createProject(request, 'Panel Problems Stop');
    try {
      // a brace never closed: TeX runs off the end of the file, then signs off
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\textbf{oops\n');
      await withoutAutoTypeset(page);
      await page.addInitScript(() => window.localStorage.setItem('aldine.problemsHeight', '99999'));
      await openProject(page, id);
      await typeset(page);
      const list = page.getByTestId('errors-panel');
      await expect(list).toHaveAttribute('data-open', 'true', { timeout: 60_000 });
      const resizer = page.getByTestId('problems-resizer');
      const now = Number(await resizer.getAttribute('aria-valuenow'));
      expect(now).toBe(Number(await resizer.getAttribute('aria-valuemax')));
      expect((await list.boundingBox())!.height).toBeLessThanOrEqual(Math.round(page.viewportSize()!.height * 0.6) + 1);
      // the sign-off is no row of its own: the last real error says TeX stopped there, with no PDF
      await expect(list.locator('.errors__row').filter({ hasText: /^.*Emergency stop/ })).toHaveCount(0);
      const stopped = page.getByTestId('problem-stopped');
      await expect(stopped).toHaveCount(1);
      await expect(stopped).toHaveText('TeX stopped at this error and produced no PDF.');
      await expect(list.locator('.errors__row', { has: stopped })).not.toContainText('undefinedmacro');
    } finally { await cleanup(request, id); }
  });

  test('Problems: too small a stored height comes back as the least, and on a phone the head\'s actions are a menu', async ({ page, request }) => {
    const id = await createProject(request, 'Panel Problems Phone');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\end{document}\n');
      await withoutAutoTypeset(page);
      await page.addInitScript(() => window.localStorage.setItem('aldine.problemsHeight', '10'));
      await openProject(page, id);
      await typeset(page);
      await expect(page.getByTestId('errors-panel')).toHaveAttribute('data-open', 'true', { timeout: 60_000 });
      await expect(page.getByTestId('problems-resizer')).toHaveAttribute('aria-valuenow', '96');

      await page.setViewportSize({ width: 390, height: 844 });
      await expect(page.getByTestId('editor-shell')).toHaveClass(/editor-shell--phone/);
      // a phone's sidebar is an overlay: fold it to reach the code's pane
      const scrim = page.getByTestId('sidebar-scrim');
      if (await scrim.isVisible()) await scrim.click({ position: { x: 380, y: 400 } });
      const more = page.getByTestId('problems-more');
      await expect(more).toBeVisible();
      await expect(page.getByTestId('view-log')).toHaveCount(0);
      // the head stays one row
      const head = (await page.locator('.errors__head').boundingBox())!;
      expect(head.height).toBeLessThan(60);
      await more.click();
      await expect(page.getByTestId('problems-more-menu')).toBeVisible();
      await page.getByTestId('view-log').click();
      await expect(page.getByTestId('log-view')).toContainText(/Undefined control sequence|undefinedmacro/i);
    } finally { await cleanup(request, id); }
  });
});
