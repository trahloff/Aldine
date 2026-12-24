import { test, expect } from '../fixtures';
import type { APIRequestContext } from '@playwright/test';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createProject, openProject, cleanup } from './helpers';
import { unzip } from '../../server/src/unzip';

/**
 * #536: "Download for submission". A typeset of a copy decides which files
 * the ZIP keeps, the copy loses comments, switched-off blocks, notes and
 * picture metadata, and it is typeset again before anyone gets it.
 */

/** A 2×2 PNG carrying an author in a tEXt chunk. */
function taggedPng(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
    return Buffer.concat([head, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 255, 0, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('Author\0SECRET-AUTHOR', 'latin1')), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const MAIN = String.raw`% SECRET-HEADER: internal draft
\documentclass{article}
\usepackage{graphicx}
\newcommand{\todo}[1]{\textbf{[#1]}}
\begin{document}
Results improve by 50\% overall. % SECRET-REMARK: check with Ana
\todo{SECRET-TODO rerun with seed 7}
\iffalse
SECRET-BLOCK an old paragraph
\fi
\input{sections/intro}
\includegraphics[width=2cm]{figures/plot}
See \cite{knuth}.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
SECRET-TRAILING scratch notes
`;

async function put(request: APIRequestContext, id: string, path: string, content: string | Buffer) {
  const data = typeof content === 'string'
    ? { branch: 'main', path, content }
    : { branch: 'main', path, content: content.toString('base64'), encoding: 'base64' };
  expect((await request.put(`/api/projects/${id}/file`, { data })).ok()).toBeTruthy();
}

async function paper(request: APIRequestContext, name: string): Promise<string> {
  const id = await createProject(request, name);
  await put(request, id, 'main.tex', MAIN);
  await put(request, id, 'sections/intro.tex', 'An introduction. % SECRET-INTRO\n');
  await put(request, id, 'sections/unused-draft.tex', 'A chapter nothing inputs.\n');
  await put(request, id, 'notes.md', '# Reviewer replies\n');
  await put(request, id, 'figures/plot.png', taggedPng());
  await put(request, id, 'figures/old-plot.png', taggedPng());
  await put(request, id, 'refs.bib', '@book{knuth, author={Donald Knuth}, title={The TeXbook}, year={1984}, publisher={Addison-Wesley}}\n');
  return id;
}

/** Starts an export and follows it to the end, as the dialog does. */
async function exportZip(request: APIRequestContext, id: string, data: Record<string, unknown> = { branch: 'main' }): Promise<{ status: number; body: any }> {
  const res = await request.post(`/api/projects/${id}/submission`, { data });
  expect(res.status(), await res.text()).toBe(202);
  let body = await res.json();
  const end = Date.now() + 200_000;
  while (body.state === 'running' && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    const poll = await request.get(`/api/projects/${id}/submission/${body.job}`);
    body = await poll.json();
    if (body.state !== 'running') return { status: poll.status(), body };
  }
  return { status: 200, body };
}

test.describe('download for submission', () => {
  test.setTimeout(240_000);

  test('the ZIP holds what the PDF reads, cleaned, and typesets', async ({ request }) => {
    const id = await paper(request, 'Submission Export');
    try {
      const { status, body } = await exportZip(request, id);
      expect(status, JSON.stringify(body)).toBe(200);
      expect(body.state).toBe('done');
      expect(body.files).toEqual(['figures/plot.png', 'main.bbl', 'main.tex', 'refs.bib', 'sections/intro.tex']);
      expect(body.omitted).toEqual(expect.arrayContaining(['figures/old-plot.png', 'notes.md', 'sections/unused-draft.tex']));
      expect(body.omitted).not.toContain('main.tex');
      expect(body.notes).toBe(1);
      expect(body.blocks).toBe(1);
      expect(body.comments).toBeGreaterThanOrEqual(3);
      expect(body.imagesStripped).toBe(1);
      expect(body.bbl).toBe('main.bbl');
      expect(body.uncleaned).toEqual(['refs.bib']);
      expect(body.pagesBefore).toBeGreaterThan(0);
      expect(body.pagesAfter).toBe(body.pagesBefore);

      const zipRes = await request.get(body.url);
      expect(zipRes.status()).toBe(200);
      expect(zipRes.headers()['content-type']).toBe('application/zip');
      expect(zipRes.headers()['content-disposition']).toContain('Submission-Export-submission.zip');
      expect(body.url).toMatch(/submission-[0-9a-f]{16}\.zip/);
      const entries = unzip(Buffer.from(await zipRes.body()));
      expect(Object.keys(entries).sort()).toEqual(body.files);
      const all = Object.values(entries).map((b) => b.toString('latin1')).join('\n');
      for (const secret of ['SECRET-HEADER', 'SECRET-REMARK', 'SECRET-TODO', 'SECRET-BLOCK', 'SECRET-TRAILING', 'SECRET-INTRO', 'SECRET-AUTHOR']) {
        expect(all, secret).not.toContain(secret);
      }
      const main = entries['main.tex'].toString('utf8');
      expect(main).toContain('50\\% overall.');
      expect(main).toContain('\\newcommand{\\todo}[1]');
      expect(entries['main.bbl'].toString('utf8')).toContain('TeXbook');

      // the project itself is unchanged
      expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toContain('SECRET-REMARK');
      const { files } = await (await request.get(`/api/projects/${id}/files?branch=main`)).json() as { files: Array<{ path: string }> };
      expect(files.map((f) => f.path)).toContain('notes.md');
    } finally { await cleanup(request, id); }
  });

  test('text the PDF does not show goes when the PDF is the same without it, the rest is named', async ({ page, request }) => {
    const id = await createProject(request, 'Submission Unprinted');
    try {
      await put(request, id, 'main.tex', String.raw`\documentclass{article}
\newif\ifdraftnotes
\newcommand{\ownernote}[1]{\ifdraftnotes\textbf{#1}\fi}
\newcommand{\maybe}[1]{\ifdefined\relax #1\fi}
\newenvironment{todo}{\bfseries}{}
\begin{document}
Tea is hot.\ownernote{SECRET cup} \ifdraftnotes SECRET pot\fi
\maybe{ask the cook}
\begin{todo}buy milk\end{todo}
\end{document}
`);
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      await page.getByTestId('pdf-download-menu').getByTestId('download-submission').click();
      const dialog = page.getByTestId('submission-dialog');
      await dialog.getByTestId('submission-prepare').click();
      await expect(dialog.getByTestId('submission-summary')).toContainText('2 texts the PDF does not show', { timeout: 200_000 });
      await expect(dialog.getByTestId('submission-maybe-unprinted')).toContainText('\\begin{todo} in main.tex, line 9');
      await expect(dialog.getByTestId('submission-maybe-unprinted')).toContainText('\\maybe in main.tex, line 8');
      await expect(dialog.getByTestId('submission-unprinted')).toContainText('\\ownernote in main.tex, line 7');
      await expect(dialog.getByTestId('submission-no-promise')).toBeVisible();

      const { body } = await exportZip(request, id);
      const main = unzip(Buffer.from(await (await request.get(body.url)).body()))['main.tex'].toString('utf8');
      expect(main).not.toContain('SECRET');
      expect(main).toContain('\\maybe{ask the cook}');
      expect(main).toContain('buy milk');
    } finally { await cleanup(request, id); }
  });

  test('a paper that \\includes a file in a folder is exported', async ({ request }) => {
    const id = await createProject(request, 'Submission Include');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\include{chapters/one}\n\\end{document}\n');
      await put(request, id, 'chapters/one.tex', 'Chapter one.\n');
      const { status, body } = await exportZip(request, id, { branch: 'main', flat: true });
      expect(status, JSON.stringify(body)).toBe(200);
      expect(body.files).toEqual(['main.tex', 'one.tex']);
    } finally { await cleanup(request, id); }
  });

  test('a document that does not typeset is refused with the reason', async ({ request }) => {
    const id = await createProject(request, 'Submission Broken');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\n\\undefinedmacro\n\\end{document}\n');
      const { status, body } = await exportZip(request, id);
      expect(status).toBe(422);
      expect(body.state).toBe('failed');
      expect(body.error).toMatch(/does not typeset without errors.*Undefined control sequence/);
    } finally { await cleanup(request, id); }
  });

  test('a second request while one runs joins it; another export keeps its own ZIP', async ({ request }) => {
    const id = await paper(request, 'Submission Twice');
    try {
      const first = await (await request.post(`/api/projects/${id}/submission`, { data: { branch: 'main' } })).json();
      const again = await (await request.post(`/api/projects/${id}/submission`, { data: { branch: 'main' } })).json();
      expect(again.job, 'the same export, not a second pair of typesets').toBe(first.job);
      const shrunk = await exportZip(request, id, { branch: 'main', shrinkImages: true });
      expect(shrunk.body.job, 'other options are another export').not.toBe(first.job);
      let plain = first;
      while (plain.state === 'running') {
        await new Promise((r) => setTimeout(r, 500));
        plain = await (await request.get(`/api/projects/${id}/submission/${first.job}`)).json();
      }
      expect(plain.state).toBe('done');
      expect(shrunk.body.url).not.toBe(plain.url);
      for (const done of [plain, shrunk.body]) expect((await request.get(done.url)).status(), 'each export keeps its own file').toBe(200);
      expect((await request.get(`/api/projects/${id}/submission/0123456789abcdef`)).status()).toBe(404);
    } finally { await cleanup(request, id); }
  });

  test('a read-only showcase offers no export: its write guard would refuse it', async ({ page, request }) => {
    const id = await paper(request, 'Submission Showcase');
    try {
      expect((await request.post(`/api/test/showcase/${id}`)).ok()).toBe(true);
      await openProject(page, id);
      await expect(page.getByTestId('showcase-note')).toBeVisible();
      await page.getByTestId('pdf-download').click();
      const menu = page.getByTestId('pdf-download-menu');
      await expect(menu.getByTestId('download-zip')).toBeVisible();
      await expect(menu.getByTestId('download-submission')).toHaveCount(0);
    } finally {
      await request.delete(`/api/test/showcase/${id}`);
      await cleanup(request, id);
    }
  });

  test('the PDF pane download menu opens the dialog and saves the ZIP', async ({ page, request }) => {
    const id = await paper(request, 'Submission From Pane');
    try {
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      const item = page.getByTestId('pdf-download-menu').getByTestId('download-submission');
      await expect(item).toContainText('Download for submission');
      await item.click();
      const dialog = page.getByTestId('submission-dialog');
      await expect(dialog.getByTestId('submission-removes')).toContainText('\\todo');
      await expect(dialog.getByTestId('submission-shrink')).not.toBeChecked();
      await dialog.getByTestId('submission-prepare').click();
      await expect(dialog.getByTestId('submission-summary')).toContainText(/^5 files in the ZIP, \d+ files left out/, { timeout: 200_000 });
      await expect(dialog.getByTestId('submission-pages')).toContainText('same');
      await expect(dialog.getByTestId('submission-omitted')).toContainText('notes.md');
      const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('submission-download').click()]);
      expect(download.suggestedFilename()).toBe('Submission From Pane (submission).zip');
      const entries = unzip(fs.readFileSync((await download.path())!));
      expect(Object.keys(entries)).toContain('main.bbl');
      // once the server has forgotten the export, the dialog says to prepare it again
      await page.route(`**/api/projects/${id}/submission/*`, (r) => r.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'This export is no longer known — start it again' }) }));
      await dialog.getByTestId('submission-download').click();
      await expect(dialog.getByTestId('submission-error')).toHaveText('This ZIP is no longer kept on the server. Prepare it again.');
      await expect(dialog.getByTestId('submission-prepare')).toBeEnabled();
      await page.unroute(`**/api/projects/${id}/submission/*`);
      await dialog.getByTestId('submission-cancel').click();
      await expect(dialog).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('without folders: every file at the top level, or the path that prevents it and the ZIP with folders', async ({ page, request }) => {
    const id = await paper(request, 'Submission Flat');
    try {
      await openProject(page, id);
      const dialog = page.getByTestId('submission-dialog');
      const prepare = async () => {
        await page.getByTestId('pdf-download').click();
        await page.getByTestId('pdf-download-menu').getByTestId('download-submission').click();
        await expect(dialog.getByTestId('submission-flat')).not.toBeChecked();
        await dialog.getByTestId('submission-flat').check();
        await dialog.getByTestId('submission-prepare').click();
        await expect(dialog.getByTestId('submission-result')).toBeVisible({ timeout: 200_000 });
      };
      const save = async () => {
        const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByTestId('submission-download').click()]);
        return unzip(fs.readFileSync((await download.path())!));
      };
      await prepare();
      await expect(dialog.getByTestId('submission-flat-made')).toBeVisible();
      await expect(dialog.getByTestId('submission-flat-refused')).toHaveCount(0);
      await expect(dialog.getByTestId('submission-renamed')).toContainText('sections/intro.tex is now intro.tex');
      await expect(dialog.getByTestId('submission-download')).toHaveText('Download ZIP');
      const flat = await save();
      expect(Object.keys(flat).sort()).toEqual(['intro.tex', 'main.bbl', 'main.tex', 'plot.png', 'refs.bib']);
      expect(flat['main.tex'].toString()).toContain('\\input{intro}');
      expect(flat['main.tex'].toString()).toContain('\\includegraphics[width=2cm]{plot}');
      await dialog.getByTestId('submission-cancel').click();
      expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(MAIN);

      await put(request, id, 'main.tex', MAIN.replace('{figures/plot}', '{\\pics/plot}').replace('\\begin{document}', '\\newcommand{\\pics}{figures}\n\\begin{document}'));
      await prepare();
      await expect(dialog.getByTestId('submission-flat-refused')).toContainText('This ZIP still has folders.');
      await expect(dialog.getByTestId('submission-flat-refused')).toContainText('\\pics/plot in \\includegraphics, main.tex, line 13');
      await expect(dialog.getByTestId('submission-download')).toHaveText('Download ZIP with folders');
      expect(Object.keys(await save())).toContain('figures/plot.png');
    } finally { await cleanup(request, id); }
  });

  test('long paths wrap inside the dialog on a phone, and places that may be harmless are not called wrong', async ({ page, request }) => {
    const id = await createProject(request, 'Submission Long Paths');
    try {
      const long = `${'averylongfoldername'.repeat(5)}/plot.png`;
      const place = { file: `${'chapters'.repeat(9)}/one.tex`, line: 3, command: '\\logo', path: long };
      let flat: Record<string, unknown> = { made: false, renamed: [], reason: 'Without folders the PDF is not the same.', places: [], mentions: [place] };
      await page.route(`**/api/projects/${id}/submission`, (r) => r.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({
        job: '0123456789abcdef', state: 'done', step: '', elapsedMs: 1, url: '/x', files: [long], omitted: [long], uncleaned: [long], imagesTooLarge: [], comments: 0, blocks: 0, notes: 0, imagesStripped: 0, imagesShrunk: 0, bbl: null, pagesBefore: 1, pagesAfter: 1, flat }) }));
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      await page.getByTestId('pdf-download-menu').getByTestId('download-submission').click();
      const dialog = page.getByTestId('submission-dialog');
      const prepare = async () => {
        await dialog.getByTestId('submission-prepare').click();
        await expect(dialog.getByTestId('submission-result')).toBeVisible();
        await dialog.locator('details').evaluateAll((all) => { for (const d of all) (d as HTMLDetailsElement).open = true; });
        for (const width of [390, 320]) {
          await page.setViewportSize({ width, height: 800 });
          const past = await dialog.evaluate((d) => { const right = d.getBoundingClientRect().right; return [...d.querySelectorAll('code, li')].filter((e) => [...e.getClientRects()].some((r) => r.right > right)).length; });
          expect(past, `at ${width} px`).toBe(0);
        }
      };
      await prepare();
      const refused = dialog.getByTestId('submission-flat-refused');
      await expect(refused).toContainText('One of them may be the cause');
      await expect(refused).not.toContainText('Write them out');
      await page.setViewportSize({ width: 1280, height: 800 });
      await dialog.getByTestId('submission-cancel').click();
      flat = { made: true, renamed: [{ from: long, to: 'plot.png' }] };
      await page.getByTestId('pdf-download').click();
      await page.getByTestId('pdf-download-menu').getByTestId('download-submission').click();
      await prepare();
      await expect(dialog.getByTestId('submission-renamed')).toContainText('is now plot.png');
    } finally { await cleanup(request, id); }
  });

  test('without folders: \\import, \\subfile and \\addbibresource', async ({ request }) => {
    const id = await createProject(request, 'Submission Flat Parts');
    try {
      await put(request, id, 'main.tex', String.raw`\documentclass{article}
\usepackage{import,subfiles,biblatex}
\addbibresource{refs/tea.bib}
\begin{document}
\import{parts/}{one}
\subfile{subs/two}
See \cite{leaf}.
\printbibliography
\end{document}
`);
      await put(request, id, 'parts/one.tex', 'First part. \\input{more}\\subimport{deep/}{more}\n');
      await put(request, id, 'parts/more.tex', 'More of the first.\n');
      await put(request, id, 'parts/deep/more.tex', 'More from below.\n');
      await put(request, id, 'subs/two.tex', '\\documentclass[../main]{subfiles}\n\\begin{document}\nSecond part.\n\\end{document}\n');
      await put(request, id, 'refs/tea.bib', '@book{leaf, author={Ada Leaf}, title={On Tea}, year={1999}, publisher={Kettle}}\n');
      const { status, body } = await exportZip(request, id, { branch: 'main', flat: true });
      test.skip(status === 422 && /(import|subfiles|biblatex)\.sty/.test(body.error), 'BasicTeX has no import, subfiles and biblatex');
      expect(status, JSON.stringify(body)).toBe(200);
      expect(body.flat, JSON.stringify(body.flat)).toMatchObject({ made: true });
      expect(body.files.filter((f: string) => f.includes('/'))).toEqual([]);
      expect(body.files).toHaveLength(7);
    } finally { await cleanup(request, id); }
  });

  test('a note command that stays in the ZIP is named before the download', async ({ page, request }) => {
    const id = await createProject(request, 'Submission Note Left');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\newcommand{\\todo}{TODO}\n\\begin{document}\nTea is hot.\n\\todo\n\\end{document}\n');
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      await page.getByTestId('pdf-download-menu').getByTestId('download-submission').click();
      const dialog = page.getByTestId('submission-dialog');
      await dialog.getByTestId('submission-prepare').click();
      await expect(dialog.getByTestId('submission-notes-left')).toContainText('\\todo in main.tex, line 5', { timeout: 200_000 });
    } finally { await cleanup(request, id); }
  });

  test('the Agent API hands out a signed link to the same ZIP', async ({ request }) => {
    const id = await paper(request, 'Submission Agent');
    const client = new Client({ name: 'aldine-e2e', version: '0.0.0' });
    const base = process.env.ALDINE_URL || `http://localhost:${process.env.E2E_PORT || 3100}`;
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp'}` } } }));
    try {
      const res = await client.callTool({ name: 'export_submission', arguments: { project: id } }, undefined, { timeout: 200_000 });
      const text = (res.content as Array<{ text: string }>)[0].text;
      expect(res.isError, text).toBeFalsy();
      const body = JSON.parse(text);
      expect(body.state).toBe('done');
      expect(body.url).toMatch(/^https?:\/\/.+[?&]sig=/);
      expect(body.files).toContain('main.bbl');
      expect(body.flat).toBeUndefined();
      const anon = await fetch(body.url);
      expect(anon.status).toBe(200);
      expect(Object.keys(unzip(Buffer.from(await anon.arrayBuffer()))).sort()).toEqual(body.files);

      const flat = await client.callTool({ name: 'export_submission', arguments: { project: id, flat: true } }, undefined, { timeout: 200_000 });
      const without = JSON.parse((flat.content as Array<{ text: string }>)[0].text);
      expect(without.flat).toMatchObject({ made: true });
      expect(Object.keys(unzip(Buffer.from(await (await fetch(without.url)).arrayBuffer()))).sort()).toEqual(['intro.tex', 'main.bbl', 'main.tex', 'plot.png', 'refs.bib']);
    } finally {
      await client.close();
      await cleanup(request, id);
    }
  });
});
