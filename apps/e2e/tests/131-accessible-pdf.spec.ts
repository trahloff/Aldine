import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { APIRequestContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '../fixtures';
import { cleanup, createProject, openProject } from './helpers';

/**
 * "Download accessible PDF" (aldine.experimental.accessiblePdf): the dialog
 * says what is open and writes figure descriptions into the source. The
 * report comes from here, in the shape of apps/compiler/access/README.md;
 * the last test asks the compiler this runs against, if it can make one.
 * Viewers and guests: auth-tests/accessible-pdf.spec.ts.
 */
const FLAG = 'aldine.experimental.accessiblePdf';
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const MAIN = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\begin{figure}
\includegraphics[width=2cm]{speed}
\caption{Speed over time}
\end{figure}
\input{part}
\end{document}
`;
const PART = '\\includegraphics{logo}\n\\begin{tabular}{l}a\\end{tabular}\n';

async function paper(request: APIRequestContext, name: string): Promise<string> {
  const id = await createProject(request, name);
  const put = async (path: string, content: string, encoding?: string) =>
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content, ...(encoding ? { encoding } : {}) } })).ok()).toBeTruthy();
  await put('main.tex', MAIN);
  await put('part.tex', PART);
  await put('speed.png', PIXEL, 'base64');
  await put('logo.png', PIXEL, 'base64');
  return id;
}
const read = async (request: APIRequestContext, id: string, path: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=${path}`)).text();

const speed = { file: 'main.tex', line: 5, nth: 1, source: '\\includegraphics[width=2cm]{speed}', page: 1, kind: 'includegraphics', graphic: 'speed', label: 'Figure 1', part: 1, parts: 1, caption: 'Speed over time' };
const logo = { file: 'part.tex', line: 1, nth: 1, source: '\\includegraphics{logo}', page: 1, kind: 'includegraphics', graphic: 'logo', label: null, part: 1, parts: 1, caption: null };
const report = (r: Record<string, unknown> = {}) => ({
  passed: false, title: null, language: { tag: 'en-US', from: 'default' }, pages: { total: 1, equal: 1, standIn: [], different: [] },
  figures: [], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null, ...r,
});

