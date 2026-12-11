import { test, expect, LINUX_FONTS, type Page, type APIRequestContext, type Browser } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/**
 * Visual mode structure (design audit 2026-12, batch 8): the preamble row,
 * the title block, theorem/proof/abstract environments, margin labels,
 * Beamer cards and, behind aldine.experimental.visualJoin, paragraph
 * joining. Each of these hides source behind an atomic range, so caret
 * navigation across them is tested here key by key, and every test ends on
 * the stored bytes.
 *
 * Every suite runs twice: with the app's fonts, and with the fonts Linux CI
 * falls back to (DejaVu/Liberation), whose metrics move click and arrow
 * targets. Nothing here clicks at a pixel offset inside a mixed-font line.
 */

const ARTICLE = [
  '\\documentclass[11pt,a4paper]{article}',
  '\\usepackage{amsmath,amsthm}',
  '\\usepackage{hyperref}',
  '\\newtheorem{theorem}{Theorem}[section]',
  '\\newtheorem{lemma}[theorem]{Lemma}',
  '\\title{A \\emph{Fast} Method}',
  '\\author{Ada Lovelace \\and Grace Hopper}',
  '\\date{2026}',
  '\\begin{document}',
  '\\maketitle',
  '\\begin{abstract}',
  'We study things.',
  '\\end{abstract}',
  '\\section{Intro}',
  'Some prose here',
  'that wraps in the source.',
  '\\label{sec:prose}',
  '',
  '\\begin{theorem}[Convergence]\\label{thm:conv}',
  'Every sequence converges.',
  '\\end{theorem}',
  '\\begin{lemma}',
  'A lemma.',
  '\\end{lemma}',
  '\\begin{proof}[Proof sketch]',
  'Easy.',
  '\\end{proof}',
  'See \\label{inline} here.',
  'plain end',
  '\\end{document}',
  '',
].join('\n');

const BEAMER = [
  '\\documentclass{beamer}',
  '\\title{Talk}',
  '\\begin{document}',
  '\\begin{frame}{First slide}',
  'Hello there',
  '\\end{frame}',
  '',
  '\\begin{frame}',
  '\\frametitle{Second}',
  'World',
  '\\end{frame}',
  'plain end',
  '\\end{document}',
  '',
].join('\n');

const PROSE = [
  '\\documentclass{article}',
  '\\begin{document}',
  'First line of prose',
  'second line of prose',
  'third line.',
  '',
  'Another paragraph.',
  'plain end',
  '\\end{document}',
  '',
].join('\n');

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';


type Req = APIRequestContext;

const stored = async (request: Req, id: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
const expectStored = (request: Req, id: string, expected: string) => expect.poll(() => stored(request, id), { timeout: 20_000 }).toBe(expected);

async function seed(request: Req, name: string, content: string) {
  const id = await createProject(request, name);
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
  return id;
}

/** The editor's state, read from the page (CodeMirror keeps its view on the content's tile). */
const view = (page: Page) => page.evaluate(() => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { state: { selection: { main: { head: number; anchor: number } }; doc: { toString(): string } } } } } }).cmTile.root.view;
  return { head: v.state.selection.main.head, anchor: v.state.selection.main.anchor, doc: v.state.doc.toString() };
});
const head = async (page: Page) => (await view(page)).head;
/** Sets the selection directly (anchor, head), as a script would. */
const setSel = (page: Page, anchor: number, headPos: number) => page.evaluate(([a, h]) => {
  const v = (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { dispatch(s: unknown): void; focus(): void } } } }).cmTile.root.view;
  v.dispatch({ selection: { anchor: a, head: h } });
  v.focus();
}, [anchor, headPos]);
/** The text as drawn, without collaborators' caret labels. */
const drawn = (page: Page) => page.evaluate(() => {
  const copy = document.querySelector('.cm-content')!.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.cm-ySelectionInfo').forEach((e) => e.remove());
  return copy.innerText;
});

/** The caret at the start of the line holding `text`, by keyboard: a click on the line, then Home. */
async function caretToLineStart(page: Page, text: string) {
  await page.locator('.cm-line', { hasText: text }).first().click();
  await page.keyboard.press('Home');
}

/** Types one marker character, checks where it went in the source, and takes it back out with Backspace. */
async function probe(page: Page, expectBefore: string) {
  await page.keyboard.type('¤');
  const { doc } = await view(page);
  expect(doc).toContain(`¤${expectBefore}`);
  await page.keyboard.press('Backspace');
}

/** Places a composition (IME) at the caret and commits it, as a Japanese input method does. */
async function compose(page: Page, text: string) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: text.slice(0, 1), selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
  await cdp.send('Input.insertText', { text });
  await cdp.detach();
}

