import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, expectTypesetOk, cleanup } from './helpers';

const PAPER = [
  '\\documentclass{article}',
  '\\usepackage{lineno}',
  '\\linenumbers',
  '\\begin{document}',
  'The paper starts here.',
  '',
  'The claim.\\linelabel{claim}',
  '\\end{document}',
  '',
].join('\n');
const RESPONSE = [
  '\\documentclass{article}',
  '\\usepackage{xr-hyper}',
  '\\externaldocument[ms:]{main}',
  '\\begin{document}',
  'Dear editor, see line \\ref{ms:claim} of the paper.',
  '\\end{document}',
  '',
].join('\n');

async function project(request: APIRequestContext, name: string, files: Record<string, string>): Promise<string> {
  const id = await createProject(request, name);
  for (const [path, content] of Object.entries(files)) {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
  }
  return id;
}

const pdfText = (page: Page) => page.locator('.pdf-text').first();
const open = async (page: Page, path: string) => {
  await page.getByTestId('file-tree').getByText(path, { exact: true }).click();
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
};
/** Typeset the open file from the Typeset options menu. */
const typesetOpenFile = async (page: Page, path: string) => {
  await expect(async () => {
    await page.getByTestId('typeset-options').click();
    const item = page.getByTestId('typeset-open-document');
    try {
      await expect(item).toHaveText(new RegExp(`Typeset ${path.replace('.', '\\.')}`), { timeout: 1000 });
      await item.click();
    } catch (err) { await page.keyboard.press('Escape'); throw err; }
  }).toPass({ timeout: 15_000 });
};

test.describe('typesetting a document that is not the main one', () => {
  test.setTimeout(300_000); // each test waits for several typesets

  test('a response letter reads current line numbers from the paper, which stays the main document', async ({ page, request }) => {
    const id = await project(request, 'Response letter', { 'main.tex': PAPER, 'response.tex': RESPONSE });
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await expect(pdfText(page)).toContainText('The paper starts here');
      await expect(page.getByTestId('pdf-document')).toHaveCount(0);

      await open(page, 'response.tex');
      await typesetOpenFile(page, 'response.tex');
      await expect(page.getByTestId('pdf-document')).toContainText('response.tex');
      await expectTypesetOk(page);
      await expect(pdfText(page)).toContainText('see line 2 of the paper');
      expect((await (await request.get(`/api/projects/${id}`)).json()).rootFile).toBe('main.tex');

      // Changing the paper moves the line; nobody typesets the paper by hand.
      await open(page, 'main.tex');
      await page.locator('.cm-line', { hasText: 'The paper starts here.' }).click();
      await page.keyboard.press('End');
      await page.keyboard.type('\n\nOne more paragraph.');
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });

      // The letter is still what this browser shows after a reload.
      await page.reload();
      await expect(page.getByTestId('pdf-document')).toContainText('response.tex');
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });

      await page.getByTestId('pdf-document-main').click();
      await expect(page.getByTestId('pdf-document')).toHaveCount(0);
      await expect(pdfText(page)).toContainText('One more paragraph', { timeout: 60_000 });
      await expectTypesetOk(page);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a co-author keeps the main document and sees it follow', async ({ browser, page, request }) => {
    const id = await project(request, 'Letter and co-author', { 'main.tex': PAPER, 'response.tex': RESPONSE });
    const other = await browser.newContext();
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      const coauthor = await other.newPage();
      await openProject(coauthor, id);
      await expectTypesetOk(coauthor);

      await open(page, 'response.tex');
      await typesetOpenFile(page, 'response.tex');
      await expect(pdfText(page)).toContainText('see line 2 of the paper', { timeout: 60_000 });
      await page.locator('.cm-line', { hasText: 'Dear editor' }).click();
      await page.keyboard.press('Home');
      await page.keyboard.type('Thank you. ');
      await expect(pdfText(page)).toContainText('Thank you', { timeout: 60_000 });

      await expect(coauthor.getByTestId('preview')).toHaveAttribute('data-pdf', /main\.pdf/);
      await expect(pdfText(coauthor)).toContainText('The paper starts here');
      await expect(coauthor.getByTestId('pdf-document')).toHaveCount(0);

      // An edit of the paper while the letter is on screen reaches the co-author's preview.
      await open(page, 'main.tex');
      await page.locator('.cm-line', { hasText: 'The paper starts here.' }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' And it goes on.');
      await expect(pdfText(coauthor)).toContainText('And it goes on', { timeout: 60_000 });
      await expect(coauthor.getByTestId('preview')).toHaveAttribute('data-pdf', /main\.pdf/);
      await expect(page.getByTestId('preview')).toHaveAttribute('data-pdf', /response\.pdf/);

      // And the other way round: the co-author's edit of the paper reaches the letter.
      await coauthor.locator('.cm-line', { hasText: 'The paper starts here.' }).click();
      await coauthor.keyboard.press('End');
      await coauthor.keyboard.type('\n\nA paragraph from the co-author.');
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });
    } finally {
      await other.close();
      await cleanup(request, id);
    }
  });

  test('a project with one document offers no other, and a deleted one gives way to the main one', async ({ page, request }) => {
    const id = await project(request, 'One document', { 'main.tex': '\\documentclass{article}\n\\begin{document}\nThe paper.\n\\input{part}\n\\end{document}\n', 'part.tex': 'A part of it.\n' });
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      for (const path of ['part.tex', 'main.tex']) {
        await open(page, path);
        await expect(page.getByTestId('word-count')).toBeVisible();
        await page.waitForTimeout(600); // the open file's text is read after a pause
        await page.getByTestId('typeset-options').click();
        await expect(page.getByTestId('auto-toggle')).toBeVisible();
        await expect(page.getByTestId('typeset-open-document')).toHaveCount(0);
        await expect(page.getByTestId('typeset-main-document')).toHaveCount(0);
        await page.keyboard.press('Escape');
      }

      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'cover.tex', content: '\\documentclass{article}\n\\begin{document}\nA cover letter.\n\\end{document}\n' } })).ok()).toBeTruthy();
      await open(page, 'cover.tex');
      await typesetOpenFile(page, 'cover.tex');
      await expect(pdfText(page)).toContainText('A cover letter', { timeout: 60_000 });
      expect((await request.delete(`/api/projects/${id}/file?branch=main&path=cover.tex`)).ok()).toBeTruthy();
      await expect(page.getByTestId('pdf-document')).toHaveCount(0, { timeout: 20_000 });
      await expect(pdfText(page)).toContainText('The paper', { timeout: 60_000 });
    } finally {
      await cleanup(request, id);
    }
  });
});