/** Answers the app's requests for an accessible PDF: each one made has the next of `reports`. */
async function answers(page: Page, id: string, reports: Array<{ url?: string | null; web?: string | null; report: unknown; older?: boolean }>) {
  let made = 0;
  await page.route(`**/api/projects/${id}/accessible`, (route) => { made++; return route.fulfill({ status: 202, json: { job: `j${made}`, state: 'running', step: 'Typesetting a copy', elapsedMs: 0 } }); });
  await page.route(`**/api/projects/${id}/accessible/*`, (route) => {
    const { url = `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, web = null, report: r, older = false } = reports[Math.min(made, reports.length) - 1];
    return route.fulfill({ json: { job: `j${made}`, state: 'done', step: '', elapsedMs: 1, url, web, report: r, older } });
  });
  await page.route(`**/api/projects/${id}/output/exists**`, (route) => route.fulfill({ json: { exists: true } }));
  return () => made;
}
async function openDialog(page: Page) {
  await page.getByTestId('pdf-download').click();
  await page.getByTestId('download-accessible').click();
  const dialog = page.getByRole('dialog', { name: 'Download accessible PDF' });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe('accessible PDF', () => {
  let id = '';
  test.afterEach(async ({ request }) => { if (id) await cleanup(request, id); id = ''; });

  test('is off until switched on in the command palette', async ({ page, request }) => {
    id = await paper(request, 'Accessible off');
    await openProject(page, id);
    await page.getByTestId('pdf-download').click();
    await expect(page.getByTestId('download-pdf')).toBeVisible();
    await expect(page.getByTestId('download-accessible')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Enable experimental accessible');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate((f) => localStorage.getItem(f), FLAG).catch(() => null)).toBe('1');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await page.getByTestId('pdf-download').click();
    await expect(page.getByTestId('download-accessible')).toBeVisible();
  });

  test('asks once about a command that draws, and takes a description out again', async ({ page, request }) => {
    id = await paper(request, 'Accessible commands');
    const defined = '\\newcommand{\\wire}{\\tikz{\\draw (0,0)--(1,0);}}';
    const macros = `% macros\n${defined}\n`;
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'macros.tex', content: macros } })).ok()).toBeTruthy();
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const wire = { file: 'macros.tex', line: 2, nth: 1, source: defined, page: 1, kind: 'drawing', graphic: null, label: null, part: 1, parts: 1, caption: null, command: 'wire', times: 40, inFormula: true };
    await answers(page, id, [{ report: report({ figures: [wire] }) }]);
    await openProject(page, id);
    await openDialog(page);
    const item = page.getByTestId('accessible-figure');
    await expect(item.getByRole('heading')).toHaveText('\\wire, drawn 40 times');
    // a sign in a formula is no decoration
    await expect(item.getByTestId('accessible-decorative')).toHaveCount(0);
    await item.getByTestId('accessible-words').fill('a wire');
    await item.getByTestId('accessible-add').click();
    await expect(item.getByTestId('accessible-done')).toHaveText('Description added to the source.');
    await expect.poll(() => read(request, id, 'macros.tex')).toBe(macros.replace(defined, `% !alt = a wire\n${defined}`));
    await item.getByTestId('accessible-change').click();
    await expect(item.getByTestId('accessible-words')).toHaveValue('a wire');
    await item.getByTestId('accessible-words').fill('a wire with a dot');
    await item.getByTestId('accessible-add').click();
    await expect.poll(() => read(request, id, 'macros.tex')).toBe(macros.replace(defined, `% !alt = a wire with a dot\n${defined}`));
    await item.getByTestId('accessible-change').click();
    await item.getByTestId('accessible-words').fill('');
    await item.getByTestId('accessible-add').click();
    await expect.poll(() => read(request, id, 'macros.tex')).toBe(macros);
    await expect(item).toHaveAttribute('data-state', 'open');
    await expect(item.getByTestId('accessible-words')).toBeFocused();
  });

  test('lists what is open and writes descriptions into the source', async ({ page, request }) => {
    id = await paper(request, 'Accessible figures');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const made = await answers(page, id, [
      { report: report({ figures: [speed, logo], notes: [{ kind: 'table', text: 'No header row was recognised', file: 'part.tex', line: 2, page: 1 }] }) },
      { report: report({ passed: true, described: 1, decorative: 1 }) },
    ]);
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    await expect(status).toContainText('2 figures have no description and 1 other thing needs a look');
    await expect(page.getByTestId('accessible-people')).toHaveText('This automatic check does not replace a test by someone who uses a screen reader.');
    const items = page.getByTestId('accessible-figure');
    await expect(items).toHaveCount(2);
    await expect(items.first()).toContainText('Speed over time');
    await expect(items.first().getByTestId('accessible-thumb')).toBeVisible();
    const picture = page.getByRole('button', { name: 'Larger picture of Figure 1' });
    const width = async () => (await picture.boundingBox())!.width;
    const small = await width();
    await picture.click();
    await expect.poll(width).toBeGreaterThan(small * 3);
    await expect(picture).toHaveAttribute('aria-expanded', 'true');
    await expect(items.first().getByTestId('accessible-add')).toBeInViewport();
    await picture.click();
    await expect.poll(width).toBe(small);

    // nothing is written without words
    await items.first().getByTestId('accessible-add').click();
    await expect(items.first().getByRole('textbox')).toBeFocused();
    await expect(items.first().getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
      expect(axe.violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }

    await page.getByRole('textbox', { name: 'Description of Figure 1' }).fill('Speed rises by 50 % & stays.');
    await page.getByRole('button', { name: 'Add description of Figure 1' }).click();
    await expect(items.first().getByTestId('accessible-done')).toHaveText('Description added to the source.');
    await expect(page.getByRole('textbox', { name: 'Description of logo' })).toBeFocused();
    await expect(status).toContainText('1 figure is done in the source');
    await expect(page.getByTestId('accessible-count')).toHaveText('1 of 2 done');
    // in a file that was not open
    await items.nth(1).getByTestId('accessible-decorative').click();
    await expect(items.nth(1).getByTestId('accessible-done')).toHaveText('Marked as decoration in the source.');
    await expect(items.nth(1).getByRole('heading')).toBeFocused();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(MAIN.replace('[width=2cm]', '[alt={Speed rises by 50 \\% \\& stays.}, width=2cm]'));
    await expect.poll(() => read(request, id, 'part.tex')).toBe(PART.replace('{logo}', '[alt={}]{logo}'));

    await page.getByTestId('accessible-again').click();
    await expect(status).toHaveText('The accessible PDF is ready. There is nothing left for you to do.');
    expect(made()).toBe(2);
    await expect(page.getByTestId('accessible-figures')).toHaveCount(0);

    // an ordinary edit: undo takes it back
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => read(request, id, 'part.tex')).toBe(PART);
  });

  test('asks once about a figure with several pictures, and for each of them on request', async ({ page, request }) => {
    id = await paper(request, 'Accessible figure of several pictures');
    const one = '\\begin{figure}[t]\n\\includegraphics{speed}\n\\includegraphics{logo}\n\\end{figure}\n';
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'part.tex', content: one.repeat(2) } });
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const picture = (n: number, part: number) => ({ file: 'part.tex', line: (n - 1) * 4 + 1 + part, nth: 1, source: part === 1 ? '\\includegraphics{speed}' : '\\includegraphics{logo}', twin: { nth: n, of: 2 }, page: 1, kind: 'includegraphics', graphic: part === 1 ? 'speed' : 'logo', label: `Figure ${n}`, part, parts: 2, caption: null, group: n });
    const group = (n: number) => ({ group: n, file: 'part.tex', line: (n - 1) * 4 + 1, page: 1, label: `Figure ${n}`, caption: null, parts: 2, source: '\\begin{figure}[t]', twin: { nth: n, of: 2 } });
    await answers(page, id, [{ report: report({ figures: [picture(1, 1), picture(1, 2), picture(2, 1), picture(2, 2)], groups: [group(1), group(2)] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('2 figures have no description');
    const items = page.getByTestId('accessible-figure');
    await expect(items).toHaveCount(2);
    await expect(items.first().getByRole('heading')).toHaveText('Figure 1, 2 pictures');
    await expect(items.first().getByTestId('accessible-thumb')).toHaveCount(2);
    await expect(items.first().getByTestId('accessible-decorative')).toHaveCount(0);
    await page.getByRole('button', { name: 'Larger picture of Figure 1, picture 2 of 2' }).click();
    await expect(page.getByRole('button', { name: 'Larger picture of Figure 1, picture 2 of 2' })).toHaveAttribute('aria-expanded', 'true');
    await page.getByRole('button', { name: 'Larger picture of Figure 1, picture 2 of 2' }).click();

    // the second first: the line above moves, and the words still go to the right figure
    await items.nth(1).getByTestId('accessible-words').fill('Two plots');
    await items.nth(1).getByTestId('accessible-add').click();
    await expect.poll(() => read(request, id, 'part.tex')).toBe(`${one}% !alt figure = Two plots\n${one}`);

    await page.getByRole('button', { name: 'Describe each picture of Figure 1, 2 pictures' }).click();
    await expect(items).toHaveCount(3);
    await expect(items.first().getByRole('heading')).toHaveText('Figure 1, picture 1 of 2');
    await expect(items.first().getByRole('heading')).toBeFocused();
    await expect(items.nth(2)).toHaveAttribute('data-state', 'described');
    await page.getByTestId('accessible-together').click();
    await expect(items).toHaveCount(2);
    await expect(items.first().getByRole('heading')).toBeFocused();
    const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);

    await page.getByTestId('accessible-apart').click();
    await items.nth(1).getByTestId('accessible-words').fill('A sign');
    await items.nth(1).getByTestId('accessible-add').click();
    await expect.poll(() => read(request, id, 'part.tex')).toBe(`${one.replace('{logo}', '[alt={A sign}]{logo}')}% !alt figure = Two plots\n${one}`);
  });

  test('says of everything it found what to do, in a sentence and with its line', async ({ page, request }) => {
    id = await paper(request, 'Accessible notes');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const at = { file: 'main.tex', line: 6, page: 1 };
    const nowhere = { file: null, line: null, page: null };
    const notes = [
      { ...at, page: null, kind: 'errors', text: 'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence (main.tex, line 6)' },
      { ...nowhere, kind: 'sources', text: 'One source that is cited is not in the list, so the page shows a question mark for it. BibTeX could not find refs.bib. Add it to the project' },
      { ...nowhere, kind: 'slides', text: 'These are slides. This is made for papers: titles are read behind what they stand over, and more may be in a wrong order' },
      { ...nowhere, kind: 'language', text: 'The PDF says it is in American English, because the source does not name a language. If that is wrong, load babel with the language of the paper' },
      { ...at, kind: 'order', text: '"Draft" is read in another place than the page has it' },
      { ...at, kind: 'drawing', text: '3 drawings in the text or in formulas have no words: a screen reader says at most their letters' },
      { ...at, kind: 'copied', text: 'A drawing is kept in a box and shown by \\copy or \\box, so a screen reader may miss it there or say it at another place. Show the box by \\usebox' },
      { ...at, kind: 'advice', text: 'The caption of Table 1 says that bold marks the best values. A listener does not hear that: say it in the text, or mark them with a sign' },
      { ...nowhere, page: 3, kind: 'unsure', text: 'A picture was not found in the second typeset, so no tag tells of it' },
    ];
    await answers(page, id, [{ report: report({ notes, named: [{ text: 'ORCID', times: 2 }] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('not ready yet: 9 things need a look');
    await expect(page.getByTestId('accessible-others').getByRole('listitem')).toHaveText([
      'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence. Correct it, then make the PDF again. main.tex, line 6',
      `${notes[1].text}. `,
      `${notes[2].text}. Listen to the PDF before you share it. Beamer slides also typeset as a paper, with the package beamerarticle, and that works better here. `,
      `${notes[3].text}. `,
      `${notes[4].text}. Check that it makes sense there. If not, move the command that prints it to where it should be read. main.tex, line 6, page 1`,
      `${notes[5].text}. If one says something the words around it do not, say it in the text. main.tex, line 6, page 1`,
      `${notes[6].text}. main.tex, line 6, page 1`,
      `${notes[7].text}. main.tex, line 6, page 1`,
      `${notes[8].text}. That is a fault in Aldine, not in your source. Read this place in the PDF before you share it. Page 3`,
    ]);
    await expect(page.getByTestId('accessible-known')).toContainText('2 small pictures are read as “ORCID”.');
    await page.getByRole('button', { name: 'Go to main.tex, line 6', exact: true }).click();
    await expect(page.locator('.cm-activeLine')).toContainText('\\caption{Speed over time}');
  });

  test('goes to a figure’s line and back, with the words kept', async ({ page, request }) => {
    id = await paper(request, 'Accessible jump');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    // three lines below the report's: someone wrote above it
    const made = await answers(page, id, [{ report: report({ figures: [{ ...speed, line: 2 }] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await page.getByTestId('accessible-words').fill('A curve');
    await page.getByTestId('accessible-jump').click();
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);
    await expect(page.locator('.cm-activeLine')).toContainText('\\includegraphics[width=2cm]{speed}');
    await page.getByTestId('accessible-back').click();
    await expect(page.getByTestId('accessible-words')).toHaveValue('A curve');
    expect(made()).toBe(1);
  });

  test('works by keyboard alone', async ({ page, request }) => {
    id = await paper(request, 'Accessible keys');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ report: report({ figures: [speed] }) }]);
    await openProject(page, id);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Download accessible PDF');
    await page.keyboard.press('Enter');
    const words = page.getByTestId('accessible-words');
    await expect(words).toBeVisible();
    for (let i = 0; i < 6 && !(await words.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
    await expect(words).toBeFocused();
    await page.keyboard.type('A curve');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('accessible-done')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);
    await expect.poll(() => read(request, id, 'main.tex')).toContain('[alt={A curve}, width=2cm]');
  });

  test('takes descriptions of drawings and of pictures an own command puts in', async ({ page, request }) => {
    id = await paper(request, 'Accessible drawings');
    const text = MAIN.replace('\\begin{document}', '\\usepackage{tikz}\n\\newcommand{\\pair}[2]{\\includegraphics{#1}\\includegraphics{#2}}\n\\begin{document}')
      .replace('\\input{part}', '\\begin{tikzpicture}[scale=2]\n\\draw(0,0)--(1,1);\n\\end{tikzpicture}\n\\pair{speed}{logo}');
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: text } })).ok()).toBeTruthy();
    const line = (s: string) => text.split('\n').indexOf(s) + 1;
    const [tikz, pair] = ['\\begin{tikzpicture}[scale=2]', '\\pair{speed}{logo}'];
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ report: report({ figures: [
      { ...speed, line: line(tikz), source: tikz, kind: 'drawing', graphic: null, label: 'Figure 2', caption: null },
      { ...speed, line: line(pair), source: pair, label: 'Figure 3', part: 1, parts: 2, caption: 'Two' },
      { ...speed, line: line(pair), source: pair, nth: 2, graphic: 'logo', label: 'Figure 3', part: 2, parts: 2, caption: 'Two' },
    ] }) }]);
    await openProject(page, id);
    await openDialog(page);
    for (const [name, words] of [['Figure 2', 'A 50 % line'], ['Figure 3, picture 2 of 2', 'A mark, 50 %']]) {
      await page.getByRole('textbox', { name: `Description of ${name}` }).fill(words);
      await page.getByRole('button', { name: `Add description of ${name}` }).click();
    }
    await page.getByRole('button', { name: 'Only decoration: Figure 3, picture 1 of 2' }).click();
    await expect(page.getByTestId('accessible-done')).toHaveCount(3);
    await expect.poll(() => read(request, id, 'main.tex')).toBe(text
      .replace('[scale=2]', '[alt/.try={A 50 \\% line}, scale=2]')
      .replace(`\n${pair}`, `\n% !alt 2 = A mark, 50 %\n% !alt =\n${pair}`));
  });

  test('keeps every button in reach on a phone', async ({ page, request }) => {
    id = await paper(request, 'Accessible phone');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ web: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.html`, report: report({ figures: [speed, logo] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await page.getByTestId('accessible-words').first().fill('A curve');
    await page.getByTestId('accessible-add').first().click();
    await expect(page.getByTestId('accessible-count')).toHaveText('1 of 2 done');
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 700 });
      for (const b of ['close', 'again', 'download-web', 'download']) {
        const button = page.getByTestId(`accessible-${b}`);
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await button.boundingBox())!.x, `${b} at ${width}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('says that the project has changed since the PDF was made', async ({ page, request }) => {
    id = await paper(request, 'Accessible older');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ report: report({ passed: true }), older: true }, { report: report({ passed: true }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-older')).toContainText('The project has changed since this PDF was made.');
    await page.getByTestId('accessible-again').click();
    await expect(page.getByTestId('accessible-status')).toContainText('The accessible PDF is ready.');
    await expect(page.getByTestId('accessible-older')).toHaveCount(0);
    // this one came without a web page
    await expect(page.getByTestId('accessible-download')).toBeVisible();
    await expect(page.getByTestId('accessible-download-web')).toHaveCount(0);
  });

  test('waits for its turn while other typesets run', async ({ page, request }) => {
    id = await paper(request, 'Accessible turn');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ report: report({ passed: true }) }]);
    let asked = 0;
    await page.route(`**/api/projects/${id}/accessible`, (route) => (asked++ ? route.fallback() : route.fulfill({ status: 429, json: { error: 'Too many typesets in flight' } })));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('Waiting for your other typesets.');
    await expect(page.getByTestId('accessible-status')).toContainText('The accessible PDF is ready.');
    await expect(page.getByTestId('accessible-error')).toHaveCount(0);
  });

  test('waits in line, says when its turn has come, and gives its place up on Cancel', async ({ page, request }) => {
    id = await paper(request, 'Accessible line');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const left: string[] = [];
    let phase: 'line' | 'cut' | 'begun' | 'done' = 'line';
    const line = { job: 'j1', state: 'running', waiting: true, step: 'Waiting for another accessible PDF on this server', elapsedMs: 5000 };
    await page.route(`**/api/projects/${id}/accessible`, (route) => route.fulfill({ status: 202, json: line }));
    await page.route(`**/api/projects/${id}/accessible/*`, (route) => (phase === 'cut' ? route.abort() : route.fulfill({ json: {
      line, begun: { ...line, waiting: undefined, step: 'Typesetting a copy and marking its parts' },
      done: { job: 'j1', state: 'done', step: '', elapsedMs: 1, url: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, web: null, report: report({ passed: true }), older: false },
    }[phase] })));
    await page.route(`**/api/projects/${id}/accessible/*/leave`, (route) => { left.push(new URL(route.request().url()).pathname.split('/').at(-2)!); return route.fulfill({ json: { ok: true } }); });
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    await expect(status).toHaveText('Waiting for another accessible PDF on this server. 5 s');
    await expect(page.getByTestId('accessible-waiting')).toHaveText('Cancel gives up your place in line.');
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveAccessibleDescription('Cancel gives up your place in line.');
    expect((await new AxeBuilder({ page }).include('.modal--access').analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => left).toEqual(['j1']);

    await openDialog(page);
    await expect(page.getByTestId('accessible-waiting')).toBeVisible();
    phase = 'cut';
    await page.waitForEvent('requestfailed', (r) => r.url().endsWith('/accessible/j1'));
    phase = 'begun';
    await expect(status).toContainText('Typesetting a copy and marking its parts. This can take a few times as long as a typeset.');
    await expect(page.getByTestId('accessible-waiting')).toHaveCount(0);
    await expect(page.getByTestId('accessible-begun')).toHaveText('It has begun, so the server finishes it even if you cancel.');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);

    phase = 'line';
    await openDialog(page);
    await expect(page.getByTestId('accessible-waiting')).toBeVisible();
    phase = 'done';
    await expect(status).toContainText('The accessible PDF is ready.');
    await expect(page.getByTestId('accessible-begun')).toHaveCount(0);
    await page.getByTestId('accessible-close').click();
    // one that had begun is not taken back
    expect(left).toEqual(['j1']);
  });

  test('says that another one is being made, and tries again', async ({ page, request }) => {
    id = await paper(request, 'Accessible busy');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    const made = await answers(page, id, [{ report: report({ passed: true }) }]);
    const busy = 'Another accessible PDF is being made on this server. Try again in a minute.';
    await page.route(`**/api/projects/${id}/accessible/*`, (route) => (made() > 1 ? route.fallback() : route.fulfill({ status: 503, json: { job: 'j1', state: 'failed', step: '', elapsedMs: 1, error: busy } })));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-error')).toHaveText(busy);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('accessible-status')).toContainText('The accessible PDF is ready.');
    await expect(page.getByTestId('accessible-error')).toHaveCount(0);
  });

  test('offers no PDF whose pages would look different', async ({ page, request }) => {
    id = await paper(request, 'Accessible changed');
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await answers(page, id, [{ url: null, report: report({ pages: { total: 9, equal: 8, standIn: [], different: [3] } }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('page 3 would not look like your usual PDF');
    await expect(page.getByTestId('accessible-download')).toHaveCount(0);
  });

  test('a described figure is gone from the next report', async ({ page, request }, testInfo) => {
    test.setTimeout(400_000);
    id = await paper(request, 'Accessible for real');
    const start = await request.post(`/api/projects/${id}/accessible`, { data: { branch: 'main' } });
    expect(start.status(), await start.text()).toBe(202);
    const { job } = await start.json();
    let last = await request.get(`/api/projects/${id}/accessible/${job}`);
    while ((await last.json()).state === 'running') { await new Promise((r) => setTimeout(r, 500)); last = await request.get(`/api/projects/${id}/accessible/${job}`); }
    test.skip(last.status() === 501, 'this compiler makes no accessible PDFs');
    expect(last.status(), await last.text()).toBe(200);

    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await openProject(page, id);
    await openDialog(page);
    const figure = page.getByTestId('accessible-figure').filter({ hasText: 'Speed over time' });
    await expect(figure).toBeVisible({ timeout: 180_000 });
    await figure.getByTestId('accessible-words').fill('Speed rises');
    await figure.getByTestId('accessible-add').click();
    await expect(figure.getByTestId('accessible-done')).toBeVisible();
    await page.getByTestId('accessible-again').click();
    await expect(page.getByTestId('accessible-download')).toBeVisible({ timeout: 180_000 });
    await expect(figure).toHaveCount(0);
    const download = page.waitForEvent('download');
    await page.getByTestId('accessible-download').click();
    expect((await download).suggestedFilename()).toBe('Accessible for real (accessible).pdf');

    // the web page of the same run, opened as the file it is
    const saved = page.waitForEvent('download');
    await page.getByTestId('accessible-download-web').click();
    const web = await saved;
    expect(web.suggestedFilename()).toBe('Accessible for real (accessible).html');
    const reader = await page.context().newPage();
    const outside: string[] = [];
    reader.on('request', (r) => { if (/^https?:/.test(r.url())) outside.push(r.url()); });
    const file = testInfo.outputPath('paper.html');
    await web.saveAs(file);
    await reader.goto(pathToFileURL(file).href);
    await expect(reader.getByRole('img', { name: 'Speed rises' })).toBeVisible();
    await expect(reader.getByText('Speed over time')).toBeVisible();
    expect(outside).toEqual([]);
    await reader.close();
  });

  test('says how many errors a paper has, and why another gives no PDF', async ({ page, request }) => {
    test.setTimeout(400_000);
    id = await paper(request, 'Accessible errors');
    const lines = [
      '\\documentclass{article}', '\\title{Mills}\\author{Ada Example}\\date{}', '\\begin{document}\\maketitle',
      'The mill \\turns all day.', 'It rests \\atnight and on Sundays, when the miller is away.', '\\end{document}', '',
    ];
    const put = async (content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } })).ok()).toBeTruthy();
    const follow = async () => {
      const { job } = await (await request.post(`/api/projects/${id}/accessible`, { data: { branch: 'main' } })).json();
      let last = await request.get(`/api/projects/${id}/accessible/${job}`);
      while ((await last.json()).state === 'running') { await new Promise((r) => setTimeout(r, 500)); last = await request.get(`/api/projects/${id}/accessible/${job}`); }
      return last;
    };
    await put(lines.join('\n'));
    test.skip((await follow()).status() === 501, 'this compiler makes no accessible PDFs');

    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-download')).toBeVisible({ timeout: 180_000 });
    const errors = page.getByTestId('accessible-others').getByRole('listitem').filter({ hasText: 'errors' });
    await expect(errors).toContainText('The document has 2 errors.');
    await expect(errors).toContainText('First error: Undefined control sequence');
    await errors.getByRole('button', { name: 'Go to main.tex, line 4' }).click();
    await expect(page.locator('.cm-activeLine')).toContainText('The mill \\turns all day.');

    // nothing to typeset: what is wrong, and where
    await put([...lines.slice(0, 2), '\\input{nowhere}', ...lines.slice(2)].join('\n'));
    const none = await follow();
    expect(none.status()).toBe(422);
    expect((await none.json()).error).toMatch(/^The document gives no complete PDF.*\(main\.tex, line 3: .*nowhere/);
  });

  test('one description at a definition answers for every place the command draws', async ({ page, request }) => {
    test.setTimeout(400_000);
    id = await paper(request, 'Accessible wires');
    const lines = [
      '\\documentclass{article}', '\\usepackage{amsmath,tikz}',
      '\\newcommand{\\wire}{\\tikz[baseline=-.6ex]{\\draw (0,0)--(.6,0); \\fill (.3,0) circle (1.5pt);}}',
      '\\title{Wires}\\author{Ada Example}\\date{}', '\\begin{document}\\maketitle',
      'Two wires, $\\wire\\otimes\\wire$, and a matrix of them,',
      '\\[ M=\\begin{pmatrix}\\wire&1\\\\0&\\wire\\end{pmatrix}. \\]', '\\end{document}', '',
    ];
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: lines.join('\n') } })).ok()).toBeTruthy();
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await openProject(page, id);
    const probe = await request.post(`/api/projects/${id}/accessible`, { data: { branch: 'main' } });
    const { job } = await probe.json();
    let last = await request.get(`/api/projects/${id}/accessible/${job}`);
    while ((await last.json()).state === 'running') { await new Promise((r) => setTimeout(r, 500)); last = await request.get(`/api/projects/${id}/accessible/${job}`); }
    test.skip(last.status() === 501, 'this compiler makes no accessible PDFs');

    await openDialog(page);
    const item = page.getByTestId('accessible-figure');
    await expect(item).toHaveCount(1, { timeout: 180_000 });
    await expect(item.getByRole('heading')).toHaveText('\\wire, drawn 4 times');
    await item.getByTestId('accessible-words').fill('wire with a dot');
    await item.getByTestId('accessible-add').click();
    await expect(item.getByTestId('accessible-done')).toBeVisible();
    await expect.poll(() => read(request, id, 'main.tex')).toBe([...lines.slice(0, 2), '% !alt = wire with a dot', ...lines.slice(2)].join('\n'));
    await page.getByTestId('accessible-again').click();
    await expect(page.getByTestId('accessible-download')).toBeVisible({ timeout: 180_000 });
    await expect(item).toHaveCount(0);
    await expect(page.getByTestId('accessible-dialog')).toContainText('4 figures have a description.');
    const saved = page.waitForEvent('download');
    await page.getByTestId('accessible-download-web').click();
    const html = await fs.readFile((await (await saved).path())!, 'utf8');
    expect(html.match(/<mtext[^>]*>\s*wire with a dot\s*<\/mtext>/g)).toHaveLength(4);
  });

  test('one description for a figure of three pictures is all the next PDF asks for', async ({ page, request }) => {
    test.setTimeout(400_000);
    id = await paper(request, 'Accessible three in one');
    const lines = [
      '\\documentclass{article}', '\\usepackage[english]{babel}', '\\usepackage{graphicx}',
      '\\title{Three mills}\\author{Ada Example}\\date{}', '\\begin{document}\\maketitle', 'The mills stand at the river.',
      '\\begin{figure}[ht]\\centering', ...['speed', 'logo', 'speed'].map((f) => `\\includegraphics[width=2cm]{${f}}`),
      '\\caption{All mills}', '\\end{figure}', '\\end{document}', '',
    ];
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: lines.join('\n') } })).ok()).toBeTruthy();
    await page.addInitScript((f) => localStorage.setItem(f, '1'), FLAG);
    await openProject(page, id);
    const probe = await request.post(`/api/projects/${id}/accessible`, { data: { branch: 'main' } });
    const { job } = await probe.json();
    let last = await request.get(`/api/projects/${id}/accessible/${job}`);
    while ((await last.json()).state === 'running') { await new Promise((r) => setTimeout(r, 500)); last = await request.get(`/api/projects/${id}/accessible/${job}`); }
    test.skip(last.status() === 501, 'this compiler makes no accessible PDFs');

    await openDialog(page);
    const item = page.getByTestId('accessible-figure');
    await expect(item).toHaveCount(1, { timeout: 180_000 });
    await expect(item.getByRole('heading')).toHaveText('Figure 1, 3 pictures');
    await expect(item.getByTestId('accessible-thumb')).toHaveCount(3);
    await item.getByTestId('accessible-words').fill('Each mill has four sails');
    await item.getByTestId('accessible-add').click();
    await expect(item.getByTestId('accessible-done')).toBeVisible();
    await expect.poll(() => read(request, id, 'main.tex')).toBe([...lines.slice(0, 6), '% !alt figure = Each mill has four sails', ...lines.slice(6)].join('\n'));
    await page.getByTestId('accessible-again').click();
    await expect(page.getByTestId('accessible-download')).toBeVisible({ timeout: 180_000 });
    await expect(item).toHaveCount(0);
    await expect(page.getByTestId('accessible-status')).toContainText('There is nothing left for you to do.');
    const saved = page.waitForEvent('download');
    await page.getByTestId('accessible-download-web').click();
    const html = await fs.readFile((await (await saved).path())!, 'utf8');
    expect(html.match(/<img[^>]* alt="[^"]*"/g)?.map((x) => / alt="([^"]*)"/.exec(x)![1])).toEqual(['Each mill has four sails']);
  });
});
