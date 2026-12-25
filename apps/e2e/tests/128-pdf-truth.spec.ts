import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, openSidebarTab, cleanup, expectTypesetOk, typeset } from './helpers';

/** The PDF follows what a person decides, and the preview says which run its pages are of. */

const withoutAutoTypeset = (page: Page) => page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
const doc = (...body: string[]) => ['\\documentclass{article}', '\\begin{document}', ...body, '\\end{document}', ''].join('\n');
const put = async (request: APIRequestContext, id: string, path: string, content: string) =>
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
const suggest = async (request: APIRequestContext, id: string, file: string, content: string, quote: string, suggestion: string) => {
  const from = content.indexOf(quote);
  const res = await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file, anchor: { from, to: from + quote.length, quote }, body: `About ${quote}`, suggestion, author: 'Ysolde' } });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
};
/** Typesets this page asks for. */
function countRuns(page: Page) {
  const runs = { n: 0 };
  page.on('request', (r) => { if (r.method() === 'POST' && /\/compile$/.test(new URL(r.url()).pathname)) runs.n++; });
  return runs;
}
/** Longer than the wait before an auto-typeset, so a second run would show. */
const settle = (page: Page) => page.waitForTimeout(3500);
const printed = async (page: Page, text: string, there = true) => {
  const pages = page.getByTestId('pdf-pane');
  if (there) await expect(pages).toContainText(text, { timeout: 60_000 });
  else await expect(pages).not.toContainText(text, { timeout: 60_000 });
};

test.describe('the PDF after a change that was not typed', () => {
  const MAIN = doc('The apple is first.', '', 'The banana is second.', '', '\\input{other}');
  const OTHER = 'The cherry is third.\n';

  test('accepting, Replace all with its Undo, and restoring in the margin typeset once each', async ({ page, request }) => {
    test.setTimeout(240_000);
    const id = await createProject(request, 'PDF After Accept');
    try {
      await put(request, id, 'other.tex', OTHER);
      await put(request, id, 'main.tex', MAIN);
      expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Start' } })).ok()).toBeTruthy();
      const inText = await suggest(request, id, 'main.tex', MAIN, 'apple', 'apricot');
      const panelOpen = await suggest(request, id, 'main.tex', MAIN, 'banana', 'blueberry');
      const panelOther = await suggest(request, id, 'other.tex', OTHER, 'cherry', 'cranberry');
      const runs = countRuns(page);
      await openProject(page, id);
      await expectTypesetOk(page);
      await settle(page);

      // two in a row, one in a file that is not open: one run for both
      runs.n = 0;
      await openSidebarTab(page, 'review');
      await page.getByTestId(`accept-${panelOther}`).click();
      await page.getByTestId(`accept-${panelOpen}`).click();
      await printed(page, 'cranberry');
      await printed(page, 'blueberry');
      await settle(page);
      expect(runs.n, 'two accepts, one run').toBe(1);

      // the card in the text
      runs.n = 0;
      await page.locator(`.cm-comment-range[data-comment-id="${inText}"]`).hover();
      await page.locator('.cm-comment-tip').getByTestId('vis-suggest-accept').click();
      await printed(page, 'apricot');
      await settle(page);
      expect(runs.n, 'the card in the text').toBe(1);

      // Replace all over the project, and its Undo
      runs.n = 0;
      await openSidebarTab(page, 'search');
      await page.getByTestId('search-input').fill('The ');
      await page.getByTestId('search-replace-input').fill('One ');
      await page.getByTestId('search-replace-all').click();
      await page.getByTestId('dialog-confirm').click();
      await printed(page, 'One cranberry');
      await settle(page);
      expect(runs.n, 'Replace all').toBe(1);
      runs.n = 0;
      await page.getByTestId('replace-undo').click();
      await printed(page, 'The cranberry');
      await settle(page);
      expect(runs.n, 'Undo').toBe(1);

      // the earlier line back from the margin
      await page.locator('.cm-line', { hasText: 'is first.' }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' Overtyped.');
      await printed(page, 'Overtyped');
      await settle(page);
      runs.n = 0;
      await page.getByTestId('diff-gutter-mark').first().click();
      await page.getByTestId('diff-peek-revert').click();
      await printed(page, 'Overtyped', false);
      await settle(page);
      expect(runs.n, 'the margin').toBe(1);
    } finally { await cleanup(request, id); }
  });

  test('with auto-typeset off accepting starts nothing', async ({ page, request }) => {
    const id = await createProject(request, 'PDF Auto Off');
    try {
      await put(request, id, 'other.tex', OTHER);
      await put(request, id, 'main.tex', MAIN);
      const c = await suggest(request, id, 'main.tex', MAIN, 'apple', 'apricot');
      await withoutAutoTypeset(page);
      const runs = countRuns(page);
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      await page.getByTestId(`accept-${c}`).click();
      await expect(page.locator('.cm-content')).toContainText('apricot');
      await settle(page);
      expect(runs.n).toBe(0);
    } finally { await cleanup(request, id); }
  });
});

