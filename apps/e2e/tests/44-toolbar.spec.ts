import { test, expect } from '../fixtures';
import { createProject, createPaperProject, openProject, expectTypesetOk, cleanup } from './helpers';

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

/**
 * The editor's top bar keeps one control per job: the branch pill carries the
 * git controls, Share carries the downloads, settings carries the engine, and
 * the preview header holds what belongs to the PDF.
 */
test.describe('editor toolbar', () => {
  test('one branch pill; publishing lives in its menu, downloads beside the PDF', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Toolbar Pill');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await expect(page.getByTestId('branch-menu')).toHaveCount(1);
      await expect(page.getByTestId('remote-publish-open')).toHaveCount(0);
      await expect(page.getByTestId('engine-select')).toHaveCount(0);
      await expect(page.getByTestId('download-pdf')).toHaveCount(0);

      await page.getByTestId('branch-menu').click();
      await page.getByTestId('remote-publish-open').click();
      await expect(page.getByTestId('remote-publish')).toBeVisible();
      await page.keyboard.press('Escape');

      // Share is about access; without accounts it says so and offers the address
      await page.getByTestId('share-project').click();
      await expect(page.getByTestId('share-not-owner')).toContainText('no accounts');
      await expect(page.getByTestId('share-modal').getByTestId('download-pdf')).toHaveCount(0);
      await page.getByTestId('share-done').click();
      await page.getByTestId('pdf-download').click();
      const downloads = page.getByTestId('pdf-download-menu');
      await expect(downloads.getByTestId('download-pdf')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(downloads.getByTestId('download-zip')).toBeVisible();
      await page.keyboard.press('Escape');

      // the preview header holds the PDF's own controls, and no title
      const preview = page.locator('.pane--preview .pane__header');
      await expect(preview.getByTestId('jump-to-pdf')).toBeVisible();
      await expect(preview.getByTestId('word-count')).toContainText(/\d+ words/);
      await expect(preview).not.toContainText('Preview');
    } finally { await cleanup(request, id); }
  });

  test('the comment shortcut opens the composer on the selection', async ({ page, request }) => {
    const id = await createProject(request, 'Comment Shortcut');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'PLACEHOLDER needs a word.\n' } });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('PLACEHOLDER', { timeout: 10_000 });
      // a glyph button: the shortcut is in its tooltip, not drawn inside it
      await expect(page.getByTestId('add-comment')).toHaveAttribute('data-tip-keys', /⇧⌘M|Ctrl\+Shift\+M/);
      await expect(page.getByTestId('add-comment')).toHaveAccessibleName('Comment');

      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
      await expect.poll(async () => await page.evaluate(() => window.getSelection()?.toString())).toBe('PLACEHOLDER');
      await page.keyboard.press(`${mod}+Shift+m`);
      await expect(page.getByTestId('comment-composer')).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  test('one control height, the editing mode on the centre whatever the name, the sidebar toggle in one place', async ({ page, request }) => {
    const id = await createProject(request, 'Short');
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openProject(page, id);
      const centre = async () => { const b = (await page.getByTestId('mode-toggle').boundingBox())!; return b.x + b.width / 2; };
      expect(Math.abs(await centre() - 720), 'the mode switch sits on the window centre').toBeLessThanOrEqual(1);
      // narrower, the search field gives way and the switch stays on the centre
      await page.setViewportSize({ width: 1280, height: 900 });
      await expect.poll(async () => Math.abs(await centre() - 640)).toBeLessThanOrEqual(1);
      // a field too narrow for its label says "Search", not half of the label
      const label = page.getByTestId('palette-open').locator('.palette-trigger__label:visible');
      await expect(label).toHaveCount(1);
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.setViewportSize({ width: 1440, height: 900 });
      // every control in the bar is 28px tall
      for (const t of ['back-to-projects', 'sidebar-collapse', 'branch-menu', 'mode-toggle', 'palette-open', 'share-project', 'project-settings-open', 'add-comment', 'pane-layout', 'typeset-button']) {
        expect(Math.round((await page.getByTestId(t).boundingBox())!.height), t).toBe(28);
      }
      // icons have no fill; Share, a word, has the branch control's
      const fill = (t: string) => page.getByTestId(t).evaluate((el) => getComputedStyle(el).backgroundColor);
      for (const t of ['back-to-projects', 'sidebar-collapse', 'project-settings-open', 'add-comment']) expect(await fill(t), t).toBe('rgba(0, 0, 0, 0)');
      expect(await fill('share-project')).toBe(await fill('branch-menu'));
      expect(await fill('share-project')).not.toBe('rgba(0, 0, 0, 0)');
      // a long name leaves the switch where it was
      const name = page.getByTestId('project-name');
      await name.click();
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.type('A much longer project name than the one before it');
      await page.keyboard.press('Enter');
      await expect(name).toHaveText('A much longer project name than the one before it');
      // saved in place: the keyboard stays on the name
      await expect(name).toBeFocused();
      await expect.poll(async () => (await (await request.get(`/api/projects/${id}`)).json()).name).toBe('A much longer project name than the one before it');
      expect(Math.abs(await centre() - 720)).toBeLessThanOrEqual(1);
      // Escape restores the name and keeps the keyboard on it
      await name.click();
      await page.keyboard.type(' typo');
      await page.keyboard.press('Escape');
      await expect(name).toHaveText('A much longer project name than the one before it');
      await expect(name).toBeFocused();

      // the sidebar toggle: the same place and the same focus, folded or not, and no rail
      const toggle = page.getByTestId('sidebar-collapse');
      const at = (await toggle.boundingBox())!;
      await toggle.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('sidebar')).toBeHidden();
      const expand = page.getByTestId('sidebar-expand');
      await expect(expand).toBeFocused();
      await expect(expand).toHaveAttribute('aria-expanded', 'false');
      await expect(expand).toHaveAccessibleName('Sidebar');
      expect((await expand.boundingBox())!.x).toBe(at.x);
      await expect(page.locator('.sidebar-rail')).toHaveCount(0);
      const editor = (await page.locator('.pane--editor').boundingBox())!;
      expect(editor.x, 'the editor starts at the window edge').toBeLessThanOrEqual(1);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await expect(page.getByTestId('sidebar-collapse')).toBeFocused();
    } finally {
      await page.evaluate(() => localStorage.removeItem('aldine.sidebarHidden')).catch(() => {});
      await cleanup(request, id);
    }
  });

  test('opening a project shows its frame while it loads, then the caret is in the code', async ({ page, request }) => {
    const id = await createProject(request, 'Frame First');
    try {
      await page.route(`**/api/projects/${id}`, async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
      await page.goto(`/p/${id}`);
      const frame = page.getByTestId('editor-loading');
      await expect(frame).toBeVisible();
      await expect(frame.getByRole('button', { name: 'Back to projects' })).toBeVisible();
      await expect(frame.locator('.pane__header')).toHaveCount(2);
      await expect(frame.getByRole('status')).toHaveText('Opening project…');
      await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 15_000 });
      await expect(frame).toHaveCount(0);
      await expect(page.locator('.cm-content')).toBeFocused({ timeout: 15_000 });
    } finally {
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await cleanup(request, id);
    }
  });

  test('people joining narrow the search field and move no button', async ({ page, browser, request }) => {
    const id = await createProject(request, 'Peers Arrive');
    const others = [await browser.newContext(), await browser.newContext()];
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openProject(page, id);
      await expect(page.getByTestId('presence')).toHaveCount(0);
      const x = async (t: string) => Math.round((await page.getByTestId(t).boundingBox())!.x);
      const before = { share: await x('share-project'), mode: await x('mode-toggle') };
      for (const [i, ctx] of others.entries()) {
        await ctx.addInitScript((n) => localStorage.setItem('aldine.name', n), `Peer ${i + 1}`);
        await openProject(await ctx.newPage(), id);
        await expect(page.getByTestId('presence').locator('.presence__avatar')).toHaveCount(i + 1, { timeout: 15_000 });
        expect(await x('share-project'), 'Share stays where it was').toBe(before.share);
        expect(await x('mode-toggle'), 'and so does the mode switch').toBe(before.mode);
      }
    } finally {
      for (const ctx of others) await ctx.close();
      await cleanup(request, id);
    }
  });

  test('a fast open shows no frame in between', async ({ page, request }) => {
    const id = await createProject(request, 'Frame Never');
    try {
      await page.addInitScript(() => {
        new MutationObserver(() => { if (document.querySelector('[data-testid="editor-loading"]')) (window as unknown as { sawFrame: boolean }).sawFrame = true; })
          .observe(document, { childList: true, subtree: true });
      });
      await openProject(page, id);
      expect(await page.evaluate(() => (window as unknown as { sawFrame?: boolean }).sawFrame ?? false)).toBe(false);
    } finally { await cleanup(request, id); }
  });

  test('plugin panels share one More tab', async ({ page, request }) => {
    const id = await createProject(request, 'More Tab');
    try {
      // the narrowest sidebar has room for the pinned tabs only
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarWidth', '180'));
      await openProject(page, id);
      const more = page.getByTestId('tab-more');
      await expect(more).toBeVisible({ timeout: 15_000 });
      // a ⋯ until one of its panels is open
      await expect(more).toHaveAttribute('aria-label', 'More panels');
      await more.click();
      await expect(page.getByTestId('tab-more-menu')).toBeVisible();
      await page.getByTestId('tab-plugin:zotero').click();
      await expect(page.getByTestId('tab-more-menu')).toHaveCount(0);
      await expect(page.getByTestId('zotero-panel')).toBeVisible();
      // the tab names the panel it shows, in its label and tooltip
      await expect(more).toHaveAttribute('aria-label', 'More panels: Zotero');
      await expect(more).toHaveAttribute('aria-selected', 'true');
    } finally { await cleanup(request, id); }
  });
});

