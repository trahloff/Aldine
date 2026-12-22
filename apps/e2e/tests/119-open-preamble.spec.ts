import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * The preamble survives edits made from the text below it while it is open:
 * a selection that runs up past it, and a delete key held at the top of the
 * text. Real keys and pointer, checked on the bytes.
 */

const HEAD = '\\documentclass{article}\n\\usepackage{amsmath}\n\\title{A Title}\n\\author{Ada}\n\\begin{document}\n';
const DOC = `${HEAD}First words here.\n\nSecond paragraph.\n\\end{document}\n`;
const TITLED = DOC.replace('\\begin{document}\n', '\\begin{document}\n\\maketitle\n');
const mac = process.platform === 'darwin';

type View = { state: { doc: { toString(): string; length: number }; selection: { main: { head: number; from: number; to: number } } }; dispatch(s: unknown): void; focus(): void };

const view = (page: Page) => page.evaluate(() => {
  const { state } = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  return { doc: state.doc.toString(), head: state.selection.main.head, from: state.selection.main.from, to: state.selection.main.to };
});
const text = async (page: Page) => (await view(page)).doc;
const stored = async (request: APIRequestContext, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** Puts the caret at `pos` as a click there does. */
const caret = (page: Page, pos: number) => page.evaluate((at) => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  v.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
  v.focus();
}, pos);

/** Puts `doc` back and opens the preamble on its row, with the caret clicked back into the text. */
async function fresh(page: Page, doc = DOC, open = true) {
  await page.evaluate((d) => {
    const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: d }, selection: { anchor: d.indexOf('Second') }, filter: false });
  }, doc);
  const row = page.getByTestId('vis-preamble');
  if (await row.getAttribute('aria-expanded') !== String(open)) await row.click();
  await expect(row).toHaveAttribute('aria-expanded', String(open));
  await page.locator('.cm-line', { hasText: 'Second paragraph.' }).click();
  await expect(row).toHaveAttribute('aria-expanded', String(open));
}

/** Presses `key` until the selection reaches the top of the file. */
async function toTop(page: Page, key: string) {
  for (let i = 0; i < 20 && (await view(page)).head > 0; i++) await page.keyboard.press(key);
  expect((await view(page)).head).toBe(0);
}

