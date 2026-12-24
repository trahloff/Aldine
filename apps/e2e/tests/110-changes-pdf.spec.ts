import { test, expect } from '../fixtures';
import type { APIRequestContext } from '@playwright/test';
import { createProject, openProject, cleanup, openSidebarTab } from './helpers';

/**
 * #544: "Typeset changes since this version". From a version in History,
 * latexdiff marks up what changed since then, across the files the main
 * document includes, and the result is typeset as a separate PDF. The
 * project and its history are not touched.
 */

async function put(request: APIRequestContext, id: string, path: string, content: string) {
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
}

const MAIN = (word: string) => String.raw`\documentclass{article}
\begin{document}
The ${word} sat on the mat.
\input{sections/intro}
\end{document}
`;

/** A project with a named version "Submission 1", then edits since it. */
async function resubmission(request: APIRequestContext, name: string): Promise<{ id: string; since: string }> {
  const id = await createProject(request, name);
  await put(request, id, 'main.tex', MAIN('cat'));
  await put(request, id, 'sections/intro.tex', 'An old introduction.\n');
  const res = await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Submission 1' } });
  const { hash } = await res.json() as { hash: string };
  expect(hash).toMatch(/^[0-9a-f]{40}$/);
  await put(request, id, 'main.tex', MAIN('dog'));
  await put(request, id, 'sections/intro.tex', 'A new and longer introduction.\n');
  return { id, since: hash };
}

/** Starts a changes PDF and follows it to the end, as the dialog does. */
async function changesPdf(request: APIRequestContext, id: string, data: Record<string, unknown>): Promise<{ status: number; body: any }> {
  const res = await request.post(`/api/projects/${id}/changes-pdf`, { data: { branch: 'main', ...data } });
  if (res.status() !== 202) return { status: res.status(), body: await res.json() };
  let body = await res.json();
  const end = Date.now() + 200_000;
  while (body.state === 'running' && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 500));
    const poll = await request.get(`/api/projects/${id}/changes-pdf/${body.job}`);
    body = await poll.json();
    if (body.state !== 'running') return { status: poll.status(), body };
  }
  return { status: 200, body };
}

test.describe('typeset changes since a version', () => {
  test.setTimeout(240_000);

  test('History typesets a marked-up PDF of the changes since a version', async ({ page, request }) => {
    const { id } = await resubmission(request, 'Changes PDF');
    try {
      await openProject(page, id);
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-panel').getByText('Submission 1').click();
      await page.getByTestId('diff-changes-pdf').click();
      await expect(page.getByTestId('changes-dialog')).toContainText('Submission 1');
      await page.getByTestId('changes-added-bold').check();
      await page.getByTestId('changes-typeset').click();
      await expect(page.getByTestId('changes-result')).toHaveText('The PDF is ready. Read it through before you send it.', { timeout: 200_000 });

      // headless Chromium has no PDF viewer for the new tab: take the link it is given
      await page.evaluate(() => { (window as any).__opened = []; window.open = ((u: string) => { (window as any).__opened.push(u); return null; }) as typeof window.open; });
      await page.getByTestId('changes-open').click();
      await expect.poll(() => page.evaluate(() => (window as any).__opened.length)).toBe(1);
      const url = await page.evaluate(() => (window as any).__opened[0] as string);
      expect(url).toMatch(/\.aldine-out%2Fchanges-[0-9a-f]{16}\.pdf/);
      const pdf = await request.get(url);
      expect(pdf.status()).toBe(200);
      expect(pdf.headers()['content-type']).toBe('application/pdf');
      expect(pdf.headers()['content-disposition']).toContain('inline; filename="Changes-PDF-changes.pdf"');
      expect((await pdf.body()).subarray(0, 5).toString('latin1')).toBe('%PDF-');

      // the project is as it was: no marked-up file, the same text
      const { files } = await (await request.get(`/api/projects/${id}/files?branch=main`)).json() as { files: Array<{ path: string }> };
      expect(files.map((f) => f.path).filter((p) => /changes/.test(p))).toEqual([]);
      expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(MAIN('dog'));
    } finally { await cleanup(request, id); }
  });

  test('both styles typeset, and a request it cannot serve says why', async ({ request }) => {
    const { id, since } = await resubmission(request, 'Changes PDF Styles');
    try {
      const done = await changesPdf(request, id, { since, added: 'underline', deleted: 'hidden' });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      expect(done.body.state).toBe('done');
      expect(done.body.typesetError).toBeNull();

      expect((await changesPdf(request, id, { since, added: 'italic' })).status).toBe(400);
      expect((await changesPdf(request, id, { since: since.slice(0, 7) })).status).toBe(400);

      const foreign = await changesPdf(request, id, { since: 'f'.repeat(40) });
      expect(foreign.status).toBe(422);
      expect(foreign.body.error).toContain('not in this branch’s history');

      // the main document did not exist in the project's first version
      await put(request, id, 'paper.tex', MAIN('owl'));
      expect((await request.patch(`/api/projects/${id}`, { data: { rootFile: 'paper.tex' } })).ok()).toBeTruthy();
      const missing = await changesPdf(request, id, { since });
      expect(missing.status).toBe(422);
      expect(missing.body.error).toContain('paper.tex did not exist in that version');
    } finally { await cleanup(request, id); }
  });
});