test.describe('which run the pages are of', () => {
  test('pages of a run with errors say so, also after a second typeset and for someone who opens the project', async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const id = await createProject(request, 'PDF With Errors');
    const other = await browser.newContext();
    try {
      await put(request, id, 'main.tex', doc('The files are named stop_day here.'));
      await withoutAutoTypeset(page);
      await openProject(page, id);
      const note = page.getByTestId('pdf-with-errors');
      for (let i = 0; i < 2; i++) {
        const done = page.waitForResponse((r) => /\/compile$/.test(new URL(r.url()).pathname));
        await typeset(page);
        await done;
        await expect(page.getByTestId('pdf-status')).toContainText('error', { timeout: 60_000 });
        await expect(note).toHaveText('This typeset had errors: text or figures may be missing or wrong');
        await expect(page.getByTestId('pdf-stale')).toHaveCount(0);
      }
      await expect(page.getByTestId('errors-panel')).toContainText('write stop\\_day');

      const visitor = await other.newPage();
      await withoutAutoTypeset(visitor);
      await openProject(visitor, id);
      await expect(visitor.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 30_000 });
      await expect(visitor.getByTestId('pdf-stale')).toContainText('that typeset had errors');
      await expect(visitor.getByTestId('preview')).not.toContainText('successful');
    } finally { await other.close(); await cleanup(request, id); }
  });

  test('a run that makes no PDF leaves the last good one to whoever opens the project', async ({ page, browser, request }) => {
    test.setTimeout(180_000);
    const id = await createProject(request, 'PDF Kept');
    const other = await browser.newContext();
    try {
      await put(request, id, 'part.tex', 'The last part.\n');
      // TeX deletes the PDF when it stops after the first page is done
      const good = doc('First page.', '\\newpage', '\\input{part}');
      await put(request, id, 'main.tex', good);
      await withoutAutoTypeset(page);
      await openProject(page, id);
      await typeset(page);
      await expectTypesetOk(page);
      await put(request, id, 'main.tex', good.replace('{part}', '{prat}'));
      for (let i = 0; i < 2; i++) {
        const done = page.waitForResponse((r) => /\/compile$/.test(new URL(r.url()).pathname));
        await typeset(page);
        await done;
        await expect(page.getByTestId('pdf-status')).toContainText('1 error', { timeout: 60_000 });
        await expect(page.getByTestId('pdf-stale')).toHaveText('Preview is from the last successful typeset');
      }

      const visitor = await other.newPage();
      await withoutAutoTypeset(visitor);
      for (let i = 0; i < 2; i++) {
        await openProject(visitor, id);
        await expect(visitor.locator('canvas.pdf-page')).toHaveCount(2, { timeout: 30_000 });
        await expect(visitor.getByTestId('pdf-stale')).toContainText('the newest typeset made no PDF. This is an earlier one without errors.');
        await expect(visitor.getByTestId('errors-toggle')).toHaveText('Problems, 1 error');
        await visitor.getByTestId('errors-toggle').click();
        await expect(visitor.getByTestId('errors-panel')).toContainText('prat.tex');
      }

      await put(request, id, 'main.tex', good);
      await typeset(page);
      await expectTypesetOk(page);
      await expect(page.getByTestId('pdf-stale')).toHaveCount(0);
    } finally { await other.close(); await cleanup(request, id); }
  });
});

test('text a bare % hides is one folded warning, gone once ignored', async ({ page, request }) => {
  const id = await createProject(request, 'Bare Percent');
  try {
    await put(request, id, 'main.tex', doc('We found the stop warm', 'when 40% of the platform is dark at noon.', '% 40% of this is a remark'));
    await withoutAutoTypeset(page);
    await openProject(page, id);
    await typeset(page);
    await expectTypesetOk(page);
    await expect(page.getByTestId('errors-panel')).toHaveAttribute('data-open', 'false');
    await page.getByTestId('problems-toggle').click();
    const row = page.getByTestId('problem-warning');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('“of the platform is dark at noon.”');
    await expect(row).toContainText('write 40\\%');
    await expect(row).toContainText('main.tex:4');
    await row.hover();
    await row.getByTestId('problem-ignore').click();
    await expect(row).toHaveCount(0);
  } finally { await cleanup(request, id); }
});
