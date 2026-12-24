import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup, expectTypesetOk, buildZip, openSidebarTab } from './helpers';
import { unzip } from '../../server/src/unzip';

/**
 * What only a full TeX Live can show: the marked-up PDF of real papers
 * through latexdiff, and biblatex papers through biber. The words are read
 * from the finished PDFs. A compiler without the image's TeX Live (BasicTeX
 * has no latexdiff, biber, biblatex, elsarticle or IEEEtran) skips the file;
 * in CI such a compiler is a failure.
 *
 * To run it outside the image, put those tools on the compiler's PATH, their
 * packages in TEXMFHOME, and point TEXLIVE_SCHEME_FILE at a file that says
 * "medium".
 */

type Files = Record<string, string>;
type Row = { type: string; file?: string | null; line: number | null; message: string };

test.beforeEach(async ({ request }) => {
  const { texlive } = await (await request.get('/api/compiler')).json() as { texlive: { scheme: string } };
  if (process.env.CI) expect(texlive.scheme, 'CI typesets with the compiler image').toMatch(/^(medium|full)$/);
  test.skip(texlive.scheme === 'unknown', 'needs the compiler image’s TeX Live (latexdiff, biber, publisher classes)');
});

async function putAll(request: APIRequestContext, id: string, files: Files) {
  for (const [path, content] of Object.entries(files)) {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok(), path).toBeTruthy();
  }
}

/** The text of a PDF without blanks, line-end hyphens and the wave ulem draws from colons: how lines broke does not matter. */
async function pdfText(request: APIRequestContext, url: string): Promise<string> {
  const res = await request.get(url);
  expect(res.status()).toBe(200);
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await getDocument({ data: new Uint8Array(await res.body()), verbosity: 0 }).promise;
  let text = '';
  for (let n = 1; n <= doc.numPages; n++) {
    const { items } = await (await doc.getPage(n)).getTextContent();
    text += items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('') + '\n';
  }
  await doc.destroy();
  return squeeze(text.replace(/-\n/g, ''));
}
const squeeze = (s: string) => s.normalize('NFKC').replace(/[\s:]+/g, '');

function expectWords(text: string, words: string[]) {
  for (const w of words) expect.soft(text, w).toContain(squeeze(w));
}
function expectNoWords(text: string, words: string[]) {
  for (const w of words) expect.soft(text, w).not.toContain(squeeze(w));
}

/** Starts a job (changes PDF, submission) and follows it to its end. */
async function job(request: APIRequestContext, id: string, kind: 'changes-pdf' | 'submission', data: Record<string, unknown> = {}): Promise<any> {
  const res = await request.post(`/api/projects/${id}/${kind}`, { data: { branch: 'main', ...data } });
  expect(res.status(), await res.text()).toBe(202);
  let body = await res.json();
  await expect.poll(async () => {
    if (body.state === 'running') body = await (await request.get(`/api/projects/${id}/${kind}/${body.job}`)).json();
    return body.state;
  }, { timeout: 200_000, intervals: [300] }).not.toBe('running');
  expect(body.state, JSON.stringify(body)).toBe('done');
  return body;
}

async function typesetNow(request: APIRequestContext, id: string): Promise<{ ok: boolean; pdfUrl: string; errors: Row[] }> {
  const res = await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' }, timeout: 150_000 });
  return res.json();
}