test.describe('the open preamble', () => {
  let id = '';
  test.beforeEach(async ({ page, request }) => {
    await page.addInitScript(() => window.localStorage.setItem('aldine.editorMode', 'visual'));
    id = await createProject(request, 'Open Preamble');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
    await openProject(page, id);
  });
  test.afterEach(async ({ request }) => cleanup(request, id));

  test('stays when a selection from the text up past it is deleted, cut, typed or pasted over', async ({ page, request }) => {
    const rest = ' here.\n\nSecond paragraph.\n\\end{document}\n';
    for (const [key, result] of [['Backspace', rest], ['Delete', rest], ['ControlOrMeta+x', rest], ['x', `x${rest}`], ['Enter', rest]]) {
      await fresh(page);
      await caret(page, DOC.indexOf(' here'));
      await toTop(page, 'Shift+ArrowUp');
      await page.keyboard.press(key);
      // (Enter over structure takes the text and adds no line, as with the preamble folded)
      expect(await text(page), key).toBe(HEAD + result);
      expect((await view(page)).head, key).toBeGreaterThanOrEqual(HEAD.length);
    }
    // the cut above left only text on the clipboard: it goes in over the same selection
    await fresh(page);
    await caret(page, DOC.indexOf(' here'));
    await toTop(page, 'Shift+ArrowUp');
    await page.keyboard.press('ControlOrMeta+x');
    // (edits within half a second are one undo step)
    await page.waitForTimeout(700);
    await caret(page, HEAD.length + 1);
    await toTop(page, 'Shift+ArrowUp');
    await page.keyboard.press('ControlOrMeta+v');
    expect(await text(page)).toBe(`${HEAD}First wordshere.\n\nSecond paragraph.\n\\end{document}\n`);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => text(page)).toBe(HEAD + rest);
    await expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(HEAD + rest);
  });

  test('stays when the selection is dragged, or starts in the middle of it', async ({ page }) => {
    await fresh(page);
    const from = page.locator('.cm-line', { hasText: 'Second paragraph.' });
    const to = page.locator('.cm-line', { hasText: '\\usepackage' });
    for (const [a, b] of [[from, to], [to, from]]) {
      await fresh(page);
      const [p, q] = [(await a.boundingBox())!, (await b.boundingBox())!];
      await page.mouse.move(p.x + 60, p.y + p.height / 2);
      await page.mouse.down();
      await page.mouse.move(q.x + 40, (p.y + q.y) / 2, { steps: 4 });
      await page.mouse.move(q.x + 60, q.y + q.height / 2, { steps: 4 });
      await page.mouse.up();
      const sel = await view(page);
      expect(sel.from).toBeLessThan(HEAD.length - 1);
      expect(sel.to).toBeGreaterThan(HEAD.length);
      // a cut, then a delete key and a letter: none of them takes what the one before kept
      await page.keyboard.press('ControlOrMeta+x');
      await page.keyboard.press('Backspace');
      await page.keyboard.type('x');
      const now = await text(page);
      expect(now.startsWith(`${HEAD}x`)).toBe(true);
      expect(now).not.toContain('First');
    }
  });

  test('stays when an input method composes over the selection, and with dgg in Vim', async ({ page, browserName }) => {
    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await fresh(page);
      await caret(page, DOC.indexOf(' here'));
      await toTop(page, 'Shift+ArrowUp');
      await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.insertText', { text: 'é' });
      await expect.poll(() => text(page)).toBe(DOC.replace('First words', 'é'));
    }
    await page.evaluate(() => localStorage.setItem('aldine.vim', '1'));
    await page.reload();
    await expect(page.locator('.cm-vim-panel')).toContainText('--NORMAL--', { timeout: 15_000 });
    await fresh(page);
    await caret(page, DOC.indexOf(' here'));
    for (const key of ['d', 'g', 'g']) await page.keyboard.press(key);
    await expect.poll(() => text(page)).toBe(DOC.replace('First words here.\n', ''));
  });

  test('stays when a delete key is held at the top of the text', async ({ page }) => {
    const keys = ['Backspace', mac ? 'Alt+Backspace' : 'Control+Backspace', ...(mac ? ['Meta+Backspace'] : [])];
    for (const doc of [DOC, TITLED]) {
      const top = doc.slice(0, doc.indexOf('First'));
      for (const open of [true, false]) {
        for (const key of keys) {
          await fresh(page, doc, open);
          await caret(page, doc.indexOf(' words'));
          for (let i = 0; i < 12; i++) await page.keyboard.press(key);
          expect(await text(page), `${key}, ${open ? 'open' : 'folded'}`).toBe(top + doc.slice(doc.indexOf(' words')));
          await expect(page.getByTestId('vis-preamble')).toHaveAttribute('aria-expanded', String(open));
        }
      }
    }
  });

  test('is edited as before by itself, and Select all takes the whole document', async ({ page }) => {
    await fresh(page);
    await caret(page, HEAD.indexOf('{Ada}') + 4);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.type('Bo');
    expect(await text(page)).toBe(DOC.replace('Ada', 'Bo'));
    // whole lines of it, down to the start of the line after them
    await fresh(page);
    await caret(page, HEAD.indexOf('\\title'));
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe(DOC.replace('\\title{A Title}\n\\author{Ada}\n', ''));
    await fresh(page);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe('');
  });

  test('shows the selection over it', async ({ page }) => {
    await fresh(page);
    await page.keyboard.press('ControlOrMeta+a');
    // the selection is drawn beneath the lines: a line's own background must let it through
    const alpha = async () => {
      const color = await page.locator('.cm-line.cm-vis-pre').first().evaluate((el) => getComputedStyle(el).backgroundColor);
      return Number(/[/,]\s*([\d.]+)\)$/.exec(color)?.[1] ?? 1);
    };
    await expect.poll(alpha).toBeGreaterThan(0);
    expect(await alpha()).toBeLessThan(0.2);
  });
});
