import { test, expect } from '../fixtures';
import { type APIRequestContext, type Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * LaTeX typed key by key ends up as typed, in Visual as in Source. The `}`
 * the editor adds stands after the caret, so a `\` typed before it makes
 * `\}` for a moment: an escape Visual draws as one character.
 */

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

type Req = APIRequestContext;
type View = { state: { selection: { main: { head: number } }; doc: { toString(): string; length: number } }; dispatch(s: unknown): void; focus(): void };

const stored = async (request: Req, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** The editor's text and caret, read from the page (CodeMirror keeps its view on the content's tile). */
const view = (page: Page) => page.evaluate(() => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  return { head: v.state.selection.main.head, doc: v.state.doc.toString() };
});

const mode = async (page: Page, name: 'visual' | 'source') => {
  await page.getByTestId(`mode-${name}`).click();
  await expect(page.getByTestId(`mode-${name}`)).toHaveAttribute('aria-checked', 'true');
};

/** Puts `marked` in the editor, the caret at its `|`, and shows it in `name`. Written in Source: Visual keeps hidden structure from a script's replacement too. */
async function load(page: Page, marked: string, name: 'visual' | 'source') {
  await mode(page, 'source');
  await page.evaluate((text) => {
    const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: text } });
  }, marked.replace('|', ''));
  await mode(page, name);
  await page.evaluate((at) => {
    const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
    v.dispatch({ selection: { anchor: at } });
    v.focus();
  }, marked.indexOf('|'));
}

const list = (page: Page) => page.locator('.cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)');

const CASES = [
  '\\date{\\today}',
  '\\title{On 50\\% of \\LaTeX{} users}',
  '\\footnote{a \\url{x}}',
  '\\section{A \\& B}',
  '\\emph{\\textbf{x} y}',
  '\\caption{\\label{fig:a}Text}',
  '$\\alpha_{\\beta}$',
  '\\[\\frac{\\partial f}{\\partial x}\\]',
  '\\"{o}',
  '\\{a, b\\}',
  '\\textbf{\\{a\\}}',
  '\\textbf{50\\%}',
  'a\\textasciitilde{}b \\ldots{} c',
];
const ROW = ['\\\\', 'c & \\textbf{\\$5} \\\\'];

/** Where the text is typed: `|` is the caret. */
const PLACES: Record<string, { doc: string; cases: string[] }> = {
  body: { doc: 'Some prose here.\n\n|\n\nAnd more.\n', cases: CASES },
  'middle of a sentence': { doc: 'Some prose | goes on.\n', cases: CASES },
  'list item': { doc: '\\begin{itemize}\n\\item One\n\\item Two |\n\\end{itemize}\nAfter.\n', cases: CASES },
  'table row': { doc: '\\begin{tabular}{ll}\na & b |\n\\end{tabular}\nAfter.\n', cases: ROW },
  preamble: {
    doc: '\\documentclass{article}\n|\n\\begin{document}\n\\maketitle\nText.\n\\end{document}\n',
    cases: ['\\title{On 50\\% of \\LaTeX{} users}', '\\author{A \\& B \\and \\emph{C}}', '\\date{\\today}'],
  },
};

/** Types every case in every place and returns what came out different. */
async function typeAll(page: Page, name: 'visual' | 'source', delay: number): Promise<string[]> {
  const wrong: string[] = [];
  for (const [place, { doc, cases }] of Object.entries(PLACES)) {
    const at = doc.indexOf('|');
    const [before, after] = [doc.slice(0, at), doc.slice(at + 1)];
    for (const text of cases) {
      await load(page, doc, name);
      expect((await view(page)).head, `the caret in ${place}`).toBe(at);
      await page.keyboard.type(text, { delay });
      const got = await view(page);
      if (got.doc !== before + text + after) wrong.push(`${place}: ${text} -> ${got.doc.slice(at, Math.max(at, got.doc.length - after.length))}`);
      else if (got.head !== at + text.length) wrong.push(`${place}: ${text} -> caret at ${got.head - at}`);
      await page.keyboard.press('Escape');
    }
  }
  return wrong;
}

test.describe('LaTeX typed key by key', () => {
  let id: string;
  test.beforeEach(async ({ page, request, browserName }) => {
    id = await createProject(request, `Typed LaTeX ${browserName}`);
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'Some prose here.\n' } });
    await openProject(page, id);
  });
  test.afterEach(async ({ request }) => { await cleanup(request, id); });

  for (const delay of [0, 40]) {
    test(`Visual keeps the bytes and the caret, ${delay} ms a key`, async ({ page, request }) => {
      expect(await typeAll(page, 'visual', delay)).toEqual([]);
      const { doc } = await view(page);
      await expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(doc);
    });
  }

  test('Source keeps the bytes and the caret', async ({ page }) => {
    expect(await typeAll(page, 'source', 0)).toEqual([]);
  });

  test('undo, Backspace and the completion list work around a `\\` typed before the added brace', async ({ page }) => {
    const doc = 'Some prose |\n';
    const text = async () => (await view(page)).doc;

    await load(page, doc, 'visual');
    await page.waitForTimeout(600); // past the undo manager's capture window: the typing is a step of its own
    await page.keyboard.type('\\date{\\today}');
    expect(await text()).toBe('Some prose \\date{\\today}\n');
    await page.keyboard.press('Escape');
    for (let i = 0; i < 3 && (await text()) !== 'Some prose \n'; i++) await page.keyboard.press(`${mod}+z`);
    expect(await text()).toBe('Some prose \n');

    await load(page, doc, 'visual');
    await page.keyboard.type('\\date{\\');
    expect(await view(page)).toEqual({ doc: 'Some prose \\date{\\}\n', head: 'Some prose \\date{\\'.length });
    await page.keyboard.press('Backspace');
    expect(await view(page)).toEqual({ doc: 'Some prose \\date{}\n', head: 'Some prose \\date{'.length });
    await page.keyboard.type('May}');
    expect(await text()).toBe('Some prose \\date{May}\n');

    await load(page, doc, 'visual');
    await page.keyboard.type('\\footnote{\\');
    await expect(list(page)).toBeVisible();
    await page.keyboard.type('textb');
    await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText('\\textbf');
    // Enter falls through to a newline for CodeMirror's interactionDelay (75 ms) after the list opens
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await page.keyboard.type('x');
    expect(await text()).toBe('Some prose \\footnote{\\textbf{x}}\n');
  });

  test('a typo deleted right after the `\` leaves the text as typed', async ({ page }) => {
    const cases: Array<[string[], string]> = [
      [['\\date{\\r', 'Backspace', 'today}'], '\\date{\\today}'],
      [['\\date{\\', 'r', 'x', 'Backspace', 'Backspace', 'today}'], '\\date{\\today}'],
      [['\\date{\\\\', 'Backspace', 'today}'], '\\date{\\today}'],
      [['\\date{\\r\\', 'Backspace', 'Backspace', 'today}'], '\\date{\\today}'],
      [['\\textbf{\\emph{\\r', 'Backspace', 'LaTeX}}'], '\\textbf{\\emph{\\LaTeX}}'],
    ];
    for (const [keys, expected] of cases) {
      await load(page, 'Some prose |\n', 'visual');
      for (const key of keys) {
        if (key === 'Backspace') await page.keyboard.press(key);
        else await page.keyboard.type(key);
      }
      expect((await view(page)).doc, keys.join(' ')).toBe(`Some prose ${expected}\n`);
      await page.keyboard.press('Escape');
    }
  });

  test('once the caret has moved away, an escape is one character again', async ({ page }) => {
    const open = 'Some prose \\date{'.length;
    await load(page, 'Some prose |\n', 'visual');
    await page.keyboard.type('\\date{\\r');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    expect((await view(page)).doc).toBe('Some prose \\date{\\}\n');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    // the caret steps over the whole `\}`, never between its characters
    const seen: number[] = [];
    for (let i = 0; i < 3; i++) { seen.push((await view(page)).head); await page.keyboard.press('ArrowRight'); }
    expect(seen).not.toContain(open + 1);
  });

  test('an escape that is already there is still one step for the arrows and Backspace', async ({ page }) => {
    const doc = 'a\\}b 50\\% c\n';
    await load(page, `|${doc}`, 'visual');
    const steps = [0];
    for (let i = 0; i < 8; i++) { await page.keyboard.press('ArrowRight'); steps.push((await view(page)).head); }
    expect(steps).toEqual([0, 1, 3, 4, 5, 6, 7, 9, 10]);
    const back: number[] = [];
    for (let i = 0; i < 8; i++) { await page.keyboard.press('ArrowLeft'); back.push((await view(page)).head); }
    expect(back).toEqual([9, 7, 6, 5, 4, 3, 1, 0]);
    await load(page, 'a\\}| b\n', 'visual');
    await page.keyboard.press('Backspace');
    expect(await view(page)).toEqual({ doc: 'a b\n', head: 1 });
  });

  test('a word typed after a drawn `\\ldots` or bullet gets the space that keeps the command whole', async ({ page }) => {
    const item = '\\begin{itemize}\n\\item One\n|\n\\end{itemize}\n';
    const picks: Array<[string, string, string, string, string]> = [
      ['so |\n', '\\ldot', '\\ldots', 'and', 'so \\ldots and\n'],
      [item, '\\ite', '\\item', 'Two', item.replace('|', '\\item Two')],
    ];
    for (const [doc, prefix, label, word, expected] of picks) {
      for (const key of ['Enter', 'Tab']) {
        await load(page, doc, 'visual');
        await page.keyboard.type(prefix);
        await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText(label);
        // a list this young (interactionDelay, 75 ms) does not take the key yet
        await page.waitForTimeout(150);
        await page.keyboard.press(key);
        await page.keyboard.type(word);
        expect((await view(page)).doc, `${prefix} ${key} ${word}`).toBe(expected);
        await page.keyboard.press('Escape');
      }
    }

    await load(page, 'so |\n', 'visual');
    await page.keyboard.type('\\ldots');
    await expect(page.locator('.cm-content')).toContainText('so …');
    await page.keyboard.type('and');
    expect((await view(page)).doc).toBe('so \\ldots and\n');

    for (const first of [[], [',', 'Backspace']]) {
      await load(page, 'so \\ldots|\n', 'visual');
      for (const key of first) await page.keyboard.press(key);
      await page.keyboard.type('and');
      expect((await view(page)).doc).toBe('so \\ldots and\n');
    }
  });

  test('in Vim normal mode an escape stays one unit', async ({ page }) => {
    await page.getByTestId('project-settings-open').click();
    await page.getByTestId('settings-tab-editor').click();
    await page.getByTestId('settings-vim').check();
    await page.getByTestId('settings-close').click();
    const cases: Array<[string, string, string]> = [
      ['50|\\% of all\n', 'az', '50\\%z of all\n'],
      ['a |\\%b\n', 'x', 'a %b\n'],
      ['a \\%|b\n', 'X', 'a \\b\n'],
      ['a |\\}b\n', 'dl', 'a }b\n'],
      ['a |\\ldots b\n', 'dw', 'a ldots b\n'],
    ];
    for (const [doc, keys, expected] of cases) {
      await load(page, doc, 'visual');
      // Vim loads on demand: keys typed before it is there are text
      await expect(page.locator('.cm-vim-panel')).toContainText('--NORMAL--', { timeout: 15_000 });
      await page.keyboard.type(keys, { delay: 60 });
      expect((await view(page)).doc, `${doc.trim()} ${keys}`).toBe(expected);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });
});
