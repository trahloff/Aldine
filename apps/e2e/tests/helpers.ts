import { APIRequestContext, Page, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

export const PAPER_DIR = process.env.PAPER_DIR || path.resolve(__dirname, '..', 'fixtures', 'demo-paper');

export async function createProject(request: APIRequestContext, name: string): Promise<string> {
  const res = await request.post('/api/projects', { data: { name } });
  expect(res.ok()).toBeTruthy();
  return (await res.json()).id as string;
}

/** Every LaTeX source file under the paper dir (recursive: chapters/, figs/, …). */
function paperSourceFiles(dir = PAPER_DIR, rel = ''): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue; // skip build/artifact dotfiles
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...paperSourceFiles(dir, r));
    else if (/\.(tex|bib|cls|bbx|cbx|sty)$/.test(e.name)) out.push(r);
  }
  return out;
}

/** Create a project seeded with the demo paper fixture (all source files). */
export async function createPaperProject(request: APIRequestContext, name = 'Demo Paper'): Promise<string> {
  const id = await createProject(request, name);
  for (const f of paperSourceFiles()) {
    const content = fs.readFileSync(path.join(PAPER_DIR, f), 'utf8');
    const res = await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: f, content } });
    expect(res.ok()).toBeTruthy();
  }
  return id;
}

export async function openProject(page: Page, id: string, branch?: string): Promise<void> {
  await page.goto(`/p/${id}${branch ? `?branch=${branch}` : ''}`);
  await expect(page.getByTestId('editor-shell')).toBeVisible();
  await expect(page.getByTestId('code-pane')).toBeVisible();
  // editor content mounted, and editable: it takes no typing until the file has loaded
  await expect(page.locator('.cm-content')).toBeVisible();
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
}

/** Type into the CodeMirror editor at the end of the document. */
export async function typeAtEnd(page: Page, text: string): Promise<void> {
  // until the document is here the editor is read-only and drops what is typed
  await expect(page.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true', { timeout: 15_000 });
  await page.locator('.cm-content').click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+End' : 'Control+End').catch(() => {});
  // Meta+End is not a CM default everywhere; use Ctrl/Cmd-less fallback
  await page.keyboard.press('PageDown');
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

/** Open a plugin's sidebar panel. Two or more plugins share the "More" tab,
 *  so its menu opens first. */
/** A sidebar panel by its tab id ('history', 'plugin:zotero'): a tab of its
 *  own, or an item of the More menu. */
export async function openSidebarTab(page: Page, id: string): Promise<void> {
  const tab = page.getByTestId(`tab-${id}`);
  // a panel has a tab of its own when the row has room, else it is in More
  await expect(tab.or(page.getByTestId('tab-more')).first()).toBeVisible({ timeout: 15_000 });
  if (!(await tab.isVisible())) await page.getByTestId('tab-more').click();
  await tab.click();
}

export async function openPluginTab(page: Page, plugin: string): Promise<void> {
  await openSidebarTab(page, `plugin:${plugin}`);
}

export async function typeset(page: Page): Promise<void> {
  await page.getByTestId('typeset-button').click();
}

/** Typeset as you type is a checked item in the Typeset options menu: opens
 *  the menu and returns the item (Escape closes the menu again). */
export async function autoTypesetItem(page: Page) {
  await page.getByTestId('typeset-options').click();
  return page.getByTestId('typeset-options-menu').getByTestId('auto-toggle');
}

export async function expectTypesetOk(page: Page, timeout = 120_000): Promise<void> {
  await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout });
  await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 20_000 });
}

export async function cleanup(request: APIRequestContext, id: string): Promise<void> {
  // permanent: tests must actually remove their data, not fill the trash
  await request.delete(`/api/projects/${id}?permanent=1`).catch(() => {});
}

/** ZIP fixtures built in-test (raw names, foreign methods, encryption flag,
 *  ZIP64): the server unit tests own the builder. */
export { buildZip, unicodePathExtra } from '../../server/test/zip.mjs';

/** A phone's editor toolbar: an item of its "…" sheet ("sidebar-toggle", "more-settings", …). */
export async function phoneMore(page: Page, item: string, how: 'click' | 'tap' = 'click'): Promise<void> {
  // a sheet closed just before is still sliding away over the toolbar
  await expect(page.locator('.modal-backdrop[aria-hidden="true"]')).toHaveCount(0);
  await page.getByTestId('toolbar-more')[how]();
  await page.getByTestId('toolbar-more-sheet').getByTestId(item)[how]();
  // the sheet's exit copy covers what the item opened until it has slid away
  await expect(page.locator('.modal-backdrop[aria-hidden="true"]')).toHaveCount(0);
}

/** Home: an item of the New project split button's menu ("import-zip", "new-from-gitlab", …). */
export async function startFrom(page: Page, item: string): Promise<void> {
  await page.getByTestId('new-menu').click();
  await page.getByTestId(item).click();
}

/** Home: an item of a project's "…" menu ("menu-trash", `share-${id}`, …). */
export async function projectAction(page: Page, id: string, item: string): Promise<void> {
  await page.getByTestId(`project-menu-${id}`).click();
  await page.getByTestId(item).click();
}

/** Home: an item of a project's menu in the trash (`restore-${id}`, `purge-${id}`). */
export async function trashAction(page: Page, id: string, item: string): Promise<void> {
  await page.getByTestId(`trash-menu-${id}`).click();
  await page.getByTestId(item).click();
}

/** Home without accounts: an item of the "…" menu ("open-about", "open-connect-claude"). */
export async function moreAction(page: Page, item: string): Promise<void> {
  await page.getByTestId('home-more').click();
  await page.getByTestId(item).click();
}