/** The marked-up PDF's text for a paper that went from `before` to `after`; TeX must report no error. */
async function markedChanges(request: APIRequestContext, name: string, before: Files, after: Files, opts: { engine?: string; deleted?: string } = {}): Promise<string> {
  const id = await createProject(request, name);
  try {
    if (opts.engine) expect((await request.patch(`/api/projects/${id}`, { data: { engine: opts.engine } })).ok()).toBeTruthy();
    await putAll(request, id, before);
    const { hash } = await (await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Submission 1' } })).json() as { hash: string };
    await putAll(request, id, after);
    const done = await job(request, id, 'changes-pdf', { since: hash, ...(opts.deleted ? { deleted: opts.deleted } : {}) });
    expect.soft(done.typesetError, name).toBeNull();
    // a false alarm on a normal paper would teach people to skip the warning
    expect.soft(done.check, name).toEqual({ state: 'clean' });
    return await pdfText(request, done.url);
  } finally { await cleanup(request, id); }
}

/** An invented paper before and after its revision: several files, notes switched off, non-ASCII words. */
function tilePaper(revised: boolean, preamble: { cls: string; bib: string; front: string; end: string; cite: string }): Files {
  const v = <T,>(before: T, after: T) => (revised ? after : before);
  return {
    'main.tex': String.raw`${preamble.cls}
\usepackage{amsmath}
\usepackage{graphicx}
\usepackage{url}
${v('', '\\usepackage{booktabs}\n')}${preamble.bib}
\newif\ifnotes
\notesfalse
\newcommand{\remark}[1]{\ifnotes\textbf{#1}\fi}
\newcommand{\kiln}{${v('chamber', 'tunnel')} kiln}
\begin{document}
${preamble.front}
\input{sections/intro}
\include{sections/results}
${preamble.end}
\end{document}
`,
    'sections/intro.tex': String.raw`\section{${v('Earlier', 'Prior')} measurements}
Tiles from Görlitz crack when they dry ${v('quickly', 'unevenly')} ${'\\' + preamble.cite}{${v('brandt2015', 'okafor2021')}}.
\remark{Ask Łukasz ${v('where', 'whether')} the humidity log is.}
The naïve façade tiles move slowly through the \kiln.
${v('', '\\iffalse\n')}The mercury gauge was read by hand.
${v('', '\\fi\n')}
${v('An obsolete', 'A new')} paragraph describes the ${v('pottery wheel', 'thermocouple grid')}.
${v('', 'The readings are at \\url{https://example.org/kiln%20log}.\n')}\input{sections/scope}
`,
    'sections/scope.tex': `We study ${v('garden', 'roof')} tiles only.\n`,
    'sections/results.tex': String.raw`\section{Results}
Shrinkage follows
\begin{equation}
  s = \alpha T${v('', '^{2}')} + ${v('\\gamma', '\\beta')} \label{eq:s}
\end{equation}
as Equation~\ref{eq:s}, Table~\ref{tab:t} and Figure~\ref{fig:f} show.
\begin{table}[h]
\caption{Shrinkage per batch}\label{tab:t}
\begin{tabular}{lr}
${v('\\hline', '\\toprule')}
Batch & Percent \\
${v('\\hline', '\\midrule')}
Amber & ${v('4.1', '4.7')} \\
Cobalt & 5.9 \\
${v('\\hline\nBirch & 6.3 \\\\\n', '')}${v('\\hline', '\\bottomrule')}
\end{tabular}
\end{table}
\begin{figure}[h]
\rule{3cm}{1cm}
\caption{Moisture against elapsed ${v('minutes', 'hours')}}\label{fig:f}
\end{figure}
`,
    'refs.bib': v(
      '@article{brandt2015, author={Brandt, Jörg}, title={Rapid drying of garden tiles}, journal={Journal of Invented Ceramics}, year={2015}}\n',
      '@article{okafor2021, author={Okafor, Lena}, title={Even drying of roof tiles}, journal={Journal of Invented Ceramics}, year={2021}}\n',
    ),
  };
}
const REMOVED = ['Earlier', 'quickly', 'Brandt', 'Rapid drying of garden tiles', 'mercury gauge', 'An obsolete', 'pottery wheel', 'garden', '4.1', 'Birch', '6.3', 'minutes', 'γ'];
const ADDED = ['Prior', 'unevenly', 'Okafor', 'Even drying of roof tiles', 'thermocouple grid', 'example.org/kiln%20log', 'roof', '4.7', 'hours', 'β'];
const KEPT = ['measurements', 'Tiles from Görlitz crack', 'naïve façade', 'tunnel kiln', 'Shrinkage per batch', 'Cobalt'];
const HIDDEN = ['humidity log', '[?]', '??', 'DIFadd', 'DIFdel', 'zzAldine'];

const article = (bib: string, end: string, cite: string) => (revised: boolean) => tilePaper(revised, {
  cls: '\\documentclass[11pt]{article}\n\\usepackage[T1]{fontenc}',
  bib, end, cite,
  front: `\\title{Clay in a ${revised ? 'long' : 'round'} kiln}\\author{Zoë Müller}\\maketitle\n\\begin{abstract}We dry tiles ${revised ? 'overnight' : 'at noon'}.\\end{abstract}`,
});
const natbibPaper = article('\\usepackage{natbib}', '\\bibliographystyle{plainnat}\n\\bibliography{refs}', 'citep');
const biberPaper = article('\\usepackage[backend=biber,style=authoryear]{biblatex}\n\\addbibresource{refs.bib}', '\\printbibliography', 'parencite');

test.describe('marked changes through latexdiff', () => {
  test.setTimeout(240_000);

  test('a revised paper shows its removed and its added words, in every file and place', async ({ request }) => {
    const text = await markedChanges(request, 'Marked Article', natbibPaper(false), natbibPaper(true));
    expectWords(text, [...REMOVED, ...ADDED, ...KEPT, 'round', 'long', 'at noon', 'overnight', 'Müller']);
    expectNoWords(text, HIDDEN);
  });

  test('deleted text can be left out', async ({ request }) => {
    const text = await markedChanges(request, 'Marked Hidden', natbibPaper(false), natbibPaper(true), { deleted: 'hidden' });
    expectWords(text, [...ADDED, ...KEPT]);
    expectNoWords(text, [...REMOVED, ...HIDDEN]);
  });

  test('a biblatex paper: biber sets the removed and the added reference', async ({ request }) => {
    const text = await markedChanges(request, 'Marked Biber', biberPaper(false), biberPaper(true));
    expectWords(text, [...REMOVED, ...ADDED, ...KEPT, '(Brandt 2015)', '(Okafor 2021)']);
    expectNoWords(text, [...HIDDEN, 'brandt2015', 'okafor2021']);
  });

  test('an elsarticle paper in XeLaTeX', async ({ request }) => {
    const els = (revised: boolean) => tilePaper(revised, {
      cls: '\\documentclass[preprint,12pt]{elsarticle}', bib: '', cite: 'cite',
      front: String.raw`\begin{frontmatter}
\title{Clay in a ${revised ? 'long' : 'round'} kiln}
\author[a]{Zoë Müller}
\affiliation[a]{organization={Institute of Tiles},city={Görlitz},country={Germany}}
\begin{abstract}
We dry tiles ${revised ? 'overnight' : 'at noon'}.
\end{abstract}
\begin{keyword}
clay \sep ${revised ? 'moisture' : 'heat'}
\end{keyword}
\end{frontmatter}`,
      end: '\\bibliographystyle{elsarticle-num}\n\\bibliography{refs}',
    });
    const text = await markedChanges(request, 'Marked Elsarticle', els(false), els(true), { engine: 'xelatex' });
    expectWords(text, [...REMOVED, ...ADDED, ...KEPT, 'round', 'long', 'at noon', 'overnight', 'heat', 'moisture', 'Institute of Tiles']);
    expectNoWords(text, HIDDEN);
  });

  test('an IEEEtran paper in LuaLaTeX', async ({ request }) => {
    const ieee = (revised: boolean) => tilePaper(revised, {
      cls: '\\documentclass[conference]{IEEEtran}', bib: '\\usepackage{cite}', cite: 'cite',
      front: String.raw`\title{Clay in a ${revised ? 'long' : 'round'} kiln}
\author{\IEEEauthorblockN{Zoë Müller}\IEEEauthorblockA{Institute of Tiles, Görlitz}}
\maketitle
\begin{abstract}
We dry tiles ${revised ? 'overnight' : 'at noon'}.
\end{abstract}`,
      end: '\\bibliographystyle{IEEEtran}\n\\bibliography{refs}',
    });
    const text = await markedChanges(request, 'Marked IEEEtran', ieee(false), ieee(true), { engine: 'lualatex' });
    // section titles are in capitals
    const upper = (words: string[]) => words.filter((w) => !['Earlier', 'Prior', 'measurements', 'Shrinkage per batch'].includes(w));
    expectWords(text, [...upper(REMOVED), ...upper(ADDED), ...upper(KEPT), 'round', 'long', 'at noon', 'overnight']);
    expectNoWords(text, HIDDEN);
  });

  test('no word of a note that was switched off, whatever became of it; places it cannot judge are named', async ({ page, request }) => {
    const NOTE = 'Ask Beatrix whether';
    // each way to switch a note off: before, and what became of it
    const forms: Array<[string, string]> = [
      [`\\iffalse\n${NOTE} one.\n\\fi`, ''],
      [`Kept a. \\iffalse ${NOTE} two.\\fi`, 'Kept a.'],
      [`\\iffalse\n${NOTE} three.\n\\else\nVisible words.\n\\fi`, 'Visible words.'],
      [`\\iffalse ${NOTE} four.\n\\fi`, `\\iffalse\n${NOTE} four.\n\\fi`],
      [`\\iffalse\n${NOTE} five.\n\\fi`, `% ${NOTE} five.`],
      [`\\ifnotes ${NOTE} six.\\fi`, `Kept b.`],
      [`\\iftoggle{draft}{${NOTE} seven.}{Final words.}`, 'Final words.'],
      [`\\begin{private}\n${NOTE} eight.\n\\end{private}`, ''],
      [`\\iffalse\n\\ifstrange\n${NOTE} nine.\n\\fi\n${NOTE} ten.\n\\fi`, 'Kept c.'],
      [`\\ifinternal ${NOTE} eleven.\\else Public words.\\fi`, `\\ifinternal ${NOTE} twelve.\\else Open words.\\fi`],
      [`\\ifinternal ${NOTE} thirteen.\\fi`, `\\ifinternal ${NOTE} thirteen.\\fi`],
      ['The gauge was read twice.', `\\iffalse The gauge was read twice.\\fi`],
    ];
    const paper = (version: 0 | 1) => String.raw`\documentclass{article}
\usepackage[T1]{fontenc}
\usepackage{etoolbox,comment}
\excludecomment{private}
\newtoggle{draft}
\newif\ifnotes
\notesfalse
\newif\ifinternal
\ifdefined\InHouse\internaltrue\fi
\begin{document}
${version ? 'Second' : 'First'} version.

${forms.map((f) => f[version]).join('\n\n')}
\end{document}
`;
    const id = await createProject(request, 'Marked Notes');
    try {
      await putAll(request, id, { 'main.tex': paper(0) });
      expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Submission 1' } })).ok()).toBeTruthy();
      await putAll(request, id, { 'main.tex': paper(1) });
      await openProject(page, id);
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-panel').getByText('Submission 1').click();
      await page.getByTestId('diff-changes-pdf').click();
      await page.getByTestId('changes-typeset').click();
      await expect(page.getByTestId('changes-result')).toHaveText('The PDF is ready. Read it through before you send it.', { timeout: 200_000 });
      const lineOf = (version: 0 | 1, start: string) => paper(version).split('\n').findIndex((l) => l.startsWith(start)) + 1;
      const before = paper(0).split('\n');
      await expect(page.getByTestId('changes-unmarked').locator('li')).toHaveText([
        `\\ifinternal in main.tex, line ${lineOf(1, '\\ifinternal Ask Beatrix whether twelve')}`,
        `\\iffalse in main.tex, line ${before.indexOf('\\ifstrange')} in the earlier version`,
        `\\ifinternal in main.tex, line ${lineOf(0, '\\ifinternal Ask Beatrix whether eleven')} in the earlier version`,
      ]);
      await expect(page.getByTestId('changes-notes')).toHaveCount(0);
      await page.evaluate(() => { window.open = ((u: string) => { (window as any).__opened = u; return null; }) as typeof window.open; });
      await page.getByTestId('changes-open').click();
      await expect.poll(() => page.evaluate(() => (window as any).__opened)).toBeTruthy();
      const text = await pdfText(request, await page.evaluate(() => (window as any).__opened as string));
      expectNoWords(text, ['Beatrix', 'whether', 'zzAldine']);
      expectWords(text, ['Second', 'Kept a.', 'Visible words.', 'Final words.', 'Kept b.', 'Kept c.', 'Open words.', 'The gauge was read twice']);
    } finally { await cleanup(request, id); }
  });

  test('a note the source reading misses is named from the PDF, and a check that could not be made is told', async ({ page, request }) => {
    const paper = (body: string, cls = 'article') => String.raw`\documentclass{${cls}}
\usepackage[T1]{fontenc}
\def\later#1\until{}
\begin{document}
The kiln was heated slowly.

${body}

\end{document}
`;
    const id = await createProject(request, 'Marked Escape');
    const save = async (text: string, message: string) => {
      await putAll(request, id, { 'main.tex': text });
      expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message } })).ok()).toBeTruthy();
    };
    try {
      await save(paper('Cones melt early.', 'nosuchclass'), 'Does not typeset');
      await save(paper('Cones melt early. \\later Ask Beatrix whether the grant pays. \\until'), 'Submission 1');
      await save(paper('Cones melt late.'), 'Revision');
      await openProject(page, id);
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-panel').getByText('Submission 1').click();
      await page.getByTestId('diff-changes-pdf').click();
      await page.getByTestId('changes-typeset').click();
      await expect(page.getByTestId('changes-result')).toHaveText('The PDF is made, but it has words that neither version prints. Look at them before you open or send it.', { timeout: 200_000 });
      await expect(page.getByTestId('changes-unknown-words').locator('li')).toHaveText([/^Page 1: Ask, Beatrix, whether, grant, pays$/]);
      await page.getByTestId('changes-cancel').click();

      await page.getByTestId('history-panel').getByText('Does not typeset').click();
      await page.getByTestId('diff-changes-pdf').click();
      await page.getByTestId('changes-typeset').click();
      await expect(page.getByTestId('changes-result')).toHaveText('The PDF is made, but Aldine could not check its words.', { timeout: 200_000 });
      await expect(page.getByTestId('changes-not-checked')).toContainText('the earlier version does not typeset');
    } finally { await cleanup(request, id); }
  });
});

