import { test, expect } from '../fixtures';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { createProject, openProject, cleanup, phoneMore } from './helpers';

/**
 * Editor, both or PDF: the toolbar's layout toggle, the narrow window's
 * default, a phone's Editor/PDF switch and one-row toolbar, and the short
 * typeset status where the PDF is not on screen.
 */

const MAIN = '\\documentclass{article}\n\\begin{document}\nLayout text.\n\\end{document}\n';
/** Stops before a page: no PDF, one error. */
const BROKEN = '\\documentclass{nosuchclassatall}\n\\begin{document}\nLayout text.\n\\end{document}\n';
const PHONE = { width: 390, height: 844 };

async function seed(request: APIRequestContext, name: string, content = MAIN): Promise<string> {
  const id = await createProject(request, name);
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
  return id;
}

const width = async (l: Locator) => (await l.boundingBox())!.width;
const palette = async (page: Page, q: string) => {
  await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
  await page.getByTestId('palette-input').fill(q);
  await page.keyboard.press('Enter');
};

test.describe('layout on a desktop', () => {
  test.afterEach(async ({ page }) => { await page.evaluate(() => localStorage.removeItem('aldine.layout')).catch(() => {}); });

  test('the toggle shows the editor, both or the PDF, and the choice is remembered', async ({ page, request }) => {
    const id = await seed(request, 'Layout Toggle');
    try {
      await openProject(page, id);
      const editor = page.locator('.pane--editor');
      const preview = page.getByTestId('preview');
      await expect(page.getByTestId('layout-both')).toHaveAttribute('aria-checked', 'true');
      await expect(preview).toBeVisible();
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });

      await page.getByTestId('layout-editor').click();
      await expect(preview).toBeHidden();
      await expect(page.getByTestId('pane-resizer')).toHaveCount(0);
      expect(await width(editor)).toBeGreaterThan(1000);
      // the typeset's state, where the preview is not
      const short = page.getByTestId('typeset-status-short');
      await expect(short).toContainText('Typeset in');

      await page.reload();
      await openProject(page, id);
      await expect(page.getByTestId('layout-editor')).toHaveAttribute('aria-checked', 'true');
      await expect(preview).toBeHidden();

      // the short status shows the PDF for now; the choice stays the editor alone
      await expect(short).toContainText('Typeset in', { timeout: 120_000 });
      await short.click();
      await expect(preview).toBeVisible();
      await expect(page.getByTestId('layout-both')).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => localStorage.getItem('aldine.layout'))).toBe('editor');

      await palette(page, 'show the pdf only');
      await expect(editor).toBeHidden();
      await expect(preview).toBeVisible();
      expect(await width(preview)).toBeGreaterThan(1000);
      await expect(page.getByTestId('layout-pdf')).toHaveAttribute('aria-checked', 'true');

      await page.getByTestId('layout-both').click();
      await expect(editor).toBeVisible();
      await expect(preview).toBeVisible();
      await expect(page.getByTestId('pane-resizer')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a narrow window opens on the editor alone, and Jump to PDF shows both', async ({ page, request }) => {
    const id = await seed(request, 'Layout Narrow');
    try {
      await page.setViewportSize({ width: 760, height: 900 });
      await openProject(page, id);
      await expect(page.getByTestId('layout-editor')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('preview')).toBeHidden();
      await expect(page.getByTestId('typeset-status-short')).toContainText('Typeset in', { timeout: 120_000 });
      await page.locator('.cm-line', { hasText: 'Layout text' }).click();
      await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+j`);
      await expect(page.getByTestId('preview')).toBeVisible();
      await expect(page.getByTestId('layout-both')).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('the PDF alone says the typeset stopped on errors and shows them', async ({ page, request }) => {
    const id = await seed(request, 'Layout Errors', BROKEN);
    try {
      await openProject(page, id);
      await expect(page.getByTestId('errors-panel')).toBeVisible({ timeout: 120_000 });
      const empty = page.getByTestId('pdf-pane').locator('.pdf-empty');
      // beside the editor: what stopped it, and the first error one click away
      await expect(page.getByTestId('pdf-errors')).toHaveText(/^Typesetting stopped on \d+ errors?$/);
      await expect(empty).toContainText(/Fix (it|them) in Problems/);
      await page.getByTestId('pdf-first-error').click();
      await expect(page.locator('.cm-content')).toBeFocused();
      await page.getByTestId('layout-pdf').click();
      await expect(page.getByTestId('pdf-errors-hidden')).toHaveText(/^Typesetting stopped on \d+ errors?$/);
      await expect(empty).not.toContainText(/Fix (it|them) in Problems/);
      await page.getByTestId('pdf-show-errors').click();
      await expect(page.getByTestId('layout-both')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('errors-panel')).toBeVisible();
      await expect(empty).toContainText(/Fix (it|them) in Problems/);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a finished typeset whose PDF is still opening says so, not "Press ⌘S"', async ({ page, request }) => {
    const id = await seed(request, 'Pdf Opening');
    try {
      await page.route(/\/api\/projects\/[^/]+\/output\?.*\.pdf/, async (route) => {
        await new Promise((r) => setTimeout(r, 2500));
        await route.continue().catch(() => {});
      });
      await openProject(page, id);
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
      const empty = page.getByTestId('pdf-pane').locator('.pdf-empty');
      await expect(empty).toContainText('Opening the PDF');
      await expect(empty).not.toContainText('Press');
      await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 20_000 });
    } finally {
      await cleanup(request, id);
    }
  });
});

const doc = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

async function seedDocs(request: APIRequestContext, name: string): Promise<string> {
  const id = await seed(request, name, doc('The manuscript.'));
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'supplement.tex', content: doc('The supplement.') } });
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'chapter.tex', content: 'A chapter, input by the manuscript.\n' } });
  return id;
}

const rootFile = async (request: APIRequestContext, id: string) => (await (await request.get(`/api/projects/${id}`)).json()).rootFile;

test.describe('main document', () => {
  test('is chosen in Settings, which lists the documents and typesets the one chosen', async ({ page, request }) => {
    const id = await seedDocs(request, 'Two Documents');
    try {
      await openProject(page, id);
      const preview = page.getByTestId('preview');
      await expect(preview).toHaveAttribute('data-pdf', /main\.pdf/, { timeout: 120_000 });
      await expect(page.getByTestId('main-doc-picker')).toHaveCount(0);
      await page.getByTestId('project-settings-open').click();
      const select = page.getByTestId('settings-root-file');
      await expect(select).toHaveValue('main.tex');
      // a file input by the manuscript does not typeset on its own
      await expect(select.locator('option')).toHaveText(['main.tex', 'supplement.tex']);
      await select.selectOption('supplement.tex');
      await expect(preview).toHaveAttribute('data-pdf', /supplement\.pdf/, { timeout: 120_000 });
      expect(await rootFile(request, id)).toBe('supplement.tex');
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('layout on a phone', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('one toolbar row: back, the name, Typeset and …; the rest is in the … sheet', async ({ page, request }) => {
    const id = await seed(request, 'Phone Toolbar');
    try {
      await openProject(page, id);
      const bar = page.locator('header.toolbar');
      expect((await bar.boundingBox())!.height).toBeLessThan(60);
      for (const t of ['project-name', 'typeset-button', 'toolbar-more', 'back-to-projects']) await expect(page.getByTestId(t)).toBeVisible();
      // no branch pill, no Typeset menu, nothing else
      for (const t of ['branch-menu', 'typeset-options', 'share-project', 'project-settings-open', 'add-comment', 'palette-open', 'pane-layout', 'mode-toggle']) await expect(page.getByTestId(t)).toBeHidden();
      // on main, the branch is not named under the title
      await expect(page.getByTestId('toolbar-branch-line')).toHaveCount(0);
      // the name takes what is left between back and Typeset, at the larger title size
      const name = (await page.getByTestId('project-name').boundingBox())!;
      const back = (await page.getByTestId('back-to-projects').boundingBox())!;
      const typeset = (await page.getByTestId('typeset-button').boundingBox())!;
      expect(name.x).toBeGreaterThanOrEqual(back.x + back.width);
      expect(name.x + name.width).toBeLessThanOrEqual(typeset.x);
      expect(await page.getByTestId('project-name').evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(15);
      expect(typeset.height).toBeGreaterThanOrEqual(44);
      expect(typeset.x + typeset.width).toBeLessThanOrEqual(PHONE.width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      await page.getByTestId('toolbar-more').tap();
      const sheet = page.getByTestId('toolbar-more-sheet');
      for (const t of ['more-palette', 'sidebar-toggle', 'more-comments', 'more-comment', 'more-share', 'more-branches', 'more-auto', 'more-typeset-clean', 'more-settings']) await expect(sheet.getByTestId(t)).toBeVisible();
      // the Editor/PDF switch is on screen, so the sheet does not repeat it
      await expect(sheet.getByTestId('more-show-pdf')).toHaveCount(0);
      // every row has its icon, the branch says which one, and what is on has its check
      expect(await sheet.locator('.action-sheet__item:not(.action-sheet__cancel)').evaluateAll((rows) => rows.every((r) => !!r.querySelector('.action-sheet__icon svg')))).toBe(true);
      await expect(sheet.getByTestId('more-branches')).toContainText('main');
      await expect(sheet.getByTestId('more-auto')).toHaveAttribute('aria-pressed', 'true');
      await expect(sheet.getByTestId('more-auto').locator('.action-sheet__check')).toBeVisible();
      // a rule starts where the text of the rows does
      const text = (await sheet.getByTestId('more-share').locator('.action-sheet__text').boundingBox())!;
      const rule = (await sheet.locator('.action-sheet__sep').first().boundingBox())!;
      expect(Math.abs(rule.x - text.x)).toBeLessThanOrEqual(1);
      await sheet.getByTestId('more-settings').tap();
      await expect(page.getByTestId('project-settings')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('the branch is named under the title and Branches… opens its menu under the bar', async ({ page, request }) => {
    const id = await seed(request, 'Phone Branch');
    try {
      expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'revision-2', from: 'main' } })).ok()).toBeTruthy();
      await openProject(page, id);
      await phoneMore(page, 'more-branches', 'tap');
      await page.getByTestId('branch-revision-2').tap();
      await expect(page.getByTestId('toolbar-branch-line')).toHaveText('revision-2');
      const name = (await page.getByTestId('project-name').boundingBox())!;
      const line = (await page.getByTestId('toolbar-branch-line').boundingBox())!;
      expect(line.y).toBeGreaterThanOrEqual(name.y + name.height - 1);
      expect(line.y + line.height).toBeLessThanOrEqual((await page.locator('header.toolbar').boundingBox())!.height);
      // Typeset as you type, from the sheet, is the same setting as the PDF's menu
      await phoneMore(page, 'more-auto', 'tap');
      await page.getByTestId('toolbar-more').tap();
      await expect(page.getByTestId('toolbar-more-sheet').getByTestId('more-auto')).toHaveAttribute('aria-pressed', 'false');
      await page.getByTestId('toolbar-more-sheet').getByTestId('more-auto').tap();
      await expect(page.locator('.modal-backdrop[aria-hidden="true"]')).toHaveCount(0);
      await page.getByTestId('toolbar-more').tap();
      await expect(page.getByTestId('toolbar-more-sheet').getByTestId('more-auto')).toHaveAttribute('aria-pressed', 'true');
    } finally {
      await cleanup(request, id);
    }
  });

  for (const width of [PHONE.width, 320]) test(`the PDF row fits a ${width} px phone: the switch stays put under the pane, the rest is in its … menu`, async ({ page, request }) => {
    const id = await seed(request, `Phone PDF Row ${width}`);
    try {
      await page.setViewportSize({ width, height: PHONE.height });
      await openProject(page, id);
      await expect(page.getByTestId('typeset-status-short')).toContainText('Typeset in', { timeout: 120_000 });
      const before = (await page.getByTestId('phone-switch').boundingBox())!;
      await page.getByTestId('phone-show-pdf').tap();
      await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 20_000 });
      const after = (await page.getByTestId('phone-switch').boundingBox())!;
      // one switch in a bar of its own: tapped, it does not move
      expect(after).toEqual(before);
      await expect(page.getByTestId('phone-bar').getByTestId('phone-switch')).toBeVisible();
      await expect(page.getByTestId('phone-switch')).toHaveCount(1);
      const bar = (await page.getByTestId('phone-bar').boundingBox())!;
      expect(bar.y + bar.height).toBeLessThanOrEqual(PHONE.height + 0.5);
      expect(after.height).toBeGreaterThanOrEqual(36);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      for (const t of ['zoom-controls', 'pdf-dark-toggle', 'pdf-download', 'jump-to-source']) await expect(page.getByTestId(t)).toBeHidden();
      const header = page.getByTestId('preview').locator('.pane__header');
      const row = (await header.boundingBox())!;
      expect(row.height).toBeLessThanOrEqual(48);
      await page.getByTestId('pdf-more').tap();
      const sheet = page.getByTestId('pdf-more-menu');
      for (const t of ['pdf-more-source', 'pdf-more-zoom-in', 'pdf-more-zoom-out', 'pdf-more-zoom-fit', 'pdf-more-download-pdf', 'pdf-more-download-zip', 'pdf-more-auto']) await expect(sheet.getByTestId(t)).toBeVisible();
      await expect(sheet.getByTestId('pdf-more-auto')).toHaveAttribute('aria-pressed', 'true');
      await expect(sheet.getByTestId('pdf-more-dark')).toHaveAttribute('aria-pressed', 'false');
      await sheet.getByTestId('pdf-more-dark').tap();
      await expect(page.getByTestId('pdf-pane')).toHaveClass(/pdf-pane--dark/);
      // the sheet's exit copy covers the row until it has slid away
      await expect(page.locator('.modal-backdrop[aria-hidden="true"]')).toHaveCount(0);
      await page.getByTestId('pdf-more').tap();
      await sheet.getByTestId('pdf-more-zoom-in').tap();
      await expect(page.getByTestId('zoom-controls')).not.toHaveAttribute('data-zoom', '1');
    } finally {
      await cleanup(request, id);
    }
  });

  test('the PDF says the typeset stopped on errors, and Show the errors goes to the editor', async ({ page, request }) => {
    const id = await seed(request, 'Phone Errors', BROKEN);
    try {
      await openProject(page, id);
      await expect(page.getByTestId('typeset-status-short')).toContainText('error', { timeout: 120_000 });
      await page.getByTestId('phone-show-pdf').tap();
      await expect(page.getByTestId('pdf-errors-hidden')).toHaveText(/^Typesetting stopped on \d+ errors?$/);
      await page.getByTestId('pdf-show-errors').tap();
      await expect(page.locator('.pane--editor')).toBeVisible();
      await expect(page.getByTestId('errors-panel')).toBeVisible();
      await expect(page.getByTestId('phone-show-editor')).toHaveAttribute('aria-checked', 'true');
    } finally {
      await cleanup(request, id);
    }
  });

  test('Editor and PDF switch under the pane; the open file\'s name opens the files', async ({ page, request }) => {
    const id = await seed(request, 'Phone Switch');
    try {
      await openProject(page, id);
      const editor = page.locator('.pane--editor');
      const preview = page.getByTestId('preview');
      await expect(preview).toBeHidden();
      await expect(page.getByTestId('typeset-status-short')).toContainText('Typeset in', { timeout: 120_000 });

      await page.getByTestId('phone-show-pdf').tap();
      await expect(preview).toBeVisible();
      await expect(editor).toBeHidden();
      expect(await width(preview)).toBeGreaterThanOrEqual(PHONE.width - 2);
      await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 20_000 });

      await page.getByTestId('phone-show-editor').tap();
      await expect(editor).toBeVisible();
      await expect(preview).toBeHidden();

      // the pane chosen is there again after a reload
      await page.getByTestId('phone-show-pdf').tap();
      await page.reload();
      await expect(preview).toBeVisible();
      await expect(editor).toBeHidden();

      // a file opened from the tree while the PDF shows brings the editor back, and that is remembered too
      await phoneMore(page, 'sidebar-toggle', 'tap');
      await page.getByTestId('file-main.tex').tap();
      await expect(editor).toBeVisible();
      await page.reload();
      await expect(editor).toBeVisible();

      // the open file's name is a 44px button that opens the drawer on Files
      const file = page.getByTestId('phone-files');
      await expect(file.getByTestId('active-file')).toHaveText('main.tex');
      await expect(page.getByTestId('file-tabs')).toHaveCount(0);
      expect((await file.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await file.tap();
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await expect(page.getByTestId('tab-files')).toHaveAttribute('aria-selected', 'true');
      await expect(file).toHaveAttribute('aria-expanded', 'true');
    } finally {
      await cleanup(request, id);
    }
  });
});
