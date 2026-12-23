import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup, openSidebarTab, phoneMore } from './helpers';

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
    await expect(page.getByTestId('revision-counts')).toContainText('2 texts without an answer');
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
    // Escape does not throw the work away
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('revision-dialog')).toBeVisible();
    expect(await paths(request, id)).not.toContain('response-1.tex');

    await page.getByTestId('revision-write').click();
    await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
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
    await expect(page.locator('.cm-activeLine')).toContainText('\\begin{answer}{R1.1}');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.type('We now say so at \\changedat{line:interval}.');
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveAttribute('data-state', 'answered', { timeout: 15_000 });
    await expect(panel.getByTestId('revision-summary')).toHaveText('4 of 5 open');
    await expect(panel.getByTestId('revision-place-problem')).toHaveCount(0);
    await panel.getByTestId('revision-filter-open').click();
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveCount(0);
    await expect(panel.getByTestId('revision-point-R1.2')).toBeVisible();
    await panel.getByTestId('revision-filter-all').click();
    const answered = await read(request, id, 'response-1.tex');
    expect(answered).toContain('We now say so at \\changedat{line:interval}');

    // a letter damaged by hand still reads, and says where
    await put(request, id, 'response-1.tex', answered.replace('\\changedat{line:interval}', '\\changedat{line:gone}').replace('.\n\\end{answer}', '.\n'));
    await expect(panel.getByTestId('revision-problems')).toContainText('\\end{answer} is missing', { timeout: 20_000 });
    await expect(panel.getByTestId('revision-point-R1.1')).toHaveAttribute('data-state', 'open');
    await expect(panel.getByTestId('revision-place-problem')).toContainText('no label line:gone');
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

test('the letter prints the paper’s page and line', async ({ request }) => {
  test.setTimeout(240_000);
  const id = await createProject(request, 'Letter typeset');
  try {
    await put(request, id, 'main.tex', PAPER);
    await put(request, id, 'aldine-response.sty', fs.readFileSync(path.resolve(__dirname, '../../web/src/revision/aldine-response.sty'), 'utf8'));
    await put(request, id, 'response-1.tex', String.raw`\documentclass{article}
\usepackage{aldine-response}
\externaldocument[paper-]{main}
\begin{document}
\reviewer{Reviewer 1}
\begin{point}{R1.1}
Where?
\end{point}
\begin{answer}{R1.1}
\typeout{PLACE \changedattext{x}{y}}\changedat{line:interval}
\end{answer}
\begin{point}{R1.2}
And?
\end{point}
\begin{answer}{R1.2}
\end{answer}
\end{document}
`);
    const compile = async () => (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' }, timeout: 120_000 })).json();
    expect((await compile()).ok).toBeTruthy();
    // until any document can be typeset on its own, the letter takes a turn as the main one
    expect((await request.patch(`/api/projects/${id}`, { data: { rootFile: 'response-1.tex' } })).ok()).toBeTruthy();
    const letter = await compile();
    expect(letter.ok, letter.log?.slice(-2000)).toBeTruthy();
    expect(letter.log).toContain('Points without a finished answer: 1');
    expect(letter.log).not.toContain('The paper has no label');
    expect(letter.log).not.toContain('changed after');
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
      await page.getByTestId('revision-write').tap();
      await expect(page.getByTestId('revision-dialog')).toHaveCount(0);
      await expect(page.locator('.cm-content')).toContainText('Response to the reviewers');
    } finally { await cleanup(request, id); }
  });
});