const NOTES_MAIN = String.raw`\documentclass{article}
\usepackage[T1]{fontenc}
\usepackage[backend=biber,style=authoryear]{biblatex}
\addbibresource{refs.bib}
\begin{document}
Glaze runs when it is hot \parencite{ivers1999}.

Closing words.
\printbibliography
\end{document}
`;
const entry = (title: string) => `@book{ivers1999,
  author = {Ivers, Zoë},
  title = {${title}},
  publisher = {Invented Press},
  year = {1999},
}
`;
const HOLM = `@book{holm2004,
  author = {Holm, Per},
  title = {Shelves},
  publisher = {Invented Press},
  year = {2004},
}
`;

test.describe('biblatex papers through biber', () => {
  test.setTimeout(240_000);

  /** The text of the page as the PDF pane shows it. */
  const shown = async (page: Page) => squeeze((await page.locator('.pdf-text').allTextContents()).join(''));

  test('typing in the .bib and citing in the text reach the PDF by themselves; a broken entry says where it is', async ({ page, request }) => {
    const id = await createProject(request, 'Biber As You Type');
    try {
      await putAll(request, id, { 'main.tex': NOTES_MAIN, 'refs.bib': `${entry('Kiln notes')}${HOLM}` });
      await openProject(page, id);
      await expectTypesetOk(page);
      await expect.poll(() => shown(page), { timeout: 30_000 }).toContain(squeeze('(Ivers 1999)'));
      expect(await shown(page)).toContain(squeeze('Kiln notes'));

      await page.getByTestId('file-refs.bib').click();
      await expect(page.getByTestId('active-file')).toHaveText('refs.bib');
      await page.locator('.cm-line', { hasText: 'Kiln notes' }).click();
      await page.keyboard.press('End');
      for (let n = 0; n < '{Kiln notes},'.length; n++) await page.keyboard.press('Shift+ArrowLeft');
      await page.keyboard.insertText('{Glaze diary},');
      await expect.poll(() => shown(page), { timeout: 60_000 }).toContain(squeeze('Glaze diary'));
      expect(await shown(page), 'the old title is gone').not.toContain(squeeze('Kiln notes'));

      await page.getByTestId('file-main.tex').click();
      await expect(page.getByTestId('active-file')).toHaveText('main.tex');
      await page.locator('.cm-line', { hasText: 'Closing words.' }).click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' Seen before \\parencite{holm2004}.');
      await expect.poll(() => shown(page), { timeout: 60_000 }).toContain(squeeze('Seen before (Holm 2004)'));
      expect(await shown(page)).toContain(squeeze('Holm, Per (2004). Shelves.'));

      // the comma after the title is gone: biber stops at the line below it
      await page.getByTestId('file-refs.bib').click();
      await expect(page.getByTestId('active-file')).toHaveText('refs.bib');
      await page.locator('.cm-line', { hasText: 'Glaze diary' }).click();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
      await expect(page.getByTestId('pdf-status')).toContainText('1 error', { timeout: 60_000 });
      await page.getByTestId('errors-toggle').click(); // folded while typing
      const row = page.getByTestId('errors-panel').locator('.errors__row', { hasText: 'syntax error' });
      await expect(row).toContainText('found "publisher"');
      await expect(row).toContainText('refs.bib:4');
      await expect(row).not.toContainText('utf8');

      await page.locator('.cm-line', { hasText: 'Glaze diary' }).click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(',');
      await expect(row).toHaveCount(0, { timeout: 60_000 });
      await expect.poll(() => shown(page), { timeout: 60_000 }).toContain(squeeze('(Ivers 1999)'));
    } finally { await cleanup(request, id); }
  });

  test('a broken entry in a folder is reported with its file and line', async ({ request }) => {
    const id = await createProject(request, 'Biber Broken');
    try {
      await putAll(request, id, {
        'main.tex': NOTES_MAIN.replace('{refs.bib}', '{bib/refs.bib}'),
        'bib/refs.bib': `${HOLM}${entry('Kiln notes').replace('{Kiln notes},', '{Kiln notes}')}`,
      });
      const r = await typesetNow(request, id);
      expect(r.ok).toBe(false);
      const errors = r.errors.filter((e) => e.type === 'error');
      expect(errors.map((e) => [e.file, e.line])).toEqual([['bib/refs.bib', 10]]);
      expect(errors[0].message).toMatch(/^Biber: syntax error: found "publisher"/);
    } finally { await cleanup(request, id); }
  });

  test('several first typesets at once each get their own bibliography', async ({ request }) => {
    const titles = ['Amber', 'Birch', 'Cobalt'].map((t) => `${t} notes`);
    const ids = await Promise.all(titles.map((t) => createProject(request, `Biber ${t}`)));
    try {
      await Promise.all(ids.map((id, n) => putAll(request, id, { 'main.tex': NOTES_MAIN, 'refs.bib': entry(titles[n]) })));
      const runs = await Promise.all(ids.map((id) => typesetNow(request, id)));
      for (const [n, r] of runs.entries()) {
        expect(r.ok, JSON.stringify(r.errors)).toBe(true);
        const text = await pdfText(request, r.pdfUrl);
        expectWords(text, ['(Ivers 1999)', titles[n]]);
        expectNoWords(text, titles.filter((t) => t !== titles[n]));
      }
    } finally { await Promise.all(ids.map((id) => cleanup(request, id))); }
  });

  test('the submission ZIP holds the .bbl, and typesets unpacked, also where biber cannot run', async ({ request }) => {
    const id = await createProject(request, 'Biber Submission');
    const copies: string[] = [];
    try {
      await putAll(request, id, { 'main.tex': NOTES_MAIN, 'refs.bib': entry('Kiln notes') });
      const done = await job(request, id, 'submission');
      expect(done.files).toEqual(['main.bbl', 'main.tex', 'refs.bib']);
      expect(done.pagesAfter).toBe(done.pagesBefore);
      const zip = Buffer.from(await (await request.get(done.url)).body());
      const files = unzip(zip);
      expect(files['main.bbl'].toString('utf8')).toContain('Kiln notes');

      const unpacked = async (name: string, bytes: Buffer) => {
        const res = await request.post('/api/projects/import', { data: { name, zipBase64: bytes.toString('base64') } });
        expect(res.ok(), await res.text()).toBeTruthy();
        const copy = (await res.json()).id as string;
        copies.push(copy);
        const r = await typesetNow(request, copy);
        expect(r.ok, JSON.stringify(r.errors)).toBe(true);
        expectWords(await pdfText(request, r.pdfUrl), ['(Ivers 1999)', 'Kiln notes', 'Invented Press']);
      };
      await unpacked('Biber Unpacked', zip);
      // arXiv does not run biber: without the .bib the .bbl alone has to do
      const { 'refs.bib': _bib, ...bblOnly } = files;
      await unpacked('Biber Unpacked Bbl', buildZip(bblOnly));
    } finally { for (const p of [id, ...copies]) await cleanup(request, p); }
  });
});
