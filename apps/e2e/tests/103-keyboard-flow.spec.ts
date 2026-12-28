import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, expectTypesetOk } from './helpers';

/**
 * The editor from the keyboard alone (design audit 2026-12, batch 12: A11Y-3,
 * A11Y-8): skip links, F6 between the panes, one Tab stop for the sidebar's
 * tabs, the outline and a page's PDF links, a stated way out of the text,
 * the branch menu on the shared Menu with its errors under the field, and
 * error toasts read out at once. What a screen reader hears is checked in
 * the live regions and the accessible names.
 */

const MAIN = [
  '\\documentclass{article}',
  '\\usepackage{hyperref}',
  '\\begin{document}',
  '\\section{Intro}',
  'The target is Section~\\ref{sec:target}, and the web has \\href{https://example.org}{an example site}.',
  '\\subsection{Detail}',
  'More words.',
  '\\newpage',
  '\\section{Target}\\label{sec:target}',
  'The section the reference points at.',
  '\\end{document}',
  '',
].join('\n');

async function seed(request: Parameters<typeof createProject>[0], name: string) {
  const id = await createProject(request, name);
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: MAIN } });
  return id;
}

/** Focus back on the page itself, as after a load: the next Tab is the first stop. */
const fromTheTop = (page: Page) => page.evaluate(() => {
  // the body focused: the browser's next Tab starts from the top of the page
  document.body.tabIndex = -1;
  document.body.focus();
  document.body.removeAttribute('tabindex');
  window.getSelection()?.removeAllRanges();
});

const focusedTestId = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);
const focusIn = (page: Page, selector: string) => page.evaluate((s) => !!document.activeElement?.closest(s), selector);

