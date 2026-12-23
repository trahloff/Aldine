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

const OLD_NUMBERS = /Page and line numbers from another document may be old/;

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

  test('a letter whose paper has an error says which one, without a click', async ({ page, request }) => {
    const id = await project(request, 'Letter on a broken paper', { 'main.tex': PAPER.replace('The claim.', 'The claim.\\nosuchcommand'), 'response.tex': RESPONSE });
    try {
      await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
      await openProject(page, id);
      await open(page, 'response.tex');
      await typesetOpenFile(page, 'response.tex');
      await expect(page.getByTestId('pdf-document')).toContainText('response.tex');
      await expectTypesetOk(page);
      const why = page.getByTestId('problem-warning').filter({ hasText: 'Page and line numbers from main.tex may be wrong or old' });
      await expect(why).toBeVisible();
      await expect(why).toContainText('Undefined control sequence');
      await expect(why).toContainText('main.tex:7');
      // closed by the person it stays closed, for the same reason
      await page.getByTestId('problems-toggle').click();
      await expect(why).toHaveCount(0);
      const ran = page.waitForResponse((r) => r.url().endsWith('/compile') && r.request().method() === 'POST');
      await page.getByTestId('typeset-button').click();
      expect(((await (await ran).json()) as { errors: unknown[] }).errors).toHaveLength(1);
      await expectTypesetOk(page);
      await expect(why).toHaveCount(0);
      // and leads to the line
      await page.getByTestId('problems-toggle').click();
      await why.getByRole('button').first().click();
      await expect(page.getByTestId('code-pane').locator('.cm-activeLine')).toContainText('nosuchcommand');
    } finally {
      await cleanup(request, id);
    }
  });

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
      await expect(page.getByText(OLD_NUMBERS)).toBeVisible({ timeout: 60_000 });
      await page.getByTestId('typeset-button').click();
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });
    } finally {
      await other.close();
      await cleanup(request, id);
    }
  });

  for (const chapter of [false, true]) {
    test(`two letters on one paper, each on screen in a tab, never typeset each other${chapter ? ', nor when all three include one chapter' : ''}`, async ({ page, request, context }) => {
      const withChapter = (text: string) => (chapter ? text.replace('\\end{document}', '\\include{chapter}\n\\end{document}') : text);
      const id = await project(request, 'Two letters', {
        'main.tex': withChapter(PAPER), 'response.tex': withChapter(RESPONSE), 'cover.tex': withChapter(RESPONSE.replace('Dear editor', 'Dear reviewer').replace('of the paper.', 'of the paper.\\newpage A second page puts the chapter on the third.')),
        'chapter.tex': 'One more sentence.\\label{chapter}\n',
      });
      try {
        const second = await context.newPage();
        for (const [tab, file] of [[page, 'response.tex'], [second, 'cover.tex']] as const) {
          await openProject(tab, id);
          await open(tab, file);
          await typesetOpenFile(tab, file);
          await expect(pdfText(tab)).toContainText('see line 2 of the paper', { timeout: 60_000 });
        }
        await page.waitForTimeout(4000);
        let runs = 0;
        for (const tab of [page, second]) tab.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/compile')) runs++; });
        await page.waitForTimeout(6000);
        expect(runs).toBe(0);

        // An edit of the paper reaches the letter in this tab; the other one says that it is behind.
        await open(page, 'main.tex');
        await page.locator('.cm-line', { hasText: 'The paper starts here.' }).click();
        await page.keyboard.press('End');
        await page.keyboard.type('\n\nOne more paragraph.');
        await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });
        await expect(second.getByText(OLD_NUMBERS)).toBeVisible({ timeout: 20_000 });
        await page.waitForTimeout(4000);
        runs = 0;
        await page.waitForTimeout(6000);
        expect(runs).toBe(0);
        await second.getByTestId('typeset-button').click();
        await expect(pdfText(second)).toContainText('see line 3 of the paper', { timeout: 60_000 });
      } finally {
        await cleanup(request, id);
      }
    });
  }

  test('a co-author learns that another document became the main one', async ({ page, request }) => {
    const id = await project(request, 'New main document', { 'main.tex': PAPER, 'response.tex': RESPONSE });
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      const row = (path: string) => page.getByTestId('file-tree').getByRole('treeitem').filter({ hasText: path });
      await expect(row('main.tex').getByTestId('tree-root-mark')).toBeVisible();
      expect((await request.patch(`/api/projects/${id}`, { data: { rootFile: 'response.tex' } })).ok()).toBeTruthy();
      expect((await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' } })).ok()).toBeTruthy();
      await expect(row('response.tex').getByTestId('tree-root-mark')).toBeVisible({ timeout: 20_000 });
      await expect(pdfText(page)).toContainText('Dear editor', { timeout: 20_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('line numbers are current when a macro names the paper', async ({ page, request }) => {
    const id = await project(request, 'Named in a macro', {
      'main.tex': PAPER,
      'response.tex': RESPONSE.replace('\\externaldocument[ms:]{main}', '\\newcommand\\paper[1]{\\externaldocument[ms:]{#1}}\\paper{main}'),
    });
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      // changed since its typeset, and nothing typesets it again on its own
      await page.getByTestId('typeset-options').click();
      await page.getByTestId('auto-toggle').click();
      await page.keyboard.press('Escape');
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: PAPER.replace('starts here.', 'starts here.\n\nOne more paragraph.') } })).ok()).toBeTruthy();
      await open(page, 'response.tex');
      await typesetOpenFile(page, 'response.tex');
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('a main document that reads from a changed supplement says that its numbers may be old', async ({ page, request }) => {
    const id = await project(request, 'Paper and supplement', { 'main.tex': RESPONSE.replace('{main}', '{supp}'), 'supp.tex': PAPER });
    const warning = page.getByText('numbers from supp.tex may be old');
    try {
      expect((await (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main', rootFile: 'supp.tex' } })).json()).ok).toBe(true);
      const typeset = async () => (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' } })).json();
      expect((await typeset()).errors).toEqual([]);
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'supp.tex', content: PAPER.replace('starts here.', 'starts here.\n\nOne more paragraph.') } })).ok()).toBeTruthy();
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('problems-toggle')).toContainText('1 warning', { timeout: 60_000 });
      if (!await warning.first().isVisible()) await page.getByTestId('problems-toggle').click();
      await expect(warning.first()).toBeVisible();
      await expect(pdfText(page)).toContainText('see line 2 of the paper');
    } finally {
      await cleanup(request, id);
    }
  });

  test('numbers of a renamed paper come with a warning, those of a paper whose class is in another file are current', async ({ page, request }) => {
    const MACRO = RESPONSE.replace('\\externaldocument[ms:]{main}', '\\newcommand\\paper[1]{\\externaldocument[ms:]{#1}}\\paper{main}');
    const LONGER = PAPER.replace('starts here.', 'starts here.\n\nOne more paragraph.');
    const viaInput = (paper: string) => paper.replace('\\documentclass{article}', '\\input{class}');
    const id = await project(request, 'Renamed paper', { 'main.tex': viaInput(PAPER), 'class.tex': '\\documentclass{article}\n', 'response.tex': MACRO });
    const typeset = async (rootFile: string, clean = false) => (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main', rootFile, clean } })).json();
    const put = async (path: string, content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    try {
      expect((await (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' } })).json()).ok).toBe(true);
      expect((await typeset('response.tex')).errors).toEqual([]);
      await openProject(page, id);
      await expectTypesetOk(page);
      // or this page would typeset the changed paper itself
      await page.getByTestId('typeset-options').click();
      await page.getByTestId('auto-toggle').click();
      await page.keyboard.press('Escape');
      await put('main.tex', viaInput(LONGER));
      await open(page, 'response.tex');
      await typesetOpenFile(page, 'response.tex');
      await expect(pdfText(page)).toContainText('see line 3 of the paper', { timeout: 60_000 });

      expect((await request.post(`/api/projects/${id}/file/rename`, { data: { branch: 'main', from: 'main.tex', to: 'paper.tex' } })).ok()).toBeTruthy();
      for (const clean of [false, true]) {
        const messages = (await typeset('response.tex', clean)).errors.map((e: { message: string }) => e.message).join('\n');
        expect(messages).toContain('numbers from main.tex are old: the file is gone');
      }
      await put('response.tex', MACRO.replace('{main}', '{paper}'));
      await typeset('paper.tex');
      expect((await typeset('response.tex')).errors).toEqual([]);
    } finally {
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
