import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * A selection across one end of a heading takes the text and leaves the
 * heading its braces. Real keys and pointer, checked on the bytes.
 */

const HEAD = '\\documentclass{article}\n\\begin{document}\n';
const DOC = `${HEAD}Above text.\n\n\\section{Heading}\\label{sec:h}\nAlpha text.\n\nLast line.\n\\end{document}\n`;

type Main = { anchor: number; head: number };
type View = { state: { doc: { toString(): string; length: number }; selection: { main: Main } }; dispatch(s: unknown): void; focus(): void };

const view = (page: Page) => page.evaluate(() => {
  const { state } = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  const { anchor, head } = state.selection.main;
  return { doc: state.doc.toString(), anchor, head };
});
const text = async (page: Page) => (await view(page)).doc;
const stored = async (request: APIRequestContext, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** Puts `doc` back, past Visual's filters, with the caret at `pos` as a click there does. */
const fresh = (page: Page, pos: number, doc = DOC) => page.evaluate(([d, at]) => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: d }, filter: false });
  v.dispatch({ selection: { anchor: at }, userEvent: 'select.pointer' });
  v.focus();
}, [doc, pos] as const);

/** Selects with Shift and the arrow keys from the caret until the head is at `pos`. */
async function selectTo(page: Page, pos: number) {
  for (let i = 0; i < 80; i++) {
    const { head } = await view(page);
    if (head === pos) return;
    await page.keyboard.press(head < pos ? 'Shift+ArrowRight' : 'Shift+ArrowLeft');
  }
  expect((await view(page)).head).toBe(pos);
}

const at = (s: string) => DOC.indexOf(s);
const DOWN = [at('ding}'), at('pha text')] as const;
const UP = [at(' text.\n\n\\section'), at('ding}')] as const;
const down = (typed = '') => DOC.replace('ding}\\label{sec:h}\nAl', `${typed}}\\label{sec:h}\n`);
const up = (typed = '') => DOC.replace(' text.\n\n\\section{Hea', `${typed}\n\\section{`);

