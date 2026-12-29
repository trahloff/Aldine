import { test, expect } from '../fixtures';
import { unzip } from '../../server/src/unzip';
import { buildZip, cleanup, expectTypesetOk, openProject, typeset } from './helpers';

/** A paper as arXiv takes it: the references in main.bbl, no .bib. */
const PAPER = {
  'main.tex': '\\documentclass{article}\n\\begin{document}\nThe kettle was described by Miller \\cite{miller}.\n\n\\input{main.bbl}\n\\end{document}\n',
  'main.bbl': '\\begin{thebibliography}{1}\n\\bibitem{miller} A. Miller. \\emph{On kettles}. 1990.\n\\end{thebibliography}\n',
};

test('a paper with its own .bbl and no .bib keeps its citations, its list and, in the export, the file', async ({ page, request }) => {
  test.setTimeout(180_000);
  const imported = await request.post('/api/projects/import', { data: { name: 'Own references', zipBase64: buildZip(PAPER).toString('base64') } });
  expect(imported.ok()).toBeTruthy();
  const { id } = await imported.json();
  try {
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
    await openProject(page, id);
    await typeset(page);
    await expectTypesetOk(page);
    const text = page.locator('.pdf-text').first();
    await expect(text).toContainText('described by Miller [1].');
    await expect(text).toContainText('On kettles');
    await expect(page.getByTestId('errors-panel').locator('.errors__row')).toHaveCount(0);

    const { job } = await (await request.post(`/api/projects/${id}/submission`, { data: { branch: 'main' } })).json();
    let done: { state: string; url?: string } = { state: '' };
    await expect.poll(async () => { done = await (await request.get(`/api/projects/${id}/submission/${job}`)).json(); return done.state; }, { timeout: 90_000 }).toBe('done');
    const files = unzip(await (await request.get(done.url!)).body());
    expect(files['main.bbl']?.toString()).toContain('On kettles');
  } finally {
    await cleanup(request, id);
  }
});