for (const fonts of ['app fonts', 'Linux fallback fonts'] as const) {
  test.describe(`visual structure, ${fonts}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((css) => {
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
    });

    test('an article opens on its text: the preamble is one row, the title is set, environments and labels are drawn', async ({ page, request }) => {
      const id = await seed(request, 'Struct Render', ARTICLE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(page.getByTestId('vis-preamble')).toHaveText(/Preamble\s*· article, 11pt, a4paper · 3 packages/);
        const title = page.getByTestId('vis-titleblock');
        await expect(title).toContainText('A Fast Method');
        await expect(title).toContainText('Ada Lovelace');
        await expect(title).toContainText('2026');
        const labels = page.getByTestId('vis-envlabel');
        await expect(labels).toHaveText([/Abstract/, /Theorem 1\.1 \(Convergence\)\./, /Lemma 1\.2\./, /Proof sketch\./]);
        await expect(page.getByTestId('vis-label').locator('[aria-hidden="true"]')).toHaveText(['sec:prose', 'thm:conv', 'inline']);
        await expect(page.getByTestId('vis-label').first()).toContainText('Label sec:prose');
        await expect(page.getByTestId('vis-titleblock')).toHaveAttribute('role', 'group');
        const text = await drawn(page);
        for (const markup of ['\\documentclass', '\\maketitle', '\\begin{abstract}', '\\begin{theorem}', '\\end{proof}', '\\label{', '\\end{document}']) expect(text).not.toContain(markup);
        // the end-of-proof mark is drawn after the last word, never a character of its own
        expect(await page.locator('.cm-vis-qedmark').evaluate((e) => getComputedStyle(e, '::after').content)).toContain('∎');
        await expect(page.locator('.cm-line.cm-vis-env').first()).toBeVisible();
      } finally {
        await cleanup(request, id);
      }
    });

    test('a cursor tour across every hidden range writes nothing', async ({ page, request }) => {
      const id = await seed(request, 'Struct Tour', ARTICLE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.keyboard.press(`${mod}+End`);
        for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp');
        for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowDown');
        await caretToLineStart(page, 'Some prose');
        for (let i = 0; i < 160; i++) await page.keyboard.press('ArrowRight');
        for (let i = 0; i < 160; i++) await page.keyboard.press('ArrowLeft');
        for (const line of ['We study', 'Every sequence', 'A lemma', 'Easy.', 'See ']) {
          await caretToLineStart(page, line);
          await page.keyboard.press('End');
          await page.keyboard.press('Home');
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('ArrowUp');
        }
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.waitForTimeout(2500);
        expect(await stored(request, id)).toBe(ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('arrows step over a hidden \\begin and \\end line, never resting on it, and Home and End stay in the text', async ({ page, request }) => {
      const id = await seed(request, 'Struct Arrows', ARTICLE);
      try {
        await openProject(page, id);
        const every = ARTICLE.indexOf('Every sequence');
        const begin = ARTICLE.indexOf('\\begin{theorem}');
        await caretToLineStart(page, 'Every sequence');
        expect(await head(page)).toBe(every);
        // left: over the hidden \begin line to the blank line above
        await page.keyboard.press('ArrowLeft');
        expect(await head(page)).toBe(begin - 1);
        await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(every);
        // up: never onto the hidden line
        await page.keyboard.press('ArrowUp');
        const up = await head(page);
        expect(up < begin || up > ARTICLE.indexOf('\n', begin)).toBe(true);
        // down from the theorem's last line: past \end{theorem} and \begin{lemma}, into the lemma
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('End');
        expect(await head(page)).toBe(ARTICLE.indexOf('\n', every));
        await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(ARTICLE.indexOf('A lemma.'));
        await page.keyboard.press('ArrowLeft');
        expect(await head(page)).toBe(ARTICLE.indexOf('\n', every));
        // Home lands after the run-in label, where typing goes into the body
        await page.keyboard.press('Home');
        await probe(page, 'Every sequence');
        await expect(page.locator('.cm-content')).not.toContainText('\\begin{theorem}');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('the preamble opens from the body by keyboard, its row or Find, keeps its row, and folds on the row or a key, not on a click in the text', async ({ page, request }) => {
      const id = await seed(request, 'Struct Preamble', ARTICLE);
      try {
        await openProject(page, id);
        const pre = ARTICLE.indexOf('\\begin{document}') + '\\begin{document}'.length;
        const row = page.getByTestId('vis-preamble');
        await expect(row).toHaveAttribute('aria-expanded', 'false');
        // left from the first line of text: the abstract's \begin and the title are stepped over, then the preamble opens
        await caretToLineStart(page, 'We study');
        await page.keyboard.press('ArrowLeft');
        expect(await head(page)).toBeLessThan(pre);
        await expect(page.locator('.cm-content')).toContainText('\\usepackage{hyperref}');
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('.cm-line.cm-vis-pre').first()).toBeVisible();
        // its first character keeps it open; the keyboard taking the caret into the body folds it
        await page.keyboard.press(`${mod}+Home`);
        expect(await head(page)).toBe(0);
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowDown');
        await expect(row).toHaveAttribute('aria-expanded', 'false');
        expect(await head(page)).toBeGreaterThan(pre);
        // Mod+Home from the body opens it; a click in the text leaves it open; the row folds it
        await page.keyboard.press(`${mod}+Home`);
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        const rowBox = await row.boundingBox();
        await row.click();
        await expect(row).toHaveAttribute('aria-expanded', 'false');
        // a click on the row opens it again, the row staying under the pointer
        await row.click();
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        const again = await row.boundingBox();
        expect(Math.abs((again?.y ?? 0) - (rowBox?.y ?? 0))).toBeLessThan(4);
        await expect(page.locator('.cm-content')).toContainText('\\newtheorem{lemma}');
        // Mod+Enter in it folds it
        await page.keyboard.press(`${mod}+Enter`);
        await expect(row).toHaveAttribute('aria-expanded', 'false');
        // Find: a match inside opens it
        await page.keyboard.press(`${mod}+f`);
        const panel = page.getByTestId('find');
        await expect(panel.locator('input[name=search]')).toBeFocused();
        await page.keyboard.type('hyperref');
        await page.keyboard.press('Enter');
        await expect(page.locator('.cm-content')).toContainText('\\usepackage{hyperref}');
        await page.keyboard.press('Escape');
        await row.click();
        await expect(row).toHaveAttribute('aria-expanded', 'false');
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('no caret position after a hidden \\end{document}: a click below, Mod+End, Down and Right stop on the last text', async ({ page, request }) => {
      const id = await seed(request, 'Struct End', ARTICLE);
      try {
        await openProject(page, id);
        const last = ARTICLE.indexOf('plain end') + 'plain end'.length;
        const box = await page.locator('.cm-line', { hasText: 'plain end' }).boundingBox();
        await page.mouse.click(box!.x + 300, box!.y + box!.height + 30);
        expect(await head(page)).toBe(last);
        await page.keyboard.type('!');
        await expectStored(request, id, ARTICLE.replace('plain end', 'plain end!'));
        await page.keyboard.press('Backspace');
        await expectStored(request, id, ARTICLE);
        for (const keys of [[`${mod}+End`], ['ArrowDown'], ['End', 'ArrowRight']]) {
          await caretToLineStart(page, 'plain end');
          for (const k of keys) await page.keyboard.press(k);
          expect(await head(page), keys.join('+')).toBe(last);
        }
        // and Delete there does not take \end{document}
        await page.keyboard.press('Delete');
        await page.waitForTimeout(600);
        expect(await stored(request, id)).toBe(ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a document with no text yet takes typing on a line of its own before \\end{document}', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\title{T}\n\\begin{document}\n\\maketitle\n\\end{document}\n';
      const id = await seed(request, 'Struct Empty', doc);
      try {
        await openProject(page, id);
        const box = await page.getByTestId('vis-titleblock').boundingBox();
        await page.mouse.click(box!.x + 300, box!.y + box!.height + 40);
        await page.keyboard.type('Hello');
        await expectStored(request, id, doc.replace('\\end{document}', 'Hello\n\\end{document}'));
        await expect(page.locator('.cm-line', { hasText: 'Hello' })).toBeVisible();
        for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBeGreaterThan(doc.indexOf('\\maketitle'));
      } finally {
        await cleanup(request, id);
      }
    });

    test('leaving a revealed \\begin line by End or Right, then Backspace or Delete, removes no hidden byte', async ({ page, request }) => {
      const id = await seed(request, 'Struct Leave', ARTICLE);
      try {
        await openProject(page, id);
        for (const [move, key] of [['End', 'Backspace'], ['End', 'Delete'], ['ArrowRight', 'Backspace'], ['ArrowRight', 'Delete']] as const) {
          await page.getByTestId('vis-envlabel').filter({ hasText: 'Theorem' }).click();
          await expect(page.locator('.cm-content')).toContainText('\\begin{theorem}[Convergence]');
          if (move === 'End') await page.keyboard.press('End');
          else for (let i = 0; i < 30 && (await head(page)) < ARTICLE.indexOf('Every'); i++) await page.keyboard.press('ArrowRight');
          expect(await head(page), move).toBe(ARTICLE.indexOf('Every'));
          await expect(page.locator('.cm-content')).not.toContainText('\\begin{theorem}');
          await page.keyboard.press(key);
          const doc = (await view(page)).doc;
          expect(doc, `${move} ${key}`).toContain('\\begin{theorem}[Convergence]\\label{thm:conv}\n');
          if (doc !== ARTICLE) { await page.keyboard.press(`${mod}+z`); }
          await expectStored(request, id, (await view(page)).doc);
          expect((await view(page)).doc.match(/\\begin\{theorem\}/g)?.length).toBe(1);
        }
        // the abstract: right from its label, then Backspace
        await caretToLineStart(page, 'We study');
        await page.keyboard.press('Backspace');
        expect((await view(page)).doc).toContain('\\begin{abstract}\n');
      } finally {
        await cleanup(request, id);
      }
    });

    test('a selection over hidden lines: Backspace, cut and typing remove only what shows and replace the same range', async ({ page, request }) => {
      const id = await seed(request, 'Struct Select', ARTICLE);
      try {
        await openProject(page, id);
        // Shift+Down from the last line, Backspace: the line goes, \end{document} stays
        await caretToLineStart(page, 'plain end');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Backspace');
        await expectStored(request, id, ARTICLE.replace('plain end\n', '\n'));
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        // Shift+Down in the theorem: \end{theorem} and \begin{lemma} stay, whole
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Backspace');
        let doc = (await view(page)).doc;
        expect(doc).toContain('\n\\end{theorem}\n\\begin{lemma}\n');
        expect(doc.match(/\\begin\{theorem\}/g)?.length).toBe(doc.match(/\\end\{theorem\}/g)?.length);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        // the invisible line break at the end of the theorem's text is never taken
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.press('Backspace');
        doc = (await view(page)).doc;
        expect(doc).toContain('converges.\n\\end{theorem}');
        if (doc !== ARTICLE) await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        // the same selection replaced by typing and deleted by Backspace leave the same source
        const sel = async () => { await caretToLineStart(page, 'Some prose here'); for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp'); };
        await sel();
        await page.keyboard.press('Backspace');
        const deleted = (await view(page)).doc;
        expect(deleted).toContain('\\begin{document}');
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        await sel();
        await page.keyboard.type('Z');
        const typed = (await view(page)).doc;
        expect(typed.replace('Z', '')).toBe(deleted);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        // cut keeps the hidden lines too
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press(`${mod}+x`);
        doc = (await view(page)).doc;
        // the lemma, covered whole, goes; the theorem's \end and the proof's \begin stay
        expect(doc).toContain('\\end{theorem}\n');
        expect(doc.match(/\\begin\{theorem\}/g)?.length).toBe(doc.match(/\\end\{theorem\}/g)?.length);
        expect(doc.match(/\\begin\{proof\}/g)?.length).toBe(doc.match(/\\end\{proof\}/g)?.length);
        // pasting the cut text elsewhere moves it, never doubling a \begin or an \end
        await caretToLineStart(page, 'plain end');
        await page.keyboard.press(`${mod}+v`);
        doc = (await view(page)).doc;
        for (const env of ['theorem', 'lemma', 'proof']) {
          expect(doc.match(new RegExp(`\\\\begin\\{${env}\\}`, 'g'))?.length ?? 0, env).toBe(doc.match(new RegExp(`\\\\end\\{${env}\\}`, 'g'))?.length ?? 0);
        }
        await page.keyboard.press(`${mod}+z`);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('End on a line with a joined \\label stays on its text; typing and Delete there keep the label and \\end{document}', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\begin{document}\nTail.\n\\label{last}\n\\end{document}\n';
      const id = await seed(request, 'Struct Tail', doc);
      try {
        await openProject(page, id);
        const end = doc.indexOf('Tail.') + 5;
        await caretToLineStart(page, 'Tail.');
        await page.keyboard.press('End');
        expect(await head(page)).toBe(end);
        await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(end);
        await page.keyboard.type('X');
        await expectStored(request, id, doc.replace('Tail.', 'Tail.X'));
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Delete');
        await page.keyboard.press('Delete');
        const after = (await view(page)).doc;
        expect(after).toContain('\\end{document}');
      } finally {
        await cleanup(request, id);
      }
    });

    test('two labels on one line both show, apart, in the margin', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\begin{document}\nSee \\label{first}\\label{second} here.\nplain end\n\\end{document}\n';
      const id = await seed(request, 'Struct Two Labels', doc);
      try {
        await openProject(page, id);
        await page.getByTestId('layout-editor').click().catch(() => {});
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        const tags = page.getByTestId('vis-label');
        await expect(tags).toHaveCount(2);
        const [a, b] = [await tags.nth(0).boundingBox(), await tags.nth(1).boundingBox()];
        const overlap = a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
        expect(overlap).toBeFalsy();
      } finally {
        await cleanup(request, id);
      }
    });

    test('in a middle-width pane a tag stays within its own line, right-to-left text or not, when the text fills the row (#477)', async ({ page, request }) => {
      const he = 'שלום עולם זה טקסט בעברית ארוך '.repeat(4);
      const en = 'Hello world this is some text '.repeat(4);
      // lengths across the point where the text alone fills a row: the tag has no room left beside it
      const lines = [he, en].flatMap((t, k) => Array.from({ length: 24 }, (_, i) => `${t.slice(0, 40 + i * 4)} \\label{${k ? 'en' : 'he'}${i}}`));
      const id = await seed(request, 'Struct RTL tags', ['\\documentclass{article}', '\\begin{document}', ...lines, 'plain end', '\\end{document}', ''].join('\n'));
      try {
        await page.setViewportSize({ width: 1100, height: 2400 });
        // the sidebar open, as it starts above 1100px: the pane is the middle width this is about
        await page.addInitScript(() => localStorage.setItem('aldine.sidebarHidden', '0'));
        await openProject(page, id);
        await page.getByTestId('layout-editor').click().catch(() => {});
        await expect(page.getByTestId('vis-label')).toHaveCount(48);
        const width = await page.locator('.cm-scroller').evaluate((e) => e.getBoundingClientRect().width);
        expect(width).toBeGreaterThanOrEqual(640);
        expect(width).toBeLessThan(1000);
        const escaped = await page.evaluate(() => [...document.querySelectorAll('[data-testid=vis-label]')].flatMap((t) => {
          const line = t.closest('.cm-line')!.getBoundingClientRect();
          const tag = t.getBoundingClientRect();
          return tag.top >= line.top - 0.5 && tag.bottom <= line.bottom + 0.5 ? [] : [t.textContent];
        }));
        expect(escaped).toEqual([]);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Find reaches a theorem\'s hidden \\begin line and a margin label, and shows them while selected', async ({ page, request }) => {
      const id = await seed(request, 'Struct Find', ARTICLE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.keyboard.press(`${mod}+f`);
        const panel = page.getByTestId('find');
        await expect(panel.locator('input[name=search]')).toBeFocused();
        await page.keyboard.type('Convergence');
        await page.keyboard.press('Enter');
        await expect(page.locator('.cm-content')).toContainText('\\begin{theorem}[Convergence]\\label{thm:conv}');
        await panel.locator('input[name=search]').fill('sec:prose');
        await page.keyboard.press('Enter');
        await expect(page.locator('.cm-content')).toContainText('\\label{sec:prose}');
        await panel.locator('input[name=search]').fill('Fast');
        await page.keyboard.press('Enter');
        await expect(page.locator('.cm-content')).toContainText('\\title{A \\emph{Fast} Method}');
        await page.keyboard.press('Escape');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        expect(await drawn(page)).not.toContain('\\label{');
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('clicks on the title, a run-in label and a margin tag put the caret in their source', async ({ page, request }) => {
      const id = await seed(request, 'Struct Clicks', ARTICLE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.getByTestId('vis-titleblock').getByText('A Fast Method').click();
        expect(await head(page)).toBe(ARTICLE.indexOf('Method}') + 'Method'.length);
        await expect(page.locator('.cm-content')).toContainText('\\title{A \\emph{Fast} Method}');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.getByTestId('vis-envlabel').filter({ hasText: 'Theorem' }).click();
        await expect(page.locator('.cm-content')).toContainText('\\begin{theorem}[Convergence]');
        // the note can be edited where the caret now is
        await page.keyboard.type(' rate');
        await expectStored(request, id, ARTICLE.replace('[Convergence]', '[Convergence rate]'));
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(page.getByTestId('vis-envlabel').filter({ hasText: 'Theorem' })).toContainText('(Convergence rate)');
        await page.getByTestId('vis-label').filter({ hasText: 'inline' }).click();
        await expect(page.locator('.cm-content')).toContainText('\\label{inline}');
        await page.keyboard.press(`${mod}+z`);
        await page.keyboard.press(`${mod}+z`);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a composition over a selection that crosses hidden lines replaces only what shows, once, and Backspace after it keeps them (H1)', async ({ page, request }) => {
      const id = await seed(request, 'Struct Compose Sel', ARTICLE);
      try {
        await openProject(page, id);
        await caretToLineStart(page, 'Every sequence');
        await setSel(page, ARTICLE.indexOf('converges.') + 8, ARTICLE.indexOf('A lemma') + 2);
        await compose(page, 'é');
        let doc = (await view(page)).doc;
        expect(doc).toContain('Every sequence convergeé\n\\end{theorem}\n\\begin{lemma}\nlemma.');
        expect(doc.match(/é/g)?.length).toBe(1);
        await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
        doc = (await view(page)).doc;
        expect(doc).toContain('\\end{theorem}\n\\begin{lemma}\n');
        // a selection from the top of the file into the body: the preamble stays
        await setSel(page, 0, ARTICLE.indexOf('We study') + 3);
        await compose(page, 'é');
        doc = (await view(page)).doc;
        expect(doc).toContain('\\begin{document}');
        expect(doc).toContain('\\documentclass');
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a composition with the caret on an empty body lands before \\end{document}, on its own line (M6)', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\begin{document}\n\\end{document}\n';
      const id = await seed(request, 'Struct Compose Empty', doc);
      try {
        await openProject(page, id);
        const box = await page.getByTestId('vis-preamble').boundingBox();
        await page.mouse.click(box!.x + 300, box!.y + box!.height + 30);
        await compose(page, 'é');
        await expect.poll(async () => (await view(page)).doc).toContain('é');
        const now = (await view(page)).doc;
        // on a line of its own, before \end{document}, never after it
        expect(now).toMatch(/\né\n\\end\{document\}\n$/);
        await expect(page.locator('.cm-line', { hasText: 'é' })).toBeVisible();
        await expectStored(request, id, now);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Shift+Left up into the abstract: typing replaces the same range Backspace deletes (M2)', async ({ page, request }) => {
      const id = await seed(request, 'Struct Abstract Sel', ARTICLE);
      try {
        await openProject(page, id);
        const sel = async () => { await caretToLineStart(page, 'Some prose'); for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight'); for (let i = 0; i < 12; i++) await page.keyboard.press('Shift+ArrowLeft'); };
        await sel();
        await page.keyboard.press('Backspace');
        const deleted = (await view(page)).doc;
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        await sel();
        await page.keyboard.type('Z');
        const typed = (await view(page)).doc;
        expect(typed.replace('Z', '')).toBe(deleted);
        expect(typed.match(/\\begin\{abstract\}/g)?.length ?? 0).toBe(typed.match(/\\end\{abstract\}/g)?.length ?? 0);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a second \\end{document} pasted into the body shows as source and traps nothing (M3)', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\begin{document}\nFirst.\n\\end{document}\nPASTED\n\\end{document}\n';
      const id = await seed(request, 'Struct Two Ends', doc);
      try {
        await openProject(page, id);
        await expect(page.locator('.cm-content')).toContainText('\\end{document}');
        await caretToLineStart(page, 'First.');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('End');
        expect(await head(page)).toBe(doc.indexOf('PASTED') + 'PASTED'.length);
        await page.keyboard.type('!');
        await expectStored(request, id, doc.replace('PASTED', 'PASTED!'));
      } finally {
        await cleanup(request, id);
      }
    });

    test('text dropped below the text, on the title block or on the preamble row lands where a click would (M4)', async ({ page, request }) => {
      const id = await seed(request, 'Struct Drop', ARTICLE);
      try {
        await openProject(page, id);
        const drop = (x: number, y: number, text: string) => page.evaluate(([x, y, text]) => {
          const dt = new DataTransfer();
          dt.setData('text/plain', text as string);
          const target = (document.elementFromPoint(x as number, y as number) ?? document.querySelector('.cm-content')) as HTMLElement;
          for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: dt, clientX: x as number, clientY: y as number, bubbles: true, cancelable: true }));
        }, [x, y, text]);
        const last = await page.locator('.cm-line', { hasText: 'plain end' }).boundingBox();
        await drop(last!.x + 200, last!.y + last!.height + 30, 'DROPA');
        await expect.poll(async () => (await view(page)).doc).toContain('DROPA');
        let doc = (await view(page)).doc;
        expect(doc.indexOf('DROPA')).toBeLessThan(doc.indexOf('\\end{document}'));
        const title = await page.getByTestId('vis-titleblock').boundingBox();
        await drop(title!.x + 100, title!.y + 10, 'DROPB');
        await expect.poll(async () => (await view(page)).doc).toContain('DROPB');
        doc = (await view(page)).doc;
        expect(doc).not.toMatch(/DROPB\\maketitle|\\maketitleDROPB|\\begin\{document\}DROPB/);
        const row = await page.getByTestId('vis-preamble').boundingBox();
        await drop(row!.x + 100, row!.y + row!.height / 2, 'DROPC');
        await expect.poll(async () => (await view(page)).doc).toContain('DROPC');
        doc = (await view(page)).doc;
        expect(doc).not.toMatch(/\\begin\{document\}DROPC|DROPC\\documentclass/);
        expect(doc.indexOf('DROPC')).toBeGreaterThan(doc.indexOf('\\begin{document}'));
      } finally {
        await cleanup(request, id);
      }
    });

    test('a paste over hidden lines puts them back only when it holds every one, as many times (M5)', async ({ page, request }) => {
      const doc = '\\documentclass{article}\n\\begin{document}\nA.\n\\begin{proof}\nOuter.\n\\begin{proof}\nInner.\n\\end{proof}\nTail.\n\\end{proof}\nplain end\n\\end{document}\n';
      const id = await seed(request, 'Struct Paste Count', doc);
      try {
        await openProject(page, id);
        await caretToLineStart(page, 'plain end');
        const paste = (text: string) => page.evaluate((text) => {
          const dt = new DataTransfer();
          dt.setData('text/plain', text);
          document.querySelector('.cm-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        }, text);
        await setSel(page, doc.indexOf('A.'), doc.indexOf('Inner.'));
        await paste('X\n\\begin{proof}\nY');
        let now = (await view(page)).doc;
        expect(now.match(/\\begin\{proof\}/g)?.length).toBe(3);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, doc);
        await setSel(page, doc.indexOf('A.'), doc.indexOf('Inner.'));
        await paste(doc.slice(doc.indexOf('A.'), doc.indexOf('Inner.')));
        now = (await view(page)).doc;
        expect(now).toBe(doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('with the preamble open, typing and arrow keys in the body leave it open and the text where it is (D1)', async ({ page, request }) => {
      const id = await seed(request, 'Struct Open Typing', ARTICLE);
      try {
        await openProject(page, id);
        const row = page.getByTestId('vis-preamble');
        await row.click();
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        const line = page.locator('.cm-line', { hasText: 'We study' });
        await line.click();
        const y0 = (await line.boundingBox())!.y;
        await page.keyboard.press('ArrowRight');
        await page.keyboard.type('x');
        await page.keyboard.press('ArrowDown');
        await expect(row).toHaveAttribute('aria-expanded', 'true');
        const y1 = (await page.locator('.cm-line', { hasText: 'things' }).boundingBox())!.y;
        expect(Math.abs(y1 - y0)).toBeLessThan(4);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    for (const android of [false, true]) {
      test(`a composition over a selection that starts on a hidden line never writes into it, ends, and Delete after it keeps the structure (H1, ${android ? 'Android EditContext' : 'desktop'})`, async ({ browser, request }) => {
        const M = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{theorem}\nBody.\n\\end{theorem}\nAfter.\n\\end{document}\n';
        const id = await seed(request, `Struct Compose H1 ${android}`, M);
        const ctx = await browser.newContext(android
          ? { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' }
          : {});
        await ctx.addInitScript((css) => {
          window.localStorage.setItem('aldine.onboarded', '1');
          window.localStorage.setItem('aldine.editorMode', 'visual');
          if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
        }, fonts === 'app fonts' ? '' : LINUX_FONTS);
        const page = await ctx.newPage();
        try {
          await openProject(page, id);
          if (android) { const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click(); }
          const body = M.indexOf('Body.');
          await setSel(page, body + 2, body + 2);
          for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowLeft');
          const cdp = await page.context().newCDPSession(page);
          for (const t of ['e', 'é']) await cdp.send('Input.imeSetComposition', { text: t, selectionStart: t.length, selectionEnd: t.length });
          await cdp.send('Input.insertText', { text: 'é' });
          await page.waitForTimeout(400);
          let doc = (await view(page)).doc;
          expect(doc).toContain('\n\\begin{theorem}\n');
          expect(doc).toContain('\n\\end{theorem}\n');
          expect(doc).toContain('\\begin{document}\n');
          expect((doc.match(/é/g) ?? []).length).toBeLessThanOrEqual(1);
          // the composition is over
          expect(await page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { inputState: { composing: number } } } } }).cmTile.root.view.inputState.composing)).toBe(-1);
          // Delete at the end of the theorem's text, twice, never takes \end{theorem}
          const end = doc.indexOf('\n\\end{theorem}');
          await setSel(page, end, end);
          await page.keyboard.press('Delete');
          await page.keyboard.press('Delete');
          doc = (await view(page)).doc;
          expect(doc).toContain('\n\\end{theorem}\n');
          expect(doc).toContain('\n\\end{document}\n');
          await expectStored(request, id, doc);
        } finally {
          await ctx.close();
          await cleanup(request, id);
        }
      });
    }

    test('accepting a completion over a selection keeps the hidden lines it reaches (round 6, HIGH)', async ({ page, request }) => {
      const D = '\\documentclass{article}\n\\newtheorem{theorem}{Theorem}\n\\begin{document}\nLead.\n\\begin{theorem}[Note]\nBody \\al\n\\end{theorem}\nAfter \\be text.\n\\end{document}\n';
      const id = await seed(request, 'Struct R6 complete', D);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'Body' }).first().click();
        await page.keyboard.press('End');
        await page.keyboard.press('Shift+ArrowDown');
        await page.keyboard.press('Control+Space');
        await expect(page.locator('.cm-tooltip-autocomplete li[aria-selected]')).toHaveText(/\\alpha/);
        // a completion takes Enter only once it has been open a moment (CodeMirror's interaction delay)
        await page.waitForTimeout(200);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(200);
        const doc = (await view(page)).doc;
        // the word is completed and the selection goes as Backspace takes it: \end{theorem} stays, the next line's text goes
        expect(doc).toContain('Body \\alpha\n\\end{theorem}\n');
        expect(doc.match(/\\end\{theorem\}/g)?.length).toBe(1);
        expect(doc).toContain('\\begin{theorem}[Note]\n');
        expect(doc).toContain('\\end{document}');
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('after Backspace over a selection to the top, text typed over a new selection shows in the body (round 6, MEDIUM)', async ({ page, request }) => {
      const id = await seed(request, 'Struct R6 top', ARTICLE);
      try {
        await openProject(page, id);
        await caretToLineStart(page, 'Some prose here');
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+ArrowUp' : 'Control+Shift+Home');
        await page.keyboard.press('Backspace');
        const pre = ARTICLE.slice(0, ARTICLE.indexOf('\\begin{document}') + '\\begin{document}\n'.length);
        let doc = (await view(page)).doc;
        expect(doc.startsWith(pre)).toBe(true);
        expect(await head(page)).toBeGreaterThanOrEqual(pre.length);
        await page.keyboard.press('Shift+ArrowRight');
        await page.keyboard.type('x');
        doc = (await view(page)).doc;
        expect(doc.startsWith(pre)).toBe(true);
        expect(doc.indexOf('x')).toBeGreaterThan(pre.length - 1);
        await expect(page.locator('.cm-line', { hasText: /x/ }).first()).toBeVisible();
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Insert equation from the palette over a selection up to the top keeps the preamble (round 5, HIGH 1)', async ({ page, request }) => {
      const id = await seed(request, 'Struct R5 H1', ARTICLE);
      try {
        await openProject(page, id);
        const pre = ARTICLE.slice(0, ARTICLE.indexOf('\\begin{document}') + '\\begin{document}'.length);
        await setSel(page, ARTICLE.indexOf('Some prose') + 4, 0);
        await page.keyboard.press('ControlOrMeta+k');
        await page.getByTestId('palette-input').fill('Insert equation');
        await page.getByTestId('palette-item-snippet-eq').click();
        await page.waitForTimeout(300);
        const doc = (await view(page)).doc;
        expect(doc.startsWith(pre)).toBe(true);
        expect(doc.match(/\\begin\{equation\}/g)?.length).toBe(1);
        expect(doc).toContain('\\end{document}');
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Alt+Up and Alt+Down beside a hidden line never copy it (round 5, HIGH 2)', async ({ page, request }) => {
      const P = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{proof}\nEasy.\n\\end{proof}\nplain end\n\\end{document}\n';
      const id = await seed(request, 'Struct R5 H2', P);
      try {
        await openProject(page, id);
        for (const [text, key] of [['Easy.', 'Alt+ArrowDown'], ['Easy.', 'Alt+ArrowUp'], ['plain end', 'Alt+ArrowDown'], ['Lead.', 'Alt+ArrowUp']] as const) {
          await setSel(page, P.indexOf(text) + 2, P.indexOf(text) + 2);
          await page.keyboard.press(key);
          const doc = (await view(page)).doc;
          expect(doc.match(/\\end\{proof\}/g)?.length, `${key} on ${text}`).toBe(1);
          expect(doc.match(/\\begin\{proof\}/g)?.length, `${key} on ${text}`).toBe(1);
          expect(doc.match(/\\end\{document\}/g)?.length, `${key} on ${text}`).toBe(1);
          expect(doc.match(/\\begin\{document\}/g)?.length, `${key} on ${text}`).toBe(1);
        }
        await expectStored(request, id, (await view(page)).doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Bold, Italic and the list button over a selection holding a hidden line change nothing (round 5, M3)', async ({ page, request }) => {
      const T = '\\documentclass{article}\n\\begin{document}\nLead text.\n\\begin{theorem}\nBody text.\n\\end{theorem}\nAfter.\n\\end{document}\n';
      const id = await seed(request, 'Struct R5 M3', T);
      try {
        await openProject(page, id);
        for (const act of ['fmt-bold', 'fmt-italic', 'fmt-list', `${mod}+b`, `${mod}+i`]) {
          await setSel(page, T.indexOf('Lead') + 2, T.indexOf('Body') + 2);
          if (act.startsWith('fmt-')) await page.getByTestId(act).click(); else await page.keyboard.press(act);
          await page.waitForTimeout(100);
          expect((await view(page)).doc, act).toBe(T);
        }
        await expectStored(request, id, T);
      } finally {
        await cleanup(request, id);
      }
    });

    test('execCommand insertText over an abstract selected from its hidden \\begin replaces what Backspace would (round 5, M6)', async ({ page, request }) => {
      const AB = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{abstract}\nAbs.\n\\end{abstract}\nProse.\n\\end{document}\n';
      const id = await seed(request, 'Struct R5 M6', AB);
      try {
        await openProject(page, id);
        await setSel(page, AB.indexOf('\\begin{abstract}'), AB.indexOf('Prose.') + 3);
        await page.keyboard.press('Backspace');
        const deleted = (await view(page)).doc;
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, AB);
        await setSel(page, AB.indexOf('\\begin{abstract}'), AB.indexOf('Prose.') + 3);
        await page.evaluate(() => document.execCommand('insertText', false, 'x'));
        const typed = (await view(page)).doc;
        expect((typed.match(/\\begin\{abstract\}/g) ?? []).length).toBe((typed.match(/\\end\{abstract\}/g) ?? []).length);
        expect(typed.replace('x', '')).toBe(deleted);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a cancelled composition on Android over the break under the title block keeps every hidden line break (round 5, M5)', async ({ browser, request }) => {
      const TB = '\\documentclass{article}\n\\title{T}\n\\author{A}\n\\begin{document}\n\\maketitle\nHello there.\n\\end{document}\n';
      const id = await seed(request, 'Struct R5 M5', TB);
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      try {
        await openProject(page, id);
        const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click();
        await setSel(page, TB.indexOf('\\maketitle') + '\\maketitle'.length, TB.indexOf('Hello') + 2);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition', { text: 'k', selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
        await page.waitForTimeout(400);
        const doc = (await view(page)).doc;
        expect(doc).toContain('\\author{A}\n\\begin{document}\n\\maketitle\n');
        expect(doc).toContain('\n\\end{document}');
        await expectStored(request, id, doc);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('on Android, after Backspace from a top selection, an input method that takes up the source before the caret leaves the preamble folded and whole (#479)', async ({ browser, request }) => {
      const id = await seed(request, 'Struct 479', ARTICLE);
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      const pre = ARTICLE.slice(0, ARTICLE.indexOf('\\begin{document}') + '\\begin{document}\n'.length);
      try {
        await openProject(page, id);
        const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click();
        await setSel(page, ARTICLE.indexOf('Some prose here'), 0);
        await page.keyboard.press('Backspace');
        expect(await page.evaluate(() => !!(document.querySelector('.cm-content') as unknown as { editContext?: unknown }).editContext)).toBe(true);
        // Gboard with suggestions on: a composition over the word before the caret, in the source the edit context holds, with its caret on the hidden \begin{document} line
        await page.evaluate(() => {
          type Ctx = EventTarget & { text: string; selectionStart: number };
          const ec = (document.querySelector('.cm-content') as unknown as { editContext: Ctx }).editContext;
          const TextUpdate = (window as unknown as { TextUpdateEvent: new (t: string, i: object) => Event }).TextUpdateEvent;
          const base = ec.selectionStart - 1;
          let k = base;
          while (k > 0 && /\S/.test(ec.text[k - 1])) k--;
          ec.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: base, text: ec.text.slice(k, base), selectionStart: base, selectionEnd: base }));
          (window as unknown as { region: number[] }).region = [k, base];
        });
        await page.waitForTimeout(100);
        await expect(page.locator('.cm-vis-preamble--open')).toHaveCount(0);
        expect(await head(page)).toBeGreaterThanOrEqual(pre.length);
        // the person types: the input method replaces the region it took up
        await page.evaluate(() => {
          const ec = (document.querySelector('.cm-content') as unknown as { editContext: EventTarget }).editContext;
          const TextUpdate = (window as unknown as { TextUpdateEvent: new (t: string, i: object) => Event }).TextUpdateEvent;
          const [k, base] = (window as unknown as { region: number[] }).region;
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: base, text: 'é', selectionStart: k + 1, selectionEnd: k + 1 }));
          ec.dispatchEvent(new CompositionEvent('compositionend', { data: 'é' }));
        });
        await page.waitForTimeout(400);
        const doc = (await view(page)).doc;
        expect(doc.startsWith(pre)).toBe(true);
        expect(doc.match(/é/g)?.length).toBe(1);
        await expect(page.locator('.cm-vis-preamble--open')).toHaveCount(0);
        await expectStored(request, id, doc);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('on Android, text an input method composes inside the folded preamble comes out after it, with the caret, and typing follows it (#479)', async ({ browser, request }) => {
      const id = await seed(request, 'Struct 479 inside', ARTICLE);
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      const pre = ARTICLE.slice(0, ARTICLE.indexOf('\\begin{document}') + '\\begin{document}'.length);
      try {
        await openProject(page, id);
        const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click();
        await setSel(page, ARTICLE.indexOf('We study'), ARTICLE.indexOf('We study'));
        // the input method's region is a word of the preamble's source (amsmath), which it replaces
        await page.evaluate(() => {
          type Ctx = EventTarget & { text: string };
          const ec = (document.querySelector('.cm-content') as unknown as { editContext: Ctx }).editContext;
          const TextUpdate = (window as unknown as { TextUpdateEvent: new (t: string, i: object) => Event }).TextUpdateEvent;
          const k = ec.text.indexOf('amsmath');
          ec.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: k + 7, text: 'é', selectionStart: k + 1, selectionEnd: k + 1 }));
          ec.dispatchEvent(new CompositionEvent('compositionend', { data: 'é' }));
        });
        await page.waitForTimeout(400);
        await page.keyboard.type('xy');
        await page.waitForTimeout(200);
        const doc = (await view(page)).doc;
        expect(doc).toBe(ARTICLE.replace(pre, `${pre}\néxy`));
        await expect(page.locator('.cm-vis-preamble--open')).toHaveCount(0);
        await expectStored(request, id, doc);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('on Android, after Backspace at the start of a section\'s first line, an input method that takes up the word before the caret keeps the heading markup (#493)', async ({ browser, request }) => {
      const id = await seed(request, 'Struct 493', ARTICLE);
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      try {
        await openProject(page, id);
        const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click();
        await setSel(page, ARTICLE.indexOf('Some prose here'), ARTICLE.indexOf('Some prose here'));
        await page.keyboard.press('Backspace');
        const before = (await view(page)).doc;
        // Gboard with suggestions on: the word before the caret in the source the edit context holds, markup and all, replaced by what it composes
        const region = await page.evaluate(() => {
          type Ctx = EventTarget & { text: string; selectionStart: number };
          const ec = (document.querySelector('.cm-content') as unknown as { editContext: Ctx }).editContext;
          const TextUpdate = (window as unknown as { TextUpdateEvent: new (t: string, i: object) => Event }).TextUpdateEvent;
          const base = ec.selectionStart - 1;
          let k = base;
          while (k > 0 && /\S/.test(ec.text[k - 1])) k--;
          ec.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: base, text: ec.text.slice(k, base), selectionStart: base, selectionEnd: base }));
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: base, text: 'é', selectionStart: k + 1, selectionEnd: k + 1 }));
          ec.dispatchEvent(new CompositionEvent('compositionend', { data: 'é' }));
          return ec.text.slice(k, base);
        });
        await page.waitForTimeout(400);
        const doc = (await view(page)).doc;
        expect(region).toContain('\\section{');
        expect(doc.match(/é/g)?.length).toBe(1);
        // the heading's markup is whole: only its title was written over
        expect(doc).toContain('\\section{');
        expect(doc).toBe(before.replace(/\\section\{Intro/, '\\section{é'));
        await expectStored(request, id, doc);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('on Android, an input method that takes up a chip as the word before the caret leaves the chip whole, its text after it (#493)', async ({ browser, request }) => {
      const C = '\\documentclass{article}\n\\begin{document}\nSee \\cite{key}\nNext line.\n\\end{document}\n';
      const id = await seed(request, 'Struct 493 chip', C);
      const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      try {
        await openProject(page, id);
        const ed = page.getByTestId('phone-show-editor'); if (await ed.isVisible().catch(() => false)) await ed.click();
        const end = C.indexOf('\\cite{key}') + '\\cite{key}'.length;
        await setSel(page, end, end);
        const region = await page.evaluate(() => {
          type Ctx = EventTarget & { text: string; selectionStart: number };
          const ec = (document.querySelector('.cm-content') as unknown as { editContext: Ctx }).editContext;
          const TextUpdate = (window as unknown as { TextUpdateEvent: new (t: string, i: object) => Event }).TextUpdateEvent;
          const base = ec.selectionStart;
          let k = base;
          while (k > 0 && /\S/.test(ec.text[k - 1])) k--;
          ec.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }));
          ec.dispatchEvent(new TextUpdate('textupdate', { updateRangeStart: k, updateRangeEnd: base, text: 'é', selectionStart: k + 1, selectionEnd: k + 1 }));
          ec.dispatchEvent(new CompositionEvent('compositionend', { data: 'é' }));
          return ec.text.slice(k, base);
        });
        await page.waitForTimeout(400);
        const doc = (await view(page)).doc;
        expect(region).toBe('\\cite{key}');
        expect(doc).toBe(C.replace('\\cite{key}', '\\cite{key}é'));
        await expectStored(request, id, doc);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('undo while an input method composes does nothing, and the composition ends once (#479)', async ({ page, request }) => {
      const D = '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nLead text.\nTail.\n\\end{document}\n';
      const id = await seed(request, 'Struct undo compose', D);
      try {
        await openProject(page, id);
        await setSel(page, D.indexOf('Tail.') + 5, D.indexOf('Tail.') + 5);
        await page.keyboard.type('Q');
        await setSel(page, D.indexOf('Lead'), D.indexOf('Lead'));
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition', { text: 'か', selectionStart: 1, selectionEnd: 1 });
        await page.waitForTimeout(30);
        await page.keyboard.press(`${mod}+z`);
        await page.waitForTimeout(30);
        await cdp.send('Input.insertText', { text: 'か' });
        await page.waitForTimeout(300);
        const doc = (await view(page)).doc;
        expect(doc).toBe(D.replace('Lead', 'かLead').replace('Tail.', 'Tail.Q'));
        expect(await page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { inputState: { composing: number } } } } }).cmTile.root.view.inputState.composing)).toBe(-1);
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a composition that began and was abandoned unwritten leaves undo working', async ({ page, request }) => {
      const D = '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nLead text.\nTail.\n\\end{document}\n';
      const id = await seed(request, 'Struct undo abandoned', D);
      try {
        await openProject(page, id);
        await setSel(page, D.indexOf('Lead'), D.indexOf('Lead'));
        await page.evaluate(() => document.querySelector('.cm-content')!.dispatchEvent(new CompositionEvent('compositionstart', { data: '' })));
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await setSel(page, D.indexOf('Tail.') + 5, D.indexOf('Tail.') + 5);
        await page.keyboard.type('Q');
        expect((await view(page)).doc).toContain('Tail.Q');
        await page.keyboard.press(`${mod}+z`);
        await expect.poll(async () => (await view(page)).doc).toBe(D);
      } finally {
        await cleanup(request, id);
      }
    });

    test('after a composition with no keydown over a theorem\'s first line, the flag ends and typing still arrives (round 5, M4)', async ({ page, request }) => {
      const T = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{theorem}[Note]\nBody.\n\\end{theorem}\nAfter.\n\\end{document}\n';
      const id = await seed(request, 'Struct R5 M4', T);
      try {
        await openProject(page, id);
        await setSel(page, T.indexOf('Body.'), T.indexOf('Body.'));
        await page.keyboard.press('Shift+ArrowLeft');
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.insertText', { text: 'é' });
        await page.waitForTimeout(400);
        const composing = () => page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { inputState: { composing: number } } } } }).cmTile.root.view.inputState.composing);
        expect(await composing()).toBe(-1);
        await page.keyboard.type('w');
        await page.waitForTimeout(200);
        const doc = (await view(page)).doc;
        expect(doc).toContain('w');
        expect(doc.match(/é/g)?.length).toBe(1);
        expect(doc).toContain('\n\\begin{theorem}[Note]\n');
        expect(doc).toContain('\n\\end{theorem}\n');
        expect(doc).not.toContain('Theorem 1');
        expect(await composing()).toBe(-1);
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('an input method over a selection from the top of the file to the title block writes once, into text, and ends (keydown 229)', async ({ page, request }) => {
      const id = await seed(request, 'Struct compose top', ARTICLE);
      try {
        await openProject(page, id);
        const to = ARTICLE.indexOf('\\maketitle') + '\\maketitle'.length;
        await setSel(page, to, 0);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Process', code: 'KeyE', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
        await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.insertText', { text: 'é' });
        await page.waitForTimeout(300);
        const doc = (await view(page)).doc;
        expect(doc.startsWith(ARTICLE.slice(0, ARTICLE.indexOf('\\begin{document}')))).toBe(true);
        expect((doc.match(/é/g) ?? []).length).toBe(1);
        expect(doc).toContain('\\begin{abstract}');
        expect(await page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { inputState: { composing: number } } } } }).cmTile.root.view.inputState.composing)).toBe(-1);
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('an input method with no keydown first, over a selection from the top of the file to the title block, writes once, into text, and ends (#478)', async ({ page, request }) => {
      const TL = '\\documentclass{article}\n\\title{T}\n\\author{A}\n\\begin{document}\n\\maketitle\nLead.\n\\section{Intro}\nBody.\n\\end{document}\n';
      const id = await seed(request, 'Struct compose top no 229', TL);
      try {
        await openProject(page, id);
        const to = TL.indexOf('\\maketitle') + '\\maketitle'.length;
        await setSel(page, 0, to);
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
        // a person commits a moment later, not in the same task
        await page.waitForTimeout(50);
        await cdp.send('Input.insertText', { text: 'é' });
        await page.waitForTimeout(400);
        const doc = (await view(page)).doc;
        expect(doc.startsWith(TL.slice(0, TL.indexOf('\\maketitle')))).toBe(true);
        expect((doc.match(/é/g) ?? []).length).toBe(1);
        expect(doc).toContain('éLead.');
        expect(doc).toContain('\\section{Intro}\nBody.\n\\end{document}\n');
        expect(await page.evaluate(() => (document.querySelector('.cm-content') as unknown as { cmTile: { root: { view: { inputState: { composing: number } } } } }).cmTile.root.view.inputState.composing)).toBe(-1);
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a composition begun right after another ended is not ended by the first one\'s settling, and writes once (#478)', async ({ page, request }) => {
      const id = await seed(request, 'Struct compose twice', ARTICLE);
      try {
        await openProject(page, id);
        const cdp = await page.context().newCDPSession(page);
        await setSel(page, ARTICLE.indexOf('Every sequence'), ARTICLE.indexOf('Every sequence'));
        await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 });
        await cdp.send('Input.insertText', { text: 'に' });
        // the next composition starts inside the first one's settle delay, and commits after it
        const at = ARTICLE.indexOf('We study');
        await setSel(page, at, at);
        await cdp.send('Input.imeSetComposition', { text: 'é', selectionStart: 1, selectionEnd: 1 });
        await page.waitForTimeout(150);
        await cdp.send('Input.insertText', { text: 'é' });
        await page.waitForTimeout(300);
        const doc = (await view(page)).doc;
        expect(doc).toBe(ARTICLE.replace('Every sequence', 'にEvery sequence').replace('We study', 'éWe study'));
        await expectStored(request, id, doc);
      } finally {
        await cleanup(request, id);
      }
    });

    for (const [name, doc] of [
      ['no \\end{document}', '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nIntro.\nHello world.\n'],
      ['two \\end{document}', '\\documentclass{article}\n\\usepackage{x}\n\\begin{document}\nIntro.\nHello world.\n\\end{document}\nPASTED\n\\end{document}\n'],
    ] as const) {
      test(`with ${name}, a selection from the body up to the top keeps the folded preamble (H3)`, async ({ page, request }) => {
        const id = await seed(request, `Struct H3 ${name}`, doc);
        try {
          await openProject(page, id);
          for (const op of ['Backspace', 'x']) {
            await setSel(page, doc.indexOf('world'), doc.indexOf('world'));
            await page.keyboard.press('Shift+ArrowUp');
            await page.keyboard.press('Shift+ArrowUp');
            await page.keyboard.press('Shift+ArrowUp');
            if (op === 'Backspace') await page.keyboard.press('Backspace'); else await page.keyboard.type('x');
            const now = (await view(page)).doc;
            expect(now, op).toContain('\\documentclass{article}\n\\usepackage{x}\n\\begin{document}');
            await page.keyboard.press(`${mod}+z`);
            await expectStored(request, id, doc);
          }
        } finally {
          await cleanup(request, id);
        }
      });
    }

    test('a DOM text replacement elsewhere (a spellchecker) stays where it is while a selection exists (M4)', async ({ page, request }) => {
      const id = await seed(request, 'Struct M4', ARTICLE);
      try {
        await openProject(page, id);
        await setSel(page, ARTICLE.indexOf('Some prose'), ARTICLE.indexOf('wraps') + 5);
        await page.evaluate(() => {
          const w = document.createTreeWalker(document.querySelector('.cm-content')!, NodeFilter.SHOW_TEXT);
          for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
            const i = n.data.indexOf('Easy');
            if (i >= 0) { n.replaceData(i, 4, 'Easily'); return; }
          }
        });
        await expectStored(request, id, ARTICLE.replace('Easy.', 'Easily.'));
      } finally {
        await cleanup(request, id);
      }
    });

    test('execCommand insertText over a selection reaching into the abstract replaces what Backspace would (M5)', async ({ page, request }) => {
      const AB = '\\documentclass{article}\n\\begin{document}\nLead.\n\\begin{abstract}\nAbs.\n\\end{abstract}\nProse.\n\\end{document}\n';
      const id = await seed(request, 'Struct M5', AB);
      try {
        await openProject(page, id);
        await setSel(page, AB.indexOf('Prose.') + 3, AB.indexOf('Abs.') + 2);
        await page.keyboard.press('Backspace');
        const deleted = (await view(page)).doc;
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, AB);
        await setSel(page, AB.indexOf('Prose.') + 3, AB.indexOf('Abs.') + 2);
        await page.evaluate(() => document.execCommand('insertText', false, 'x'));
        const typed = (await view(page)).doc;
        expect(typed).toContain('\\end{abstract}');
        expect(typed).toContain('\\begin{abstract}');
        expect(typed.replace('x', '')).toBe(deleted);
      } finally {
        await cleanup(request, id);
      }
    });

    test('End on a theorem line before its joined \\label stops on the text (L10)', async ({ page, request }) => {
      const THM = '\\documentclass{article}\n\\begin{document}\nBefore.\n\\begin{theorem}\nBody.\n\\label{inner}\n\\end{theorem}\nAfter.\n\\end{document}\n';
      const id = await seed(request, 'Struct L10', THM);
      try {
        await openProject(page, id);
        const end = THM.indexOf('Body.') + 5;
        await expect(page.getByTestId('vis-label').filter({ hasText: 'inner' })).toBeVisible();
        await setSel(page, end - 5, end - 5);
        await page.keyboard.press('End');
        expect(await head(page)).toBe(end);
        await page.keyboard.press('End');
        expect(await head(page)).toBe(end);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a tap on the title block with a touch screen opens its source', async ({ browser, request }) => {
      const id = await seed(request, 'Struct Tap', ARTICLE);
      const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 1024, height: 768 } });
      await ctx.addInitScript((css) => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
      const page = await ctx.newPage();
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).tap();
        await page.getByTestId('vis-titleblock').getByText('A Fast Method').tap();
        await expect(page.locator('.cm-content')).toContainText('\\title{A \\emph{Fast} Method}');
        await expect(page.getByTestId('vis-preamble')).toHaveAttribute('aria-expanded', 'true');
        await page.waitForTimeout(600);
        expect(await stored(request, id)).toBe(ARTICLE);
      } finally {
        await ctx.close();
        await cleanup(request, id);
      }
    });

    test('Backspace and Delete at a hidden range\'s edges move past it or select it first; undo restores every byte', async ({ page, request }) => {
      const id = await seed(request, 'Struct Delete', ARTICLE);
      try {
        await openProject(page, id);
        // Backspace after a run-in label: the hidden \begin line is not eaten
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('Backspace');
        expect(await head(page)).toBeLessThan(ARTICLE.indexOf('\\begin{theorem}'));
        // Delete at the end of a theorem: \end{theorem} and \begin{lemma} are passed, not deleted
        await caretToLineStart(page, 'Every sequence');
        await page.keyboard.press('End');
        await page.keyboard.press('Delete');
        expect(await head(page)).toBe(ARTICLE.indexOf('A lemma.'));
        await page.waitForTimeout(800);
        expect(await stored(request, id)).toBe(ARTICLE);
        // Delete before a margin tag selects the \label, the next press deletes it whole
        await caretToLineStart(page, 'that wraps');
        await page.keyboard.press('End');
        await page.keyboard.press('Delete');
        const sel = await view(page);
        expect(ARTICLE.slice(Math.min(sel.anchor, sel.head), Math.max(sel.anchor, sel.head))).toBe('\n\\label{sec:prose}');
        await page.keyboard.press('Delete');
        await expectStored(request, id, ARTICLE.replace('\n\\label{sec:prose}', ''));
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
        // Delete at the doc's last line of text does not eat \end{document}
        await caretToLineStart(page, 'plain end');
        await page.keyboard.press('End');
        await page.keyboard.press('Delete');
        await page.waitForTimeout(800);
        expect(await stored(request, id)).toBe(ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a selection across hidden ranges copies their source bytes, pastes them as they are, and undoes', async ({ page, request }) => {
      const id = await seed(request, 'Struct Copy', ARTICLE);
      try {
        await openProject(page, id);
        await caretToLineStart(page, 'A lemma.');
        await page.keyboard.press('End');
        for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowUp');
        await page.keyboard.press('Shift+Home');
        const sel = await view(page);
        const copied = ARTICLE.slice(Math.min(sel.anchor, sel.head), Math.max(sel.anchor, sel.head));
        expect(copied).toContain('\\end{theorem}\n\\begin{lemma}\n');
        // the hidden lines stay hidden inside the selection
        await expect(page.locator('.cm-content')).not.toContainText('\\begin{lemma}');
        await page.keyboard.press(`${mod}+c`);
        await caretToLineStart(page, 'plain end');
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.press(`${mod}+v`);
        const pasted = (await view(page)).doc;
        expect(pasted).toContain(`plain end\n${copied}\n\\end{document}`);
        await expectStored(request, id, pasted);
        await page.keyboard.press(`${mod}+z`);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, ARTICLE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a composition (IME) right after a run-in label and after the preamble goes into the text', async ({ page, request }) => {
      const id = await seed(request, 'Struct IME', ARTICLE);
      try {
        await openProject(page, id);
        await caretToLineStart(page, 'Every sequence');
        await compose(page, 'にほん');
        await expectStored(request, id, ARTICLE.replace('Every sequence', 'にほんEvery sequence'));
        await expect(page.locator('.cm-content')).not.toContainText('\\begin{theorem}');
        await caretToLineStart(page, 'We study');
        await compose(page, 'é');
        await expectStored(request, id, ARTICLE.replace('Every sequence', 'にほんEvery sequence').replace('We study', 'éWe study'));
        await expect(page.getByTestId('vis-preamble')).toBeVisible();
      } finally {
        await cleanup(request, id);
      }
    });

    test('a collaborator editing inside hidden ranges updates what is drawn, and both stay byte-consistent', async ({ browser, request }) => {
      const id = await seed(request, 'Struct Collab', ARTICLE);
      const peer = async (b: Browser, visual: boolean) => {
        const ctx = await b.newContext();
        await ctx.addInitScript((v) => {
          window.localStorage.setItem('aldine.onboarded', '1');
          window.localStorage.setItem('aldine.editorMode', v ? 'visual' : 'source');
          window.localStorage.setItem('aldine.name', v ? 'Ada' : 'Grace');
        }, visual);
        return { ctx, page: await ctx.newPage() };
      };
      const A = await peer(browser, true);
      const B = await peer(browser, false);
      try {
        await openProject(A.page, id);
        await openProject(B.page, id);
        await A.page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(A.page.getByTestId('vis-titleblock')).toContainText('A Fast Method');
        // B (source) edits the title, adds a package and renames a theorem's note
        const typeAfter = async (text: string, add: string) => {
          await B.page.locator('.cm-line', { hasText: text }).first().click();
          await B.page.keyboard.press('End');
          await B.page.keyboard.type(add);
        };
        await B.page.locator('.cm-line', { hasText: '\\title{' }).click();
        await B.page.keyboard.press('End');
        await B.page.keyboard.press('ArrowLeft');
        await B.page.keyboard.type(', Again');
        await expect(A.page.getByTestId('vis-titleblock')).toContainText('A Fast Method, Again', { timeout: 10_000 });
        await typeAfter('\\usepackage{hyperref}', '\n\\usepackage{xcolor}');
        await expect(A.page.getByTestId('vis-preamble')).toContainText('4 packages', { timeout: 10_000 });
        await B.page.locator('.cm-line', { hasText: '\\begin{theorem}' }).click();
        await B.page.keyboard.press('Home');
        for (let i = 0; i < '\\begin{theorem}[Convergence'.length; i++) await B.page.keyboard.press('ArrowRight');
        await B.page.keyboard.type(' speed');
        await expect(A.page.getByTestId('vis-envlabel').filter({ hasText: 'Theorem' })).toContainText('(Convergence speed)', { timeout: 10_000 });
        // A's hidden ranges stayed hidden all along
        expect(await drawn(A.page)).not.toContain('\\documentclass');
        expect(await drawn(A.page)).not.toContain('\\begin{theorem}');
        // A types into the theorem body
        await caretToLineStart(A.page, 'Every sequence');
        await A.page.keyboard.type('Now ');
        await expect.poll(async () => (await view(B.page)).doc, { timeout: 10_000 }).toContain('Now Every sequence');
        const expected = ARTICLE
          .replace('Method}', 'Method, Again}')
          .replace('\\usepackage{hyperref}', '\\usepackage{hyperref}\n\\usepackage{xcolor}')
          .replace('[Convergence]', '[Convergence speed]')
          .replace('Every sequence', 'Now Every sequence');
        await expectStored(request, id, expected);
        expect((await view(A.page)).doc).toBe(expected);
        expect((await view(B.page)).doc).toBe(expected);
      } finally {
        await A.ctx.close();
        await B.ctx.close();
        await cleanup(request, id);
      }
    });

    test('a Beamer deck reads as cards titled by their frames, edits its titles in place and writes nothing on a tour', async ({ page, request }) => {
      const id = await seed(request, 'Struct Beamer', BEAMER);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(page.locator('.cm-line.cm-vis-frame--head')).toHaveText('First slide');
        await expect(page.locator('.cm-line.cm-vis-frame--title')).toHaveText('Second');
        expect(await drawn(page)).not.toContain('\\begin{frame}');
        await expect(page.locator('.cm-vis-frameedge')).toHaveCount(3);
        await caretToLineStart(page, 'Hello there');
        for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowUp');
        for (let i = 0; i < 16; i++) await page.keyboard.press('ArrowDown');
        for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.waitForTimeout(1500);
        expect(await stored(request, id)).toBe(BEAMER);
        // the frame title is text: End on it and type
        await caretToLineStart(page, 'Hello there');
        await page.keyboard.press('ArrowLeft');
        expect(await head(page)).toBe(BEAMER.indexOf('slide}') + 'slide'.length);
        await page.keyboard.type('!');
        await expectStored(request, id, BEAMER.replace('First slide', 'First slide!'));
      } finally {
        await cleanup(request, id);
      }
    });
  });

  test.describe(`paragraph joining (experimental), ${fonts}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.addInitScript((css) => {
        window.localStorage.setItem('aldine.editorMode', 'visual');
        window.localStorage.setItem('aldine.experimental.visualJoin', '1');
        if (css) document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, fonts === 'app fonts' ? '' : LINUX_FONTS);
    });

    const second = PROSE.indexOf('second line');
    const join = second - 1;

    test('hard-wrapped lines read as one paragraph; arrows cross a join as one space; a tour writes nothing', async ({ page, request }) => {
      const id = await seed(request, 'Join Arrows', PROSE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await expect(page.locator('.cm-line', { hasText: 'First line of prose second line of prose third line.' })).toHaveCount(1);
        await expect(page.getByTestId('vis-join')).toHaveCount(3);
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        expect(await head(page)).toBe(PROSE.indexOf('First'));
        for (let i = 0; i < 'First line of prose'.length; i++) await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(join);
        await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(second);
        await page.keyboard.press('ArrowLeft');
        expect(await head(page)).toBe(join);
        // End and Home cover the drawn line, the whole paragraph at this width
        await page.keyboard.press('End');
        expect(await head(page)).toBe(PROSE.indexOf('third line.') + 'third line.'.length);
        await page.keyboard.press('Home');
        expect(await head(page)).toBe(PROSE.indexOf('First'));
        // a return mark shows only at the breaks beside the caret's source line
        await expect(page.locator('.cm-vis-join--near')).toHaveCount(1);
        await page.keyboard.press('ArrowRight');
        for (let i = 0; i < 'First line of prose'.length; i++) await page.keyboard.press('ArrowRight');
        await expect(page.locator('.cm-vis-join--near')).toHaveCount(2);
        await page.keyboard.press('Home');
        for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
        for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowUp');
        for (let i = 0; i < 80; i++) await page.keyboard.press('ArrowRight');
        await page.locator('.cm-line', { hasText: 'plain end' }).click();
        await page.waitForTimeout(1500);
        expect(await stored(request, id)).toBe(PROSE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('Enter at a join starts a paragraph there, Enter inside one starts a new one, Backspace takes the join; undo restores', async ({ page, request }) => {
      const id = await seed(request, 'Join Enter', PROSE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        for (let i = 0; i < 'First line of prose'.length; i++) await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
        await expectStored(request, id, PROSE.replace('prose\nsecond', 'prose\n\nsecond'));
        expect(await head(page)).toBe(second + 1);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, PROSE);
        // mid-line: a blank line, so the new paragraph does not join back
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        for (let i = 0; i < 'First'.length; i++) await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Enter');
        await expectStored(request, id, PROSE.replace('First line', 'First\n\n line'));
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, PROSE);
        // Backspace right after a join deletes the line break it stands for
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        for (let i = 0; i <= 'First line of prose'.length; i++) await page.keyboard.press('ArrowRight');
        expect(await head(page)).toBe(second);
        await page.keyboard.press('Backspace');
        await expectStored(request, id, PROSE.replace('prose\nsecond', 'prosesecond'));
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, PROSE);
        // a space typed at the join stays in the source, the break kept, and still draws as one space
        await page.keyboard.type(' ');
        await expectStored(request, id, PROSE.replace('prose\nsecond', 'prose\n second'));
        await expect(page.getByTestId('vis-join')).toHaveCount(3);
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, PROSE);
      } finally {
        await cleanup(request, id);
      }
    });

    test('a selection across joins copies the source line breaks, and an IME composition at a join goes into the text', async ({ page, request }) => {
      const id = await seed(request, 'Join Copy', PROSE);
      try {
        await openProject(page, id);
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        await page.keyboard.press('Shift+End');
        const sel = await view(page);
        const copied = PROSE.slice(Math.min(sel.anchor, sel.head), Math.max(sel.anchor, sel.head));
        expect(copied).toBe('First line of prose\nsecond line of prose\nthird line.');
        await page.keyboard.press(`${mod}+c`);
        await caretToLineStart(page, 'plain end');
        await page.keyboard.press('End');
        await page.keyboard.press(`${mod}+v`);
        await expectStored(request, id, PROSE.replace('plain end', `plain end${copied}`));
        await page.keyboard.press(`${mod}+z`);
        await expectStored(request, id, PROSE);
        await page.locator('.cm-line', { hasText: 'First line' }).click();
        await page.keyboard.press('Home');
        for (let i = 0; i <= 'First line of prose'.length; i++) await page.keyboard.press('ArrowRight');
        await compose(page, 'かな');
        await expectStored(request, id, PROSE.replace('\nsecond', '\nかなsecond'));
      } finally {
        await cleanup(request, id);
      }
    });

    test('a collaborator typing inside a joined paragraph keeps it joined and both byte-consistent', async ({ browser, request }) => {
      const id = await seed(request, 'Join Collab', PROSE);
      const ctxA = await browser.newContext();
      const ctxB = await browser.newContext();
      await ctxA.addInitScript(() => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'visual');
        window.localStorage.setItem('aldine.experimental.visualJoin', '1');
      });
      await ctxB.addInitScript(() => {
        window.localStorage.setItem('aldine.onboarded', '1');
        window.localStorage.setItem('aldine.editorMode', 'source');
      });
      const A = await ctxA.newPage();
      const B = await ctxB.newPage();
      try {
        await openProject(A, id);
        await openProject(B, id);
        await A.locator('.cm-line', { hasText: 'plain end' }).click();
        await B.locator('.cm-line', { hasText: 'second line of prose' }).click();
        await B.keyboard.press('End');
        await B.keyboard.type(' and more');
        await B.keyboard.press('Enter');
        await B.keyboard.type('a new wrapped line');
        await expect.poll(async () => (await view(A)).doc, { timeout: 10_000 }).toContain('a new wrapped line');
        const expected = (await view(B)).doc;
        expect(expected).toMatch(/second line of prose and more\n\s*a new wrapped line\nthird line\./);
        // the new source line joins its paragraph on the visual peer
        await expect(A.locator('.cm-line', { hasText: 'and more' })).toContainText('a new wrapped line');
        await expect(A.locator('.cm-line', { hasText: 'and more' })).toContainText('third line.');
        await expectStored(request, id, expected);
        expect((await view(A)).doc).toBe(expected);
      } finally {
        await ctxA.close();
        await ctxB.close();
        await cleanup(request, id);
      }
    });
  });
}