test.describe('a selection across the end of a heading', () => {
  let id = '';
  test.beforeEach(async ({ page, request }) => {
    await page.addInitScript(() => window.localStorage.setItem('aldine.editorMode', 'visual'));
    id = await createProject(request, 'Heading Ends');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
    await openProject(page, id);
  });
  test.afterEach(async ({ request }) => cleanup(request, id));

  test('keeps the heading whole when it is deleted, typed or pasted over, in either direction', async ({ page, request }) => {
    const cases: Array<[string, string]> = [['Backspace', ''], ['Delete', ''], ['x', 'x']];
    for (const [key, typed] of cases) {
      for (const [[from, to], want] of [[DOWN, down(typed)], [UP, up(typed)]] as const) {
        for (const [a, h] of [[from, to], [to, from]]) {
          await fresh(page, a);
          await selectTo(page, h);
          await page.keyboard.press(key);
          expect(await text(page), `${key} ${a}-${h}`).toBe(want);
        }
      }
    }
    // typing goes on in the heading
    await page.keyboard.type('ven');
    // lines pasted over such a selection go below the heading
    await fresh(page, at('Above'));
    await selectTo(page, at('\\section'));
    await page.keyboard.press('ControlOrMeta+c');
    await fresh(page, DOWN[0]);
    await selectTo(page, DOWN[1]);
    await page.keyboard.press('ControlOrMeta+v');
    expect(await text(page)).toBe(down().replace('\npha', '\nAbove text.\n\npha'));
    await expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(await text(page));
  });

  test('a cut pasted back in place restores the exact text, and so do d and p in Vim', async ({ page }) => {
    for (const [a, h] of [DOWN, [DOWN[1], DOWN[0]], UP, [at('Heading'), DOWN[1]], [UP[0], at('}\\label')]]) {
      await fresh(page, a);
      await selectTo(page, h);
      await page.keyboard.press('ControlOrMeta+x');
      expect(await text(page)).not.toBe(DOC);
      await page.keyboard.press('ControlOrMeta+v');
      expect(await text(page), `${a}-${h}`).toBe(DOC);
    }
    await page.evaluate(() => localStorage.setItem('aldine.vim', '1'));
    await page.reload();
    await expect(page.locator('.cm-vim-panel')).toContainText('--NORMAL--', { timeout: 15_000 });
    await fresh(page, DOWN[0]);
    // to the blank line after the text below
    for (const key of ['v', '}', 'd']) await page.keyboard.press(key);
    await expect.poll(() => text(page)).not.toContain('Alpha');
    await page.waitForTimeout(300);
    await page.keyboard.press('P');
    await expect.poll(() => text(page)).toBe(DOC);
  });

  test('undo is one step back to the same text and selection', async ({ page }) => {
    for (const [from, to] of [DOWN, UP]) {
      for (const key of ['Backspace', 'x']) {
        await fresh(page, from);
        await selectTo(page, to);
        const before = await view(page);
        // (edits within half a second are one undo step)
        await page.waitForTimeout(700);
        await page.keyboard.press(key);
        expect(await text(page)).not.toBe(DOC);
        await page.keyboard.press('ControlOrMeta+z');
        await expect.poll(() => view(page)).toEqual(before);
      }
    }
  });

  test('Enter, the line break alone, the title alone, and the whole heading', async ({ page }) => {
    await fresh(page, DOWN[0]);
    await selectTo(page, DOWN[1]);
    await page.keyboard.press('Enter');
    await page.keyboard.type('New al');
    expect(await text(page)).toBe(down().replace('\npha', '\nNew alpha'));
    // from the end of the title to the start of the next line
    await fresh(page, at('}\\label'));
    await selectTo(page, at('Alpha'));
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe(DOC);
    // Shift+End, then a new title
    await fresh(page, at('Heading'));
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+ArrowRight' : 'Shift+End');
    await page.keyboard.type('Results');
    expect(await text(page)).toBe(DOC.replace('Heading', 'Results'));
    // a triple click takes the heading and its line break
    await fresh(page, at('Last'));
    await page.locator('.cm-line', { hasText: 'Heading' }).click({ clickCount: 3, position: { x: 40, y: 20 } });
    await page.keyboard.press('Backspace');
    const rest = await text(page);
    expect(rest).not.toContain('Heading');
    expect(rest.split('{').length).toBe(rest.split('}').length);
    expect(rest).toContain('Alpha text.');
    await fresh(page, at('Last'));
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe('');
  });

  test('an input method announced by its key composes in the heading, and one that is not loses no text', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP');
    const cdp = await page.context().newCDPSession(page);
    const compose = async () => {
      await cdp.send('Input.imeSetComposition', { text: '日', selectionStart: 1, selectionEnd: 1 });
      await cdp.send('Input.imeSetComposition', { text: '日本', selectionStart: 2, selectionEnd: 2 });
      await cdp.send('Input.insertText', { text: '日本' });
      await page.waitForTimeout(300);
      await page.keyboard.type('ab');
    };
    // (the whole title and text below it: the heading goes, and the text stands before what is left)
    const whole = DOC.replace('\\section{Heading}\\label{sec:h}\nAl', '日本ab');
    for (const [[from, to], want] of [[DOWN, down('日本ab')], [UP, up('日本ab')], [[at('Heading'), DOWN[1]], whole]] as const) {
      await fresh(page, from);
      await selectTo(page, to);
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', windowsVirtualKeyCode: 229 });
      await compose();
      await expect.poll(() => text(page)).toBe(want);
    }
    // Safari's order, dictation: the text replaces exactly the selection
    for (const [from, to] of [DOWN, UP]) {
      await fresh(page, from);
      await selectTo(page, to);
      await compose();
      await expect.poll(() => text(page), `${from}-${to}`).toBe(`${DOC.slice(0, from)}日本ab${DOC.slice(to)}`);
    }
  });

  test('Source mode deletes exactly what is selected', async ({ page }) => {
    await page.getByTestId('mode-source').click();
    await fresh(page, DOWN[0]);
    await selectTo(page, DOWN[1]);
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe(DOC.slice(0, DOWN[0]) + DOC.slice(DOWN[1]));
  });
});