test.describe('keyboard flow', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the first Tab stops are the skip links; Skip to editor puts the caret in the text', async ({ page, request }) => {
    const id = await seed(request, 'Keys Skip');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      const skip = page.getByTestId('skip-to-editor');
      await expect(skip).toBeFocused();
      await expect(skip).toHaveText('Skip to editor');
      // shown while it has focus
      await expect(skip).toHaveCSS('opacity', '1');
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-pdf')).toBeFocused();
      await expect(page.getByTestId('skip-to-pdf')).toHaveText('Skip to PDF');
      await page.keyboard.press('Shift+Tab');
      await expect(skip).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('.cm-content')).toBeFocused();
      await expect(page.getByTestId('said')).toHaveText(/^Editor/);

      // Skip to PDF lands on the pages
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pdf-pane')).toBeFocused();
      await expect(page.getByTestId('said')).toHaveText(/^PDF/);

      // Typeset from the keyboard keeps focus on the button while it runs
      const typesetButton = page.getByTestId('typeset-button');
      await typesetButton.focus();
      await page.keyboard.press('Enter');
      await expect(typesetButton).toHaveAttribute('aria-disabled', 'true');
      await expect(typesetButton).toBeFocused();
      await expectTypesetOk(page);
      await expect(typesetButton).toBeFocused();

      // the PDF-only layout has no editor to skip to
      await page.getByTestId('layout-pdf').click();
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-pdf')).toBeFocused();
      await expect(page.getByTestId('skip-to-editor')).toHaveCount(0);
      await page.getByTestId('layout-both').click();
    } finally { await cleanup(request, id); }
  });

  test('on a phone the skip links switch the view and land focus in it', async ({ page, request }) => {
    const id = await seed(request, 'Keys Phone Skip');
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await openProject(page, id);
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-editor')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-pdf')).toBeFocused();
      await page.keyboard.press('Enter');
      expect(await focusIn(page, '.pane--preview')).toBe(true);
      await expect(page.getByTestId('said')).toHaveText(/^PDF/);

      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.locator('.cm-content')).toBeFocused();
      await expect(page.getByTestId('said')).toHaveText(/^Editor/);
    } finally { await cleanup(request, id); }
  });

  test('F6 and Shift+F6 cycle toolbar, sidebar, editor and PDF, say each, and come back to where focus was', async ({ page, request }) => {
    const id = await seed(request, 'Keys F6');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      const said = page.getByTestId('said');
      await fromTheTop(page);

      await page.keyboard.press('F6');
      await expect(page.getByTestId('back-to-projects')).toBeFocused();
      await expect(said).toHaveText(/^Toolbar/);

      await page.keyboard.press('F6');
      await expect(page.getByTestId('tab-files')).toBeFocused();
      await expect(said).toHaveText(/^Sidebar/);

      await page.keyboard.press('F6');
      await expect(page.locator('.cm-content')).toBeFocused();
      await expect(said).toHaveText(/^Editor/);

      await page.keyboard.press('F6');
      await expect(page.getByTestId('pdf-pane')).toBeFocused();
      await expect(said).toHaveText(/^PDF/);

      // round again: back to the toolbar
      await page.keyboard.press('F6');
      expect(await focusIn(page, '.toolbar')).toBe(true);
      await page.keyboard.press('Shift+F6');
      await expect(page.getByTestId('pdf-pane')).toBeFocused();
      await page.keyboard.press('Shift+F6');
      await expect(page.locator('.cm-content')).toBeFocused();

      // the sidebar keeps the tab the arrows moved to
      await page.keyboard.press('Shift+F6');
      await expect(page.getByTestId('tab-files')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('tab-history')).toBeFocused();
      await page.keyboard.press('F6');
      await page.keyboard.press('Shift+F6');
      await expect(page.getByTestId('tab-history')).toBeFocused();

      // a hidden sidebar is skipped
      await page.getByTestId('sidebar-collapse').click();
      await page.locator('.cm-content').click();
      await page.keyboard.press('Shift+F6');
      expect(await focusIn(page, '.toolbar')).toBe(true);
      await page.getByTestId('sidebar-expand').click();

      // listed in the palette and in Settings → Shortcuts
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      await page.keyboard.type('next pane');
      await expect(page.getByRole('option', { name: /Move to the next pane/ })).toBeVisible();
      await page.keyboard.press('Escape');
      await page.getByTestId('project-settings-open').click();
      await page.getByTestId('settings-tab-shortcuts').click();
      await expect(page.getByRole('dialog')).toContainText('Next pane: toolbar, sidebar, editor, PDF');
      // a dialog keeps F6 to itself
      const before = await focusedTestId(page);
      await page.keyboard.press('F6');
      expect(await focusedTestId(page)).toBe(before);
    } finally { await cleanup(request, id); }
  });

  test('the sidebar tabs and the outline are one Tab stop each, moved with the arrow keys', async ({ page, request }) => {
    const id = await seed(request, 'Keys Roving');
    try {
      await openProject(page, id);
      const tablist = page.getByRole('tablist', { name: 'Sidebar panels' });
      const files = page.getByTestId('tab-files');
      const search = page.getByTestId('tab-search');
      const history = page.getByTestId('tab-history');
      await expect(files).toHaveAttribute('tabindex', '0');
      await expect(search).toHaveAttribute('tabindex', '-1');
      await expect(history).toHaveAttribute('tabindex', '-1');
      await expect(files).toHaveAttribute('aria-controls', 'sidebar-panel');
      await expect(page.locator('#sidebar-panel')).toHaveAttribute('role', 'tabpanel');
      await expect(page.locator('#sidebar-panel')).toHaveAttribute('aria-labelledby', 'sidebar-tab-files');

      // the plugins' tabs join the row once their scripts are in: the last tab is the last only then
      await expect(page.getByTestId('tab-plugin:references')).toBeVisible();
      await expect(page.getByTestId('tab-plugin:zotero').or(page.getByTestId('tab-more')).first()).toBeVisible();

      await files.focus();
      await page.keyboard.press('ArrowRight');
      await expect(search).toBeFocused();
      // moving does not switch: Files still shows
      await expect(files).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowRight');
      await expect(history).toBeFocused();
      await page.keyboard.press('Home');
      await expect(files).toBeFocused();
      await page.keyboard.press('End');
      expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('tab');
      await expect(files).not.toBeFocused();
      await page.keyboard.press('ArrowRight'); // wraps to the first
      await expect(files).toBeFocused();
      await page.keyboard.press('ArrowLeft'); // and back to the last
      await expect(files).not.toBeFocused();
      await history.focus();
      await page.keyboard.press('Enter');
      await expect(history).toHaveAttribute('aria-selected', 'true');
      await expect(history).toHaveAttribute('tabindex', '0');
      await expect(files).toHaveAttribute('tabindex', '-1');
      await expect(page.locator('#sidebar-panel')).toHaveAttribute('aria-labelledby', 'sidebar-tab-history');
      // one stop: Tab leaves the tablist
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !document.activeElement?.closest('[role="tablist"]'))).toBe(true);
      await expect(tablist).toBeVisible();
      await files.click();

      // the outline: a tree, one stop, Up/Down/Home/End
      const tree = page.getByRole('tree', { name: 'Sections' });
      const items = tree.getByRole('treeitem');
      await expect(items).toHaveText(['Intro', 'Detail', 'Target']);
      await expect(items.nth(1)).toHaveAttribute('aria-level', '2');
      await expect(tree.locator('[tabindex="0"]')).toHaveCount(1);
      await items.nth(0).focus();
      await page.keyboard.press('ArrowDown');
      await expect(items.nth(1)).toBeFocused();
      await expect(items.nth(1)).toHaveAttribute('tabindex', '0');
      await expect(items.nth(0)).toHaveAttribute('tabindex', '-1');
      await page.keyboard.press('End');
      await expect(items.nth(2)).toBeFocused();
      await page.keyboard.press('ArrowDown'); // stays on the last
      await expect(items.nth(2)).toBeFocused();
      await page.keyboard.press('Home');
      await expect(items.nth(0)).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(items.nth(1)).toHaveAttribute('aria-current', 'location');
      await expect(page.locator('.cm-activeLine')).toContainText('Detail');
    } finally { await cleanup(request, id); }
  });

  test('the text says how to leave it: Escape is announced, then Tab moves on without typing', async ({ page, request }) => {
    const id = await seed(request, 'Keys Leave');
    try {
      await openProject(page, id);
      const content = page.locator('.cm-content');
      const hintId = await content.getAttribute('aria-describedby');
      expect(hintId).toBeTruthy();
      await expect(page.locator(`[id="${hintId}"]`)).toHaveText('Until you type or move the caret, Tab moves on. After that Tab indents; press Escape, then Tab, to move focus out of the editor. F6 moves to the next pane.');

      await page.locator('.cm-line', { hasText: 'More words.' }).click();
      const before = await content.textContent();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('said')).toHaveText(/^Tab now leaves the editor/);
      // no clock on it: Tab still leaves well after CodeMirror's own two seconds
      await page.waitForTimeout(2600);
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // without Escape, Tab indents and the caret stays in the text
      await page.locator('.cm-line', { hasText: 'More words.' }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      expect(await content.textContent()).not.toBe(before);
    } finally { await cleanup(request, id); }
  });

  test('the caret a page load puts in the text does not keep the first Tab; the arrows or a click make Tab indent again', async ({ page, request }) => {
    const id = await seed(request, 'Keys Landing');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await expect(content).toBeFocused();
      const before = await content.textContent();
      // a modifier alone changes nothing
      await page.keyboard.press('Shift');
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      await expect.poll(() => content.textContent()).toBe(before);

      // moving the caret is editing: Tab indents from then on
      await openProject(page, id);
      await expect(content).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => content.textContent()).toBe(before);

      // so is a click in the text
      await openProject(page, id);
      await expect(content).toBeFocused();
      await page.locator('.cm-line', { hasText: 'More words.' }).click();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => content.textContent()).toBe(before);

      // Escape still says how Tab behaves when the load already freed it
      await openProject(page, id);
      await expect(content).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('said')).toHaveText(/^Tab now leaves the editor/);
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      await expect.poll(() => content.textContent()).toBe(before);
    } finally { await cleanup(request, id); }
  });

  test('what a key did stays to be read out when a typeset ends right after it', async ({ page, request }) => {
    const id = await seed(request, 'Keys Said');
    try {
      let end = () => {};
      const held = new Promise<void>((r) => { end = r; });
      await page.route('**/api/projects/*/compile', async (route) => { const answer = await route.fetch(); await held; await route.fulfill({ response: answer }); });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toBeFocused();
      await page.keyboard.press('Escape');
      end();
      await expect(page.getByTestId('typeset-announce')).toHaveText(/^Typeset/);
      await expect(page.getByTestId('said')).toHaveText('Tab now leaves the editor');
    } finally { await cleanup(request, id); }
  });

  test('after the load, a formatting key is an edit: Tab indents from then on', async ({ page, request }) => {
    const id = await seed(request, 'Keys Landing Bold');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await expect(content).toBeFocused();
      const before = await content.textContent();
      await page.keyboard.press('ControlOrMeta+b');
      await expect.poll(() => content.textContent()).not.toBe(before);
      const bold = await content.textContent();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(bold);
    } finally { await cleanup(request, id); }
  });

  test('a co-author\'s edit arriving after the load leaves Tab moving on', async ({ page, browser, request }) => {
    const id = await seed(request, 'Keys Landing Remote');
    const other = await browser.newContext();
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await expect(content).toBeFocused();
      const b = await other.newPage();
      await openProject(b, id);
      await b.locator('.cm-line', { hasText: 'More words.' }).click();
      await b.keyboard.press('End');
      await b.keyboard.type(' FROM-A-PEER');
      await expect(content).toContainText('FROM-A-PEER', { timeout: 10_000 });
      await expect(content).toBeFocused();
      const synced = await content.textContent();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      await expect.poll(() => content.textContent()).toBe(synced);
    } finally {
      await other.close();
      await cleanup(request, id);
    }
  });

  test('under Vim, a motion after the load makes Tab indent, and the hint says F6 leaves', async ({ page, request }) => {
    const id = await seed(request, 'Keys Landing Vim');
    try {
      await page.addInitScript(() => localStorage.setItem('aldine.vim', '1'));
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await expect(page.locator('.cm-vim-panel')).toContainText('--NORMAL--');
      await expect(content).toBeFocused();
      const hintId = await content.getAttribute('aria-describedby');
      await expect(page.locator(`[id="${hintId}"]`)).toHaveText('Until you type or move the caret, Tab moves on. After that Tab indents. Press F6 to move focus out of the editor, to the next pane.');
      const before = await content.textContent();
      await page.keyboard.press('j');
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
      await page.keyboard.press('u');
      await expect.poll(() => content.textContent()).toBe(before);

      // a Ctrl chord that moves the caret is a motion too
      await openProject(page, id);
      await expect(page.locator('.cm-vim-panel')).toContainText('--NORMAL--');
      await expect(content).toBeFocused();
      await page.keyboard.press('Control+d');
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
    } finally {
      await page.evaluate(() => localStorage.removeItem('aldine.vim')).catch(() => {});
      await cleanup(request, id);
    }
  });

  test('PDF links are out of the Tab order and named by their words; Tab from the pages reaches them, arrows move, Escape returns', async ({ page, request }) => {
    const id = await seed(request, 'Keys PDF Links');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      const pane = page.getByTestId('pdf-pane');
      const links = page.getByTestId('pdf-link');
      await expect(links).toHaveCount(2);
      await expect(links.nth(0)).toHaveAttribute('tabindex', '-1');
      await expect(links.nth(1)).toHaveAttribute('tabindex', '-1');
      // the reference reads "2" (Target is the second section)
      const internal = page.getByRole('button', { name: '2: go to page 2', exact: true });
      const external = page.getByRole('link', { name: 'an example site: https://example.org/', exact: true });
      await expect(internal).toHaveCount(1);
      await expect(external).toHaveCount(1);
      const hint = await pane.getAttribute('aria-describedby');
      await expect(page.locator(`[id="${hint}"]`)).toContainText('Tab reaches the links on the pages in view');

      await pane.focus();
      await page.keyboard.press('Tab');
      await expect(internal).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(external).toBeFocused();
      await page.keyboard.press('ArrowDown'); // the last stays
      await expect(external).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(internal).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(pane).toBeFocused();
      // from a link, Tab leaves the pages: one stop for all of them
      await page.keyboard.press('Tab');
      await expect(internal).toBeFocused();
      await page.keyboard.press('Tab');
      expect(await focusIn(page, '[data-testid="pdf-pane"]')).toBe(false);
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
      // Enter follows the reference
      await pane.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('pdf-page-indicator')).toHaveText('2 / 2');
      // focus goes with it, and where it went is said
      await expect(pane).toBeFocused();
      await expect(page.getByTestId('pdf-link-announce')).toHaveText('Page 2');
    } finally { await cleanup(request, id); }
  });

  test('with reduced motion a menu opened by key takes focus, and Escape closes it', async ({ page, request }) => {
    const id = await seed(request, 'Keys Reduced Motion');
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openProject(page, id);
      const pill = page.getByTestId('branch-menu');
      await pill.focus();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('branch-main')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('menu', { name: 'Branches' })).toBeHidden();
      await expect(pill).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('the branch menu opened before its list has loaded has its rows, and focus on the first', async ({ page, request }) => {
    const id = await seed(request, 'Keys Early Branches');
    try {
      expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'revision', from: 'main' } })).ok()).toBeTruthy();
      let release = () => {};
      const held = new Promise<void>((done) => { release = done; });
      await page.route(`**/api/projects/${id}/branches`, async (route) => { await held; await route.continue(); });
      await openProject(page, id);
      await page.getByTestId('branch-menu').focus();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('branch-main')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('branch-revision')).toBeFocused();
      const loaded = page.waitForResponse((r) => r.url().endsWith(`/api/projects/${id}/branches`));
      // deleted elsewhere meanwhile: the row goes, focus stays in the menu and the keys work
      expect((await request.delete(`/api/projects/${id}/branches?name=revision`)).ok()).toBeTruthy();
      release();
      await loaded;
      await expect(page.getByTestId('branch-revision')).toHaveCount(0);
      await expect(page.getByTestId('branch-main')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(page.getByTestId('new-branch')).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('the branch menu: the shared menu keys, merge and delete by Right arrow, a bad name said under its field', async ({ page, request }) => {
    const id = await seed(request, 'Keys Branches');
    try {
      expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'revision', from: 'main' } })).ok()).toBeTruthy();
      await openProject(page, id);
      const pill = page.getByTestId('branch-menu');
      await expect(pill).toHaveAttribute('aria-haspopup', 'menu');
      await expect(pill).toHaveAccessibleName('Branch: main');
      await pill.focus();
      await page.keyboard.press('ArrowDown');
      const menu = page.getByRole('menu', { name: 'Branches' });
      await expect(menu).toBeVisible();
      await expect(pill).toHaveAttribute('aria-expanded', 'true');
      const main = page.getByTestId('branch-main');
      const revision = page.getByTestId('branch-revision');
      await expect(main).toBeFocused();
      await expect(main).toHaveAttribute('role', 'menuitemradio');
      await expect(main).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('ArrowDown');
      await expect(revision).toBeFocused();
      await page.keyboard.press('Home');
      await expect(main).toBeFocused();
      await page.keyboard.press('r'); // typeahead
      await expect(revision).toBeFocused();

      // the row's own commands: Right arrow, then Left back
      const merge = menu.getByRole('menuitem', { name: 'Merge revision into main' });
      const del = menu.getByRole('menuitem', { name: 'Delete branch revision' });
      await page.keyboard.press('ArrowRight');
      await expect(merge).toBeFocused();
      await expect(merge).toHaveCSS('opacity', '1');
      await page.keyboard.press('ArrowRight');
      await expect(del).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(merge).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(revision).toBeFocused();
      // glyphs are drawn icons now, 24px, inside the row
      const row = (await revision.boundingBox())!;
      const btn = (await del.boundingBox())!;
      expect(btn.width).toBe(24);
      expect(btn.x + btn.width).toBeLessThanOrEqual(row.x + row.width - 7);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(pill).toBeFocused();
      // F6 closes the menu on its way to the next pane
      await page.keyboard.press('ArrowDown');
      await expect(menu).toBeVisible();
      await page.keyboard.press('F6');
      await expect(menu).toHaveCount(0);
      expect(await focusIn(page, '.branch-menu')).toBe(false);
      await pill.focus();

      // a name that is taken: said under the field, the menu stays, the text stays selected
      await page.keyboard.press('Enter');
      await expect(main).toBeFocused();
      await page.keyboard.press('n');
      await expect(page.getByTestId('new-branch')).toBeFocused();
      await page.keyboard.press('Enter');
      const field = page.getByTestId('new-branch-name');
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('placeholder', 'Branch name');
      await page.keyboard.type('revision');
      await page.keyboard.press('Enter');
      const error = page.getByTestId('new-branch-error');
      await expect(error).toHaveText('There is already a branch named revision');
      await expect(error).toHaveAttribute('role', 'alert');
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await expect(field).toHaveAttribute('aria-describedby', (await error.getAttribute('id'))!);
      await expect(field).toBeFocused();
      expect(await field.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'revision'.length]);
      await expect(menu).toBeVisible();
      // typing clears it
      await page.keyboard.type('x..y');
      await expect(error).toHaveCount(0);
      // the server's reason lands there too, not in a toast
      await page.keyboard.press('Enter');
      await expect(error).toHaveText('Branch names cannot contain ".."');
      await expect(page.getByTestId('toasts')).not.toContainText('Could not create branch');
      // Escape: back to the item, the menu open
      await page.keyboard.press('Escape');
      await expect(field).toHaveCount(0);
      await expect(page.getByTestId('new-branch')).toBeFocused();
      await expect(menu).toBeVisible();
      // a good name: made and switched to; its toast is polite, not an alert
      await page.keyboard.press('Enter');
      await page.keyboard.type('my draft');
      await expect(field).toHaveValue('my-draft');
      await expect(page.getByTestId('new-branch-name-note')).toHaveText('Spaces and symbols become hyphens: my-draft');
      await page.keyboard.press('Enter');
      await expect(pill).toContainText('my-draft', { timeout: 15_000 });
      await expect(pill).toHaveAccessibleName('Branch: my-draft');
      await expect(page.getByTestId('said')).toHaveText(/^Switched to my-draft/);
      const made = page.getByTestId('toasts').locator('.toast', { hasText: 'Created branch my-draft' });
      await expect(made).toBeVisible();
      await expect(made).not.toHaveAttribute('role', 'alert');
    } finally { await cleanup(request, id); }
  });

  test('an error toast is an alert', async ({ page, request }) => {
    const id = await seed(request, 'Keys Alert');
    try {
      await openProject(page, id);
      await page.route('**/api/projects/*/copy', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'the disk is full' }) }));
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
      await page.keyboard.type('Make a copy');
      await page.keyboard.press('Enter');
      const alert = page.getByTestId('toasts').getByRole('alert');
      await expect(alert).toContainText('Could not make a copy: the disk is full');
      await expect(page.getByTestId('toasts')).toHaveAttribute('aria-live', 'polite');
    } finally { await cleanup(request, id); }
  });
});
