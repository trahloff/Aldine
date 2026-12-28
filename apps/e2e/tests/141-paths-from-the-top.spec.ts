import { test, expect } from '../fixtures';
import { buildZip, cleanup, expectTypesetOk, openProject, typeset } from './helpers';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/**
 * A paper as arXiv typesets it: the main file in a folder, its paths from the
 * project's top. `both` is there twice, and the one beside the main file counts.
 */
const PAPER: Record<string, string | Buffer> = {
  'main paper/main.tex': '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\input{main paper/sections/intro}\n\\input{both}\n\\includegraphics{main paper/figs/dot.png}\n\n\\end{document}\n',
  'main paper/sections/intro.tex': Array.from({ length: 14 }, (_, i) => `Introduction paragraph ${i + 1} with enough words in it to fill a line on the page.\n`).join('\n'),
  'main paper/both.tex': 'The note beside the main file.\n',
  'both.tex': 'THE NOTE ON TOP.\n',
  'main paper/figs/dot.png': PNG,
};

test.describe('a paper whose paths count from the top folder', () => {
  test.setTimeout(300_000);

  for (const [engine, name] of [['pdf', 'pdfLaTeX'], ['lualatex', 'LuaLaTeX'], ['xelatex', 'XeLaTeX']]) {
    test(`typesets with ${name}, and the PDF, the problems and the path list lead to its files`, async ({ page, request }) => {
      const imported = await request.post('/api/projects/import', { data: { name: `From the top ${engine}`, zipBase64: buildZip(PAPER).toString('base64') } });
      expect(imported.ok()).toBeTruthy();
      const { id, rootFile } = await imported.json();
      expect(rootFile, 'the main file is found as ever').toBe('main paper/main.tex');
      try {
        expect((await request.patch(`/api/projects/${id}`, { data: { engine } })).ok()).toBeTruthy();
        await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
        await openProject(page, id);
        await typeset(page);
        await expectTypesetOk(page);
        await expect(page.getByTestId('errors-panel').locator('.errors__row')).toHaveCount(0);
        const text = page.locator('.pdf-text').first();
        await expect(text).toContainText('Introduction paragraph 14');
        await expect(text).toContainText('The note beside the main file.');
        await expect(text).not.toContainText('THE NOTE ON TOP');

        // the PDF leads to the file
        const box = (await page.locator('canvas.pdf-page').first().boundingBox())!;
        await page.mouse.dblclick(box.x + box.width * 0.5, box.y + box.height * 0.3);
        await expect(page.locator('.cm-content')).toContainText('Introduction paragraph', { timeout: 10_000 });

        // the path list names files the way this paper does
        await page.getByTestId('file-tree').getByText('main.tex', { exact: true }).click();
        await expect(page.locator('.cm-content')).toContainText('documentclass');
        await page.locator('.cm-line').filter({ hasText: 'includegraphics' }).click();
        await page.keyboard.press('End');
        await page.keyboard.press('Enter');
        await page.keyboard.type('\\input{');
        await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('main paper/sections/intro.tex', { timeout: 10_000 });
        await page.keyboard.press('Escape');
        await page.keyboard.press('ControlOrMeta+z');

        // an error leads to the file it is in
        await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main paper/sections/intro.tex', content: 'Words.\n\n\\nosuchcommand\n' } });
        await typeset(page);
        const row = page.getByTestId('errors-panel').locator('.errors__row').first();
        await expect(row).toContainText('main paper/sections/intro.tex:3', { timeout: 120_000 });
        await row.click();
        await expect(page.locator('.cm-content')).toContainText('nosuchcommand');
      } finally {
        await cleanup(request, id);
      }
    });
  }
});