test.describe('preview header', () => {
  test('stays one row in a 1024 px window, like the editor header beside it', async ({ page, request }) => {
    const id = await createProject(request, 'Narrow Preview Header');
    try {
      // two-digit page count, the widest the header gets in practice
      const pages = Array.from({ length: 25 }, (_, i) => `\\section{Part ${i + 1}}\nWords on page ${i + 1}.\n\\newpage\n`).join('');
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: `\\documentclass{article}\n\\usepackage{hyperref}\n\\begin{document}\n${pages}\\end{document}\n` } })).ok()).toBeTruthy();
      await page.setViewportSize({ width: 1024, height: 700 });
      await openProject(page, id);
      const header = page.locator('.pane--preview > .pane__header');
      await expect(header).toBeVisible({ timeout: 15_000 });
      // typeset: the status then carries the time and the page count
      await expectTypesetOk(page);
      const bookmarks = header.getByTestId('pdf-outline-toggle');
      await expect(bookmarks).toBeVisible();
      await expect(bookmarks).toHaveCSS('width', '24px');
      await expect(bookmarks).toHaveCSS('padding', '0px');
      const m = await header.evaluate((el) => ({
        pane: Math.round(el.getBoundingClientRect().width),
        height: Math.round(el.getBoundingClientRect().height),
        overflow: el.scrollWidth > el.clientWidth + 1,
        kids: [...el.children].map((c) => `${c.className || c.tagName}:${Math.round(c.getBoundingClientRect().width)}:${(c.textContent || '').trim().slice(0, 30)}`),
      }));
      console.log('preview header', JSON.stringify(m));
      expect(m.height, JSON.stringify(m)).toBeLessThanOrEqual(36);
      expect(m.overflow, JSON.stringify(m)).toBe(false);
      // the compact toggles fit in that row too
      for (const testId of ['jump-to-pdf', 'jump-to-source', 'pdf-outline-toggle', 'pdf-dark-toggle', 'pdf-download']) {
        const box = await header.getByTestId(testId).boundingBox();
        const row = (await header.boundingBox())!;
        expect(box, testId).not.toBeNull();
        expect(box!.x + box!.width, testId).toBeLessThanOrEqual(row.x + row.width + 0.5);
        expect(box!.y + box!.height, testId).toBeLessThanOrEqual(row.y + row.height + 0.5);
      }
      expect(Math.round((await header.getByTestId('pdf-dark-toggle').boundingBox())!.width)).toBe(24);
    } finally {
      await cleanup(request, id);
    }
  });

  test('the palette cuts a long path in its folders and keeps the file name whole', async ({ page, request }) => {
    const id = await createProject(request, 'Palette Paths');
    try {
      // longer than a 600px palette row in any font, so the folders must give way
      const file = 'sections/introduction_and_motivation/a_really_quite_long_descriptive_folder/with_one_more_long_folder_inside_it/file_74_final.tex';
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: file, content: 'x\n' } })).ok()).toBeTruthy();
      await page.setViewportSize({ width: 1024, height: 700 });
      await openProject(page, id);
      await page.keyboard.press('ControlOrMeta+k');
      await page.getByTestId('palette-input').fill('file_74');
      const row = page.getByTestId(`palette-item-open-${file}`);
      await expect(row).toBeVisible();
      const m = await row.evaluate((el) => {
        const base = el.querySelector('.palette__base')!;
        const dir = el.querySelector('.palette__dir')!;
        return { base: base.textContent, baseCut: base.scrollWidth > base.clientWidth, dirCut: dir.scrollWidth > dir.clientWidth };
      });
      expect(m).toEqual({ base: 'file_74_final.tex', baseCut: false, dirCut: true });
    } finally {
      await cleanup(request, id);
    }
  });

  test('the publish nudge comes once per browser, not on every new project', async ({ page, request }) => {
    const first = await createProject(request, 'Nudge One');
    const second = await createProject(request, 'Nudge Two');
    try {
      await openProject(page, first);
      await expect(page.getByTestId('remote-nudge-publish')).toBeVisible({ timeout: 15_000 });
      await openProject(page, second);
      await expect(page.getByTestId('editor-shell')).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page.getByTestId('remote-nudge-publish')).toHaveCount(0);
    } finally {
      await cleanup(request, first);
      await cleanup(request, second);
    }
  });
});

test.describe('opening on a touch screen', () => {
  test.use({ hasTouch: true });
  test('leaves the keyboard where it was: a finger puts the caret where it taps', async ({ page, request }) => {
    const id = await createProject(request, 'No Caret Grab');
    try {
      await openProject(page, id);
      await page.waitForTimeout(500);
      await expect(page.locator('.cm-content')).not.toBeFocused();
    } finally { await cleanup(request, id); }
  });
});