test.describe('paragraph joining is off by default and announced in the palette', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('aldine.editorMode', 'visual'));
  });

  test('the palette turns it on, and back off', async ({ page, request }) => {
    const id = await seed(request, 'Join Flag', PROSE);
    try {
      await openProject(page, id);
      await page.locator('.cm-line', { hasText: 'plain end' }).click();
      await expect(page.getByTestId('vis-join')).toHaveCount(0);
      const run = async (title: string) => {
        await page.keyboard.press('ControlOrMeta+k');
        await page.getByTestId('palette-input').fill(title);
        const reload = page.waitForEvent('load');
        await page.getByTestId(`palette-item-${title.startsWith('Enable') ? 'experimental-visual-join' : 'experimental-visual-join-off'}`).click();
        await reload;
      };
      await run('Enable experimental paragraph joining');
      await page.locator('.cm-line', { hasText: 'plain end' }).click();
      await expect(page.getByTestId('vis-join')).toHaveCount(3);
      await run('Disable experimental paragraph joining');
      await page.locator('.cm-line', { hasText: 'plain end' }).click();
      await expect(page.getByTestId('vis-join')).toHaveCount(0);
      expect(await stored(request, id)).toBe(PROSE);
    } finally {
      await cleanup(request, id);
    }
  });
});
