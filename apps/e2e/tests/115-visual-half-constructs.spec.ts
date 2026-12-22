import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * A deletion over a selection that would leave a hidden \begin of a list or
 * table without its \end, or the other way round, does not happen and says
 * so; every other edit does what it says, word deletes from a caret too. Real keys, checked on the
 * bytes.
 */

const PAPER = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\section{Convergence}',
  '',
  'Prior work \\emph{exists here} today.',
  '\\begin{itemize}',
  '  \\item Most sessions converge.',
  '  \\item The slow tail is offline.',
  '\\end{itemize}',
  '\\begin{itemize}',
  '  \\item Another list.',
  '\\end{itemize}',
  'plain end',
  '\\end{document}',
  '',
].join('\n');

const MESSAGE = 'Nothing was deleted: the selection takes only half of a list or table.';
/** The word-delete modifier: Option on a Mac, Control elsewhere. */
const word = process.platform === 'darwin' ? 'Alt' : 'Control';

type View = { state: { doc: { toString(): string } }; dispatch(s: unknown): void; focus(): void };

const text = (page: Page) => page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view.state.doc.toString());
const stored = async (request: APIRequestContext, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

/** Selects from `anchor` to `head`, offsets in PAPER, as a drag would. */
const select = (page: Page, anchor: number, head = anchor) => page.evaluate(([a, h]) => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  v.dispatch({ selection: { anchor: a, head: h }, userEvent: 'select.pointer' });
  v.focus();
}, [anchor, head]);

const start = (s: string) => PAPER.indexOf(s);
const end = (s: string) => PAPER.indexOf(s) + s.length;

/** Puts `doc` in the editor in place of what it holds, past Visual's filters. */
const load = (page: Page, doc: string) => page.evaluate((d) => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: View } } }).cmTile.root.view;
  v.dispatch({ changes: { from: 0, to: v.state.doc.toString().length, insert: d }, filter: false });
}, doc);

test.describe('half of a hidden list', () => {
  let id = '';
  test.beforeEach(async ({ page, request }) => {
    await page.addInitScript(() => window.localStorage.setItem('aldine.editorMode', 'visual'));
    id = await createProject(request, 'Half Constructs');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: PAPER } });
    await openProject(page, id);
  });
  test.afterEach(async ({ request }) => cleanup(request, id));

  test('is never left behind by a delete, a cut or typing over a selection, and the refusal says so once', async ({ page, request }) => {
    const [a, b] = [start('today'), end('Most sess')];
    await select(page, a, b);
    // held down: one message
    for (let i = 0; i < 6; i++) await page.keyboard.down('Backspace');
    await page.keyboard.up('Backspace');
    expect(await text(page)).toBe(PAPER);
    await expect(page.getByText(MESSAGE)).toHaveCount(1);
    for (const [anchor, head] of [[a, b], [b, a]]) {
      for (const key of ['Backspace', 'Delete', 'ControlOrMeta+x', 'x', 'Enter']) {
        await select(page, anchor, head);
        await page.keyboard.press(key);
        expect(await text(page), key).toBe(PAPER);
      }
    }
    // the editor goes on: what is typed next arrives, once
    await select(page, end('plain end'));
    await page.keyboard.type('!');
    await expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(PAPER.replace('plain end', 'plain end!'));
  });

  test('word deletes from a caret take a style, a link or a heading word by word, forwards and backwards', async ({ page }) => {
    const body = (line: string) => `\\documentclass{article}\n\\begin{document}\nabove\n\n${line}\n\nplain end\n\\end{document}\n`;
    // the line, where the caret goes (|), the key, and what it comes to
    const cases = [
      ['this is \\textbf{important} |here.', 'Backspace', 'this is here.'],
      ['this is| \\textbf{important} here.', 'Delete', 'this is here.'],
      ['this is \\emph{one two} |here.', 'Backspace', 'this is here.'],
      ['this is| \\emph{one two} here.', 'Delete', 'this is here.'],
      ['this is \\url{http://a.b/c} |here.', 'Backspace', 'this is here.'],
      ['this is| \\url{http://a.b/c} here.', 'Delete', 'this is here.'],
      ['before\n\\section{Two words}\n|after it', 'Backspace', 'before\nafter it'],
      ['before|\n\\section{Two words}\nafter it', 'Delete', 'before\nafter it'],
    ];
    for (const [line, key, result] of cases) {
      const doc = body(line);
      await load(page, doc.replace('|', ''));
      await select(page, doc.indexOf('|'));
      let last = await text(page);
      for (let i = 0; i < 16 && last !== body(result); i++) {
        await page.keyboard.press(`${word}+${key}`);
        const now = await text(page);
        expect(now.length, `${key} ${i + 1} in ${line}`).toBeLessThan(last.length);
        last = now;
      }
      expect(last).toBe(body(result));
    }
    await expect(page.getByText(MESSAGE)).toHaveCount(0);
  });

  test('is removed when that repairs the document, a list without its \\end', async ({ page }) => {
    const doc = '\\documentclass{article}\n\\begin{document}\nIntro text:\n\\begin{itemize}\n  \\item One two.\nplain end\n\\end{document}\n';
    await load(page, doc);
    const [a, b] = [doc.indexOf('text:'), doc.indexOf('wo.')];
    await select(page, a, b);
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe(doc.slice(0, a) + doc.slice(b));
  });

  test('whole constructs, text inside one and two lists joined go as before, and undo brings them back', async ({ page }) => {
    const cases: Array<[number, number]> = [
      [start('Prior'), end('today')],
      [start('today'), end('offline.\n\\end{itemize}')],
      [start('sessions'), end('slow')],
      [start('\n\\end{itemize}'), end('\\end{itemize}\n\\begin{itemize}')],
    ];
    for (const [a, b] of cases) {
      await select(page, a, b);
      await page.keyboard.press('Backspace');
      expect(await text(page)).toBe(PAPER.slice(0, a) + PAPER.slice(b));
      await page.keyboard.press('ControlOrMeta+z');
      await expect.poll(() => text(page)).toBe(PAPER);
    }
    await expect(page.getByText(MESSAGE)).toHaveCount(0);
  });

  test('Source mode deletes what is selected', async ({ page }) => {
    await page.getByTestId('mode-source').click();
    const [a, b] = [start('today'), end('Most sess')];
    await select(page, a, b);
    await page.keyboard.press('Backspace');
    expect(await text(page)).toBe(PAPER.slice(0, a) + PAPER.slice(b));
  });
});
