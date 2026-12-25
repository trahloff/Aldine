import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, expectTypesetOk, cleanup, openSidebarTab, phoneMore } from './helpers';

/**
 * A revision round (docs/REVISION.md): the reviewers' text is pasted, its
 * split into points corrected, and one LaTeX file written. That file is the
 * only list of what is open: the Revision panel reads it. A tag on the
 * submitted version is where the PDF with changes starts.
 */

const PROJECTS = path.resolve(__dirname, '../../../.data-e2e/projects');

const PAPER = String.raw`\documentclass{article}
\usepackage{lineno}
\linenumbers
\begin{document}
\section{Method}\label{sec:method}
We read the tide gauge every ten minutes\linelabel{line:interval}.
\end{document}
`;

const REVIEWS = String.raw`Dear authors, please answer all comments.

Reviewer #1: A useful paper on tide gauges.

1. The sampling interval is not stated. Also, 100% of the & signs in Table_2 are wrong {see x^2.
2. In Fig. 3 the axis labels
are missing.

3. The caption is too long.

Reviewer #2:

The cost of the sensors is not discussed.

Why was the second winter left out? Please also name the software.`;

async function put(request: APIRequestContext, id: string, file: string, content: string) {
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: file, content } })).ok()).toBeTruthy();
}
const read = async (request: APIRequestContext, id: string, file: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=${encodeURIComponent(file)}`)).text();
const paths = async (request: APIRequestContext, id: string) =>
  ((await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: Array<{ path: string }> }).files.map((f) => f.path);

async function pasteReviews(page: Page, text = REVIEWS) {
  await page.getByTestId('revision-paste').fill(text);
  await page.getByTestId('revision-next').click();
  await expect(page.getByTestId('revision-list')).toBeVisible();
}
const block = (page: Page, text: string) => page.getByTestId('revision-block').filter({ hasText: text });

test('reviewers’ text becomes a checked response letter, and the panel follows the answers in it', async ({ page, request }) => {
  test.setTimeout(180_000);
  const id = await createProject(request, 'Tides & 50% more');
  try {
    await put(request, id, 'main.tex', PAPER);
    await openProject(page, id);
    // nothing of this shows in a project without a round
    await expect(page.getByTestId('tab-revision')).toHaveCount(0);

    await page.getByTestId('typeset-options').click();
    await page.getByTestId('typeset-revision').click();
    await pasteReviews(page);
    await expect(page.getByTestId('revision-counts')).toContainText('5 points from 2 people');
    await expect(page.getByTestId('revision-counts')).toContainText('2 passages are marked as needing no answer');
    expect(await page.getByTestId('revision-id').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value))).toEqual(['R1.1', 'R1.2', 'R1.3', 'R2.1', 'R2.2']);

    // split one in two by mouse, merge two from the keyboard, take that back
    await block(page, 'second winter').getByTestId('revision-split').click();
    await page.getByTestId('revision-cut').click();
    await expect(page.getByTestId('revision-counts')).toContainText('6 points');
    await expect(block(page, 'name the software').getByTestId('revision-id')).toHaveValue('R2.3');
    await block(page, 'caption is too long').focus();
    await page.keyboard.press('m');
    await expect(page.getByTestId('revision-counts')).toContainText('5 points');
    await page.getByTestId('revision-undo').click();
    await expect(page.getByTestId('revision-counts')).toContainText('6 points');
    // a remark that needs no answer
    await block(page, 'caption is too long').focus();
    await page.keyboard.press('t');
    await expect(page.getByTestId('revision-counts')).toContainText('5 points');
    // two points with one number cannot be told apart
    await block(page, 'axis labels').getByTestId('revision-id').fill('R1.1');
    await expect(page.getByTestId('revision-write')).toBeDisabled();
    await block(page, 'axis labels').getByTestId('revision-id').fill('R1.2');
    await page.getByTestId('revision-name').last().fill('Reviewer 2 (statistics)');
    // neither Escape nor a reload throws the work away
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('revision-dialog')).toBeVisible();
    await page.reload();
    await expect(page.locator('.cm-content')).toBeVisible();
    await page.getByTestId('typeset-options').click();
    await page.getByTestId('typeset-revision').click();
    await expect(page.getByTestId('revision-restored')).toBeVisible();
    await expect(page.getByTestId('revision-counts')).toContainText('5 points from 2 people');
    await expect(page.getByTestId('revision-name').last()).toHaveValue('Reviewer 2 (statistics)');
    await expect(page.getByTestId('revision-block').first()).toBeFocused();
    expect(await paths(request, id)).not.toContain('response-1.tex');

    await page.getByTestId('revision-write').click();
    await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
    await expect(page.locator('.cm-content')).toBeFocused();
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('aldine.revisionDraft')))).toEqual([]);
    const panel = page.getByTestId('revision-panel');
    await expect(panel.getByTestId('revision-summary')).toHaveText('5 of 5 open');
    await expect(panel).toContainText('Reviewer 2 (statistics)');
    expect(await paths(request, id)).toEqual(expect.arrayContaining(['aldine-response.sty', 'response-1.tex']));
    const letter = await read(request, id, 'response-1.tex');
    expect(letter).toContain(String.raw`100\% of the \& signs in Table\_2 are wrong \{see x\textasciicircum{}2.`);
    expect(letter).toContain('\\externaldocument[paper-]{main}');
    expect(letter).toContain('Dear authors, please answer all comments.');

    // the panel leads to the answer; typing there is what closes the point
    await panel.getByTestId('revision-point-R1.1').getByRole('button').first().click();
    await expect(page.locator('.cm-line:has(+ .cm-activeLine)')).toHaveText('\\begin{answer}{R1.1}');
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.type('We now say so\nat\nthis\nplace: \\changedat{line:interval}.');
    // a row leads to where its answer is now, not to where the panel last read it
    await panel.getByTestId('revision-point-R1.2').getByRole('button').first().click();
    await expect(page.locator('.cm-line:has(+ .cm-activeLine)')).toHaveText('\\begin{answer}{R1.2}');
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.type('X');
    await expect.poll(() => read(request, id, 'response-1.tex')).toContain('\\begin{answer}{R1.2}\nX\n\\end{answer}');
    await page.keyboard.press('Backspace');
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveAttribute('data-state', 'answered', { timeout: 15_000 });
    await expect(panel.getByTestId('revision-summary')).toHaveText('4 of 5 open');
    await expect(panel.getByTestId('revision-place-problem')).toHaveCount(0);
    await panel.getByTestId('revision-filter-open').click();
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveCount(0);
    await expect(panel.getByTestId('revision-point-R1.2')).toBeVisible();
    await panel.getByTestId('revision-filter-all').click();
    const answered = await read(request, id, 'response-1.tex');
    expect(answered).toContain('place: \\changedat{line:interval}');

    // a letter damaged by hand still reads, and says where
    await put(request, id, 'response-1.tex', answered.replace('\\changedat{line:interval}', '\\changedat{line:gone}').replace('.\n\\end{answer}', '.\n'));
    await expect(panel.getByTestId('revision-problems')).toContainText('\\end{answer} is missing', { timeout: 20_000 });
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveAttribute('data-state', 'open');
    await expect(panel.getByTestId('revision-place-problem')).toContainText('no label line:gone');
    await put(request, id, 'response-1.tex', answered);
    await expect(panel.getByTestId('revision-problems')).toHaveCount(0, { timeout: 20_000 });

    // so does a merge that was left unfinished, which is no answer
    await put(request, id, 'response-1.tex', answered.replace('\\begin{answer}{R1.2}\n', '\\begin{answer}{R1.2}\n<<<<<<< HEAD\n\n=======\nOther words.\n>>>>>>> theirs\n'));
    await expect(panel.getByTestId('revision-problems')).toContainText('were not merged', { timeout: 20_000 });
    await expect(panel.getByTestId('revision-point-R1.2')).toHaveAttribute('data-state', 'open');
    await expect(panel.getByTestId('revision-summary')).toHaveText('4 of 5 open');
    await put(request, id, 'response-1.tex', answered);
    await expect(panel.getByTestId('revision-problems')).toHaveCount(0, { timeout: 20_000 });

    // months later: the next round is a file of its own
    await panel.page().getByTestId('revision-more').click();
    await page.getByTestId('revision-another').click();
    await pasteReviews(page, 'Reviewer 1:\n\n1. Thank you. One typo is left.');
    await page.getByTestId('revision-write').click();
    await expect(panel.getByTestId('revision-round')).toHaveValue('response-2.tex');
    await expect(panel.getByTestId('revision-summary')).toHaveText('1 of 1 open');
    await panel.getByTestId('revision-round').selectOption('response-1.tex');
    await expect(panel.getByTestId('revision-summary')).toHaveText('4 of 5 open');
  } finally { await cleanup(request, id); }
});

test('requests in an editor’s letter are points, and a point with several is split in one step', async ({ page, request }) => {
  const id = await createProject(request, 'Not the title');
  try {
    await put(request, id, 'main.tex', PAPER.replace('\\linelabel{line:interval}', '').replace('\\begin{document}', '\\title{Tides at \\emph{night}}\n\\author{Ann Orn \\and Bo Li}\n\\begin{document}'));
    await openProject(page, id);
    await page.getByTestId('typeset-options').click();
    await page.getByTestId('typeset-revision').click();
    await pasteReviews(page, `Dear Ann Orn,

Two reviewers have read the paper. I have two requests of my own. The abstract is
longer than the 200 words we allow, so please shorten it. Our journal now requires
a data statement; yours is missing.

Please send the revised manuscript with a point-by-point response within 60 days.

Kind regards,
Jo Example

Reviewer 1:

It is not explained how the gauges were chosen. Nor do we learn who read them. You
should also say why the winter was left out of the second table and of the figures.`);
    const ids = () => page.getByTestId('revision-id').evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    expect(await ids()).toEqual(['E.1', 'E.2', 'R1.1']);
    await expect(page.getByTestId('revision-asking')).toContainText('1 passage probably asks for something');
    await page.getByTestId('revision-next-text').click();
    await expect(block(page, 'point-by-point')).toBeFocused();
    await page.getByTestId('revision-stays-text').click();
    await expect(page.getByTestId('revision-asking')).toHaveCount(0);
    await expect(block(page, 'not explained').getByTestId('revision-several')).toContainText('Probably 3 requests in one.');
    await page.getByTestId('revision-split-all').click();
    expect(await ids()).toEqual(['E.1', 'E.2', 'R1.1', 'R1.2', 'R1.3']);
    await page.getByTestId('revision-write').click();
    await expect(page.getByTestId('revision-summary')).toHaveText('5 of 5 open');
    const letter = await read(request, id, 'response-1.tex');
    expect(letter).toContain('\\begin{point}{R1.3}\nYou should also say why the winter');
    expect(letter).toContain('\\large Tides at \\emph{night}}\n\\author{Ann Orn, Bo Li}');

    // from the place in the paper to the \\changedat for the answer
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await openSidebarTab(page, 'files');
    await page.getByTestId('file-tree').getByText('main.tex', { exact: true }).click();
    await page.locator('.cm-line', { hasText: 'We read the tide gauge' }).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 13; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('palette-input').fill('refer to this place');
    await page.keyboard.press('Enter');
    await expect(page.locator('.toast', { hasText: 'Copied \\changedat{line:read-tide}' })).toBeVisible();
    await expect(page.locator('.cm-content')).toContainText('We read the tide\\linelabel{line:read-tide} gauge');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('\\changedat{line:read-tide}');
    await page.getByTestId('refer-show').click();
    await page.getByTestId('revision-point-R1.1').getByRole('button').first().click();
    await expect(page.locator('.cm-line:has(+ .cm-activeLine)')).toHaveText('\\begin{answer}{R1.1}');
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+v');
    await expect.poll(() => read(request, id, 'response-1.tex')).toContain('\\begin{answer}{R1.1}\n\\changedat{line:read-tide}\n\\end{answer}');
    await expect(page.getByTestId('revision-place-problem')).toHaveCount(0, { timeout: 30_000 });
    // an answer without a line of its own is written inside it all the same
    await put(request, id, 'response-1.tex', (await read(request, id, 'response-1.tex')).replace('\\begin{answer}{R1.2}\n\n\\end', '\\begin{answer}{R1.2}\\end'));
    await expect(page.locator('.cm-content')).toContainText('\\begin{answer}{R1.2}\\end{answer}');
    await page.getByTestId('revision-point-R1.2').getByRole('button').first().click();
    await expect(page.locator('.cm-activeLine')).toHaveText('\\begin{answer}{R1.2}\\end{answer}');
    await expect(page.locator('.cm-content')).toBeFocused();
    await page.keyboard.type('Done');
    await expect.poll(() => read(request, id, 'response-1.tex')).toContain('\\begin{answer}{R1.2}Done\\end{answer}');
  } finally { await cleanup(request, id); }
});

test('an error in a file someone else has open says so', async ({ browser, request }) => {
  const id = await createProject(request, 'Half typed');
  const [a, b] = [await browser.newContext(), await browser.newContext()];
  try {
    await put(request, id, 'main.tex', PAPER.replace('We read', '\\input{part} We read'));
    await put(request, id, 'part.tex', 'half\\undefinedthing\n');
    const [ada, bob] = [await a.newPage(), await b.newPage()];
    await ada.addInitScript(() => localStorage.setItem('aldine.name', 'Ada'));
    await bob.addInitScript(() => localStorage.setItem('aldine.name', 'Bob'));
    await openProject(ada, id);
    await openProject(bob, id);
    await ada.getByTestId('typeset-button').click();
    await expect(ada.getByTestId('errors-panel')).toContainText('part.tex', { timeout: 60_000 });
    await expect(ada.getByTestId('errors-peer')).toHaveCount(0);
    await bob.getByTestId('file-part.tex').click();
    await expect(ada.getByTestId('errors-peer')).toHaveText('part.tex has an error, and Bob has that file open too.');
    // the sentence has the width of the list, not of the marks' column
    const [note, list] = [await ada.getByTestId('errors-peer').locator('.errors__msg').boundingBox(), await ada.getByTestId('errors-panel').boundingBox()];
    expect(note!.width).toBeGreaterThan(200);
    expect(note!.height).toBeLessThan(list!.height / 2);
  } finally { await a.close(); await b.close(); await cleanup(request, id); }
});

test('a key pressed just as the dialog redraws still moves the focus', async ({ page, request }) => {
  const id = await createProject(request, 'Key at a redraw');
  try {
    await put(request, id, 'main.tex', PAPER);
    await put(request, id, 'response-1.tex', 'My own notes.\n');
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    await page.route((u) => u.pathname.endsWith('/file') && u.searchParams.get('path') === 'response-1.tex', async (route) => { await held; await route.continue(); });
    // React calls this hook of its DevTools once a redraw is on the page and before that redraw's
    // effects run: the key comes with the redraw that brings the note about the file
    await page.addInitScript(() => {
      const w = window as unknown as { armed?: boolean; __REACT_DEVTOOLS_GLOBAL_HOOK__: object };
      w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
        supportsFiber: true,
        inject: () => 1,
        onCommitFiberUnmount: () => {},
        onCommitFiberRoot: () => {
          if (!w.armed || !document.querySelector('[data-testid="revision-own-file"]')) return;
          w.armed = false;
          document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 's', bubbles: true, cancelable: true }));
        },
      };
    });
    await openProject(page, id);
    await page.getByTestId('typeset-options').click();
    await page.getByTestId('typeset-revision').click();
    await pasteReviews(page, 'Reviewer 1:\n\n1. One. And more.\n2. Two.');
    await block(page, 'One.').focus();
    await page.evaluate(() => { (window as unknown as { armed: boolean }).armed = true; });
    go();
    await expect.poll(() => page.evaluate(() => (window as unknown as { armed: boolean }).armed)).toBe(false);
    await expect(page.getByTestId('revision-cut')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('revision-counts')).toContainText('3 points');
  } finally { await cleanup(request, id); }
});

test('undo goes back step by step, wherever focus was, and a draft can be discarded', async ({ page, request }) => {
  const id = await createProject(request, 'Undo a split');
  try {
    await put(request, id, 'main.tex', PAPER);
    await openProject(page, id);
    const start = async () => { await page.getByTestId('typeset-options').click(); await page.getByTestId('typeset-revision').click(); };
    await start();
    await pasteReviews(page, 'Reviewer 1:\n\n1. One. And more.\n2. Two.\n3. Three.');
    const counts = page.getByTestId('revision-counts');
    await block(page, 'Three.').focus();
    await page.keyboard.press('m');
    await expect(counts).toContainText('2 points');
    await block(page, 'One.').focus();
    await page.keyboard.press('s');
    await page.keyboard.press('Enter');
    await expect(counts).toContainText('3 points');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(counts).toContainText('2 points');
    await expect(block(page, 'One.')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(block(page, 'Three.')).not.toContainText('Two.');
    await expect(counts).toContainText('3 points');

    // another tab has the draft open while it ends here: closing that one does not bring it back
    const other = await page.context().newPage();
    await openProject(other, id);
    await other.getByTestId('typeset-options').click();
    await other.getByTestId('typeset-revision').click();
    await expect(other.getByTestId('revision-restored')).toBeVisible();

    // closing keeps it; only Discard draft ends it
    await page.getByTestId('revision-close').click();
    await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
    await start();
    await expect(counts).toContainText('3 points');
    await page.getByTestId('revision-discard').click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
    await other.getByTestId('revision-close').click();
    await expect(other.getByTestId('revision-dialog')).toHaveCount(0);
    await other.close();
    await start();
    await expect(page.getByTestId('revision-paste')).toHaveValue('');
  } finally { await cleanup(request, id); }
});

test('a person’s own files of these names are told apart from ours', async ({ page, request }) => {
  const id = await createProject(request, 'Own names');
  const own = '\\documentclass{letter}\n\\begin{document}\nMine.\n\\end{document}\n';
  try {
    await put(request, id, 'main.tex', PAPER);
    await put(request, id, 'response-1.tex', own);
    await put(request, id, 'aldine-response.sty', '% another package\n');
    await openProject(page, id);
    const start = async () => { await page.getByTestId('typeset-options').click(); await page.getByTestId('typeset-revision').click(); };
    await start();
    const dialog = page.getByTestId('revision-dialog');
    await expect(dialog.getByTestId('revision-foreign-style')).toContainText('Rename or delete that file');
    await expect(dialog).toContainText('Start a revision round');
    await expect(dialog).not.toContainText('round 2');
    await pasteReviews(page, 'Reviewer 1:\n\n1. One.');
    await expect(dialog.getByTestId('revision-write')).toBeDisabled();
    await page.getByTestId('revision-close').click();

    expect((await request.delete(`/api/projects/${id}/file?branch=main&path=aldine-response.sty`)).ok()).toBeTruthy();
    await expect(page.getByTestId('tab-revision')).toHaveCount(0, { timeout: 20_000 });
    await start();
    await expect(dialog.getByTestId('revision-own-file')).toContainText('response-1.tex is a file of your own');
    await expect(dialog.getByTestId('revision-write')).toHaveText('Write reviewer-response-1.tex');
    await dialog.getByTestId('revision-write').click();
    const panel = page.getByTestId('revision-panel');
    await expect(panel.getByTestId('revision-summary')).toHaveText('1 of 1 open');
    // the person's file is no round
    await expect(panel.getByTestId('revision-round')).toHaveCount(0);
    expect(await read(request, id, 'response-1.tex')).toBe(own);
    expect(await read(request, id, 'aldine-response.sty')).toContain('\\ProvidesPackage{aldine-response}');
  } finally { await cleanup(request, id); }
});

test('the letter prints the paper’s page and line, also after a style file moved them', async ({ page, request }) => {
  test.setTimeout(300_000);
  const id = await createProject(request, 'Letter typeset');
  const letter = String.raw`\documentclass{article}
\usepackage{aldine-response}
\externaldocument[paper-]{main}
\begin{document}
\reviewer{Reviewer 1}
\begin{point}{R1.1}
Where?
\end{point}
\begin{answer}{R1.1}
It is at \changedat{line:interval}.
\end{answer}
\begin{point}{R1.2}
And?
\end{point}
\begin{answer}{R1.2}
\end{answer}
\end{document}
`;
  const style = (start: string) => `\\ProvidesPackage{mine}\n\\AtBeginDocument{${start}}\n`;
  try {
    await put(request, id, 'mine.sty', style(''));
    await put(request, id, 'main.tex', PAPER.replace('\\begin{document}', '\\usepackage{mine}\n\\begin{document}'));
    await put(request, id, 'aldine-response.sty', fs.readFileSync(path.resolve(__dirname, '../../web/src/revision/aldine-response.sty'), 'utf8'));
    await put(request, id, 'response-1.tex', letter);
    await openProject(page, id);
    await expectTypesetOk(page);
    await openSidebarTab(page, 'revision');
    await page.getByTestId('revision-typeset').click();
    await expect(page.getByTestId('pdf-document')).toContainText('response-1.tex');
    const pdf = page.locator('.pdf-text').first();
    await expect(pdf).toContainText('It is at page 1, line 2.', { timeout: 60_000 });
    await expect(pdf).toContainText('No answer yet');
    await expectTypesetOk(page);
    expect((await (await request.get(`/api/projects/${id}`)).json()).rootFile).toBe('main.tex');

    // nobody typesets the paper, whose own text did not change
    await put(request, id, 'mine.sty', style('First.\\par\\newpage Then.\\par'));
    await page.getByTestId('revision-typeset').click();
    await expect(pdf).toContainText('It is at page 2, line 4.', { timeout: 60_000 });
    await expect(pdf).not.toContainText('may be old');

    const run = await (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main', rootFile: 'response-1.tex' }, timeout: 120_000 })).json();
    expect(run.ok, run.log?.slice(-2000)).toBeTruthy();
    expect(run.log).toContain('Points without a finished answer: 1');
    expect(run.log).not.toContain('The paper has no label');
    expect(run.log).not.toContain('changed after');
  } finally { await cleanup(request, id); }
});

test('the PDF with changes starts from the tag on the submitted version, and History shows it', async ({ page, request }) => {
  test.skip(!!process.env.ALDINE_URL, 'tags the project’s repository on disk');
  const id = await createProject(request, 'Tagged submission');
  try {
    await put(request, id, 'main.tex', PAPER);
    const { hash } = await (await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Sent to the journal' } })).json() as { hash: string };
    execFileSync('git', ['-C', path.join(PROJECTS, id), 'tag', 'submitted-2026', hash]);
    await put(request, id, 'main.tex', PAPER.replace('ten', 'five'));
    await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'A named checkpoint' } });

    await openProject(page, id);
    await openSidebarTab(page, 'history');
    await expect(page.getByTestId(`commit-${hash.slice(0, 7)}`).getByTestId('history-tags')).toContainText('submitted-2026');

    await page.keyboard.press('ControlOrMeta+k');
    await page.getByTestId('palette-input').fill('changes since a version');
    await page.keyboard.press('Enter');
    const dialog = page.getByTestId('changes-dialog');
    await expect(dialog.getByTestId('changes-version')).toHaveValue(hash);
    await expect(dialog.getByTestId('changes-since')).toContainText('submitted-2026');
    await expect(dialog.getByTestId('changes-version').locator('option')).toHaveText([/^submitted-2026/, /^A named checkpoint/]);
    const sent = page.waitForRequest((r) => r.url().endsWith('/changes-pdf') && r.method() === 'POST');
    await page.route('**/changes-pdf', (route) => route.fulfill({ status: 503, json: { error: 'not here' } }));
    await dialog.getByTestId('changes-typeset').click();
    expect((await sent).postDataJSON()).toMatchObject({ since: hash });
  } finally { await cleanup(request, id); }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the split is corrected with a finger', async ({ page, request }) => {
    const id = await createProject(request, 'Phone round');
    try {
      await put(request, id, 'main.tex', PAPER);
      await page.goto(`/p/${id}`);
      await expect(page.locator('.cm-content')).toBeVisible();
      await phoneMore(page, 'more-revision', 'tap');
      await pasteReviews(page);
      await block(page, 'second winter').getByTestId('revision-split').tap();
      await page.getByTestId('revision-cut').tap();
      await expect(page.getByTestId('revision-counts')).toContainText('6 points');
      await block(page, 'name the software').getByTestId('revision-merge').tap();
      await expect(page.getByTestId('revision-counts')).toContainText('5 points');
      // nothing runs past the screen's edge
      expect(await page.getByTestId('revision-dialog').evaluate((d) => { const b = d.querySelector('.modal__body') ?? d; return b.scrollWidth - b.clientWidth; })).toBeLessThanOrEqual(0);
      const discard = (await page.getByTestId('revision-discard').boundingBox())!;
      expect(discard.x).toBeGreaterThanOrEqual(0);
      expect(discard.x + discard.width).toBeLessThanOrEqual(390);
      await page.getByTestId('revision-write').tap();
      await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
      await expect(page.locator('.cm-content')).toContainText('Response to the reviewers');
    } finally { await cleanup(request, id); }
  });
});
