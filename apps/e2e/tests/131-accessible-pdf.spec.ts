import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import type { APIRequestContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, makesAccessible, test } from '../fixtures';
import { cleanup, createProject, openProject } from './helpers';

/**
 * "Accessible PDF" (beta, on unless aldine.experimental.accessiblePdf is 0): the dialog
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

/** Sets the theme and lets its colours fade to their end: in between no contrast is right. */
const inTheme = (page: Page, theme: 'light' | 'dark') => page.evaluate(async (t) => {
  document.documentElement.setAttribute('data-theme', t);
  await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));
}, theme);

test.describe('accessible PDF', () => {
  let id = '';
  test.beforeEach(async ({ page }) => { await makesAccessible(page); });
  test.afterEach(async ({ request }) => { if (id) await cleanup(request, id); id = ''; });

  test('is on for everyone as a beta, and stays off once it is switched off', async ({ page, request }) => {
    id = await paper(request, 'Accessible beta');
    await openProject(page, id);
    await page.getByTestId('pdf-download').click();
    const entry = page.getByTestId('pdf-download-menu').getByRole('menuitem', { name: 'Accessible PDF… Beta', exact: true });
    await expect(entry).toHaveAccessibleDescription('For screen readers, following PDF/UA');
    await expect(entry.locator('.badge')).toHaveText('Beta');
    // the PDF everyone wants stays first
    await expect(page.getByTestId('pdf-download-menu').getByRole('menuitem').first()).toHaveText(/^Download PDF/);
    expect(await page.evaluate((f) => localStorage.getItem(f), FLAG)).toBeNull();
    await page.keyboard.press('Escape');

    const palette = async (words: string) => { await page.keyboard.press('ControlOrMeta+k'); await page.getByTestId('palette-input').fill(words); };
    // whoever looks for it finds the dialog first, never the switch that takes it away
    for (const words of ['accessible', 'accessible pdf', 'ada', 'read aloud', 'wcag', 'pdf/ua']) {
      await palette(words);
      await expect(page.getByTestId('command-palette').getByRole('option').first()).toHaveAttribute('data-testid', 'palette-item-download-accessible');
      await page.keyboard.press('Escape');
    }
    await palette('Disable accessible PDF (beta)');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate((f) => localStorage.getItem(f), FLAG).catch(() => null)).toBe('0');
    for (let visit = 0; visit < 2; visit++) {
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      await expect(page.getByTestId('download-pdf')).toBeVisible();
      await expect(page.getByTestId('download-accessible')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.getByTestId('share-project').click();
      await expect(page.getByTestId('share-done')).toBeVisible();
      await expect(page.getByTestId('share-accessible')).toHaveCount(0);
      await page.getByTestId('share-done').click();
    }
    await palette('accessible PDF');
    await expect(page.getByTestId('palette-item-download-accessible')).toHaveCount(0);
    await page.getByTestId('palette-item-beta-accessible-pdf').click();
    await expect.poll(() => page.evaluate((f) => localStorage.getItem(f), FLAG).catch(() => null)).toBe('1');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await page.getByTestId('pdf-download').click();
    await expect(page.getByTestId('download-accessible')).toBeVisible();
  });

  test('is in the Share dialog too, and says what it can be relied on for before the download', async ({ page, request, baseURL }) => {
    id = await paper(request, 'Accessible shared');
    const asked: string[] = [];
    page.on('request', (r) => {
      const url = new URL(r.url());
      if (/\/accessible(\/|$)/.test(url.pathname) || (url.protocol.startsWith('http') && url.origin !== new URL(baseURL!).origin)) asked.push(r.url());
    });
    await answers(page, id, [{ report: report() }]);
    await openProject(page, id);
    await page.getByTestId('share-project').click();
    const entry = page.getByTestId('share-modal').getByRole('button', { name: 'Accessible PDF… Beta', exact: true });
    await expect(entry).toHaveAccessibleDescription('For screen readers, following PDF/UA');
    expect(asked, 'nothing is asked for before the click').toEqual([]);
    await entry.click();
    await expect(page.getByTestId('share-modal')).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: 'Download accessible PDF, beta', exact: true });
    await expect(dialog.getByTestId('accessible-download')).toBeVisible();
    const beta = dialog.getByTestId('accessible-beta');
    await expect(beta).toContainText('in Aldine’s last check');
    await expect(beta).toContainText('Read aloud does not replace that check');
    // it is above the download in the order it is read
    expect(await beta.evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('[data-testid="accessible-download"]')!) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    const links = await beta.getByRole('link').evaluateAll((all) => all.map((a) => [a.textContent, (a as HTMLAnchorElement).href, (a as HTMLAnchorElement).target, (a as HTMLAnchorElement).rel]));
    expect(links).toEqual([
      ['How well it reads', 'https://github.com/trahloff/Aldine/blob/main/docs/ACCESSIBLE_PDF.md#how-well-it-reads'],
      ['WCAG 2.1', 'https://www.w3.org/TR/WCAG21/'],
      ['PDF/UA', 'https://pdfa.org/resource/iso-14289-pdfua/'],
      ['PDF techniques for WCAG', 'https://www.w3.org/WAI/WCAG21/Techniques/#pdf'],
    ].map((l) => [...l, '_blank', 'noopener noreferrer']));
    // nobody has shown that the file meets a guideline or a law
    expect(asked.filter((u) => !u.includes(`/api/projects/${id}/accessible`)), 'and nothing from outside after it').toEqual([]);
    await expect(dialog).not.toContainText(/\b(conform|compl(y|ies|iant)|satisf|certif|meets)/i);
    const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
    expect(axe.violations).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('share-project')).toBeFocused();
  });

  test('is not offered where it cannot be made, and the other downloads stay as they are', async ({ page, request }) => {
    id = await paper(request, 'Accessible nowhere');
    const offered = async (is: boolean) => {
      await openProject(page, id);
      await page.getByTestId('pdf-download').click();
      await expect(page.getByTestId('download-zip')).toBeVisible();
      await expect(page.getByTestId('download-accessible')).toHaveCount(is ? 1 : 0);
      await page.keyboard.press('Escape');
      await page.getByTestId('share-project').click();
      await expect(page.getByTestId('share-done')).toBeVisible();
      await expect(page.getByTestId('share-accessible')).toHaveCount(is ? 1 : 0);
      await page.getByTestId('share-done').click();
      await page.keyboard.press('ControlOrMeta+k');
      await page.getByTestId('palette-input').fill('accessible PDF');
      await expect(page.getByTestId('palette-item-download-accessible')).toHaveCount(is ? 1 : 0);
      await page.keyboard.press('Escape');
    };
    // an older compiler, or ALDINE_ACCESSIBLE_PDF=0
    await page.unroute('**/api/auth/me');
    await makesAccessible(page, null);
    await offered(false);
    // one without the pdfTeX that records: LuaLaTeX only
    await page.unroute('**/api/auth/me');
    await makesAccessible(page, { pdf: false, lualatex: true, xelatex: true });
    await offered(false);
    expect((await request.patch(`/api/projects/${id}`, { data: { engine: 'lualatex' } })).ok()).toBeTruthy();
    await offered(true);
  });

  test('is disabled without a .tex file, and names its document beside another one', async ({ page, request }) => {
    id = await paper(request, 'Accessible documents');
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'response.tex', content: '\\documentclass{letter}\n\\begin{document}\nDear editor\n\\end{document}\n' } })).ok()).toBeTruthy();
    await page.addInitScript(() => localStorage.setItem('aldine.autoTypeset', '0'));
    await openProject(page, id);
    await page.getByTestId('file-tree').getByText('response.tex', { exact: true }).click();
    await expect(async () => {
      await page.getByTestId('typeset-options').click();
      try { await page.getByTestId('typeset-open-document').click({ timeout: 1000 }); } catch (err) { await page.keyboard.press('Escape'); throw err; }
    }).toPass({ timeout: 15_000 });
    await expect(page.getByTestId('pdf-document')).toContainText('response.tex');
    await page.getByTestId('pdf-download').click();
    await expect(page.getByTestId('download-accessible')).toHaveAccessibleDescription('For screen readers. Made from main.tex, the main document.');
    await page.keyboard.press('Escape');

    const notes = await createProject(request, 'Accessible notes');
    try {
      const { tree, files } = await (await request.get(`/api/projects/${notes}/files?branch=main`)).json();
      for (const f of (tree ?? files) as Array<{ path: string; type: string }>) if (f.type !== 'dir') await request.delete(`/api/projects/${notes}/file?branch=main&path=${encodeURIComponent(f.path)}`);
      await request.put(`/api/projects/${notes}/file`, { data: { branch: 'main', path: 'notes.md', content: '# Notes\n' } });
      await page.goto(`/p/${notes}`);
      await page.getByTestId('pdf-download').click();
      await expect(page.getByTestId('download-accessible')).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByTestId('download-accessible')).toHaveAccessibleDescription('There is no .tex file to make it from');
      await page.keyboard.press('Escape');
      await page.getByTestId('share-project').click();
      const entry = page.getByTestId('share-accessible');
      await expect(entry).toHaveAttribute('aria-disabled', 'true');
      await expect(entry).toHaveAccessibleDescription('There is no .tex file to make it from');
      await entry.click({ force: true });
      await expect(page.getByTestId('share-modal')).toBeVisible();
    } finally { await cleanup(request, notes); }
  });

  test('of a read-only showcase only the one made last is there to fetch', async ({ page, request }) => {
    id = await paper(request, 'Accessible showcase');
    await page.route(new RegExp(`/api/projects/${id}$`), async (route) => {
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), readOnly: true } });
    });
    let made = false;
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/accessible')) made = true; });
    await openProject(page, id);
    await page.getByTestId('pdf-download').click();
    await expect(page.getByTestId('download-zip')).toBeVisible();
    await expect(page.getByTestId('download-accessible'), 'nothing to fetch yet').toHaveCount(0);

    await page.route(`**/api/projects/${id}/compile-status?**`, async (route) => {
      const response = await route.fetch();
      return route.fulfill({ response, json: { ...(await response.json()), accessibleMade: true } });
    });
    await page.route(`**/api/projects/${id}/accessible?**`, (r) => r.fulfill({ json: { url: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, web: null, madeAt: Date.UTC(2026, 3, 5, 12), older: false } }));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('This one was made on April 5, 2026');
    await expect(page.getByTestId('accessible-beta')).toBeVisible();
    await expect(page.getByTestId('accessible-download')).toBeVisible();
    expect(made).toBe(false);
  });

  test('asks once about a command that draws, and takes a description out again', async ({ page, request }) => {
    id = await paper(request, 'Accessible commands');
    const defined = '\\newcommand{\\wire}{\\tikz{\\draw (0,0)--(1,0);}}';
    const macros = `% macros\n${defined}\n`;
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'macros.tex', content: macros } })).ok()).toBeTruthy();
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
    const made = await answers(page, id, [
      { report: report({ figures: [speed, logo], notes: [{ kind: 'table', text: 'No header row was recognised', mend: '', open: true, file: 'part.tex', line: 2, page: 1, places: [] }] }) },
      { report: report({ passed: true, described: 1, decorative: 1 }) },
    ]);
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    await expect(status).toContainText('Your accessible PDF is made. 2 figures still need a description and 1 other thing needs a look');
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
    await expect(status).toHaveText('Your accessible PDF is made, and Aldine’s check found nothing open. Listen to it before you share it.');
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
    const picture = (n: number, part: number) => ({ file: 'part.tex', line: (n - 1) * 4 + 1 + part, nth: 1, source: part === 1 ? '\\includegraphics{speed}' : '\\includegraphics{logo}', twin: { nth: n, of: 2 }, page: 1, kind: 'includegraphics', graphic: part === 1 ? 'speed' : 'logo', label: `Figure ${n}`, part, parts: 2, caption: null, group: n });
    const group = (n: number) => ({ group: n, file: 'part.tex', line: (n - 1) * 4 + 1, page: 1, label: `Figure ${n}`, caption: null, parts: 2, source: '\\begin{figure}[t]', twin: { nth: n, of: 2 } });
    await answers(page, id, [{ report: report({ figures: [picture(1, 1), picture(1, 2), picture(2, 1), picture(2, 2)], groups: [group(1), group(2)] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('2 figures still need a description');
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
    const said = { mend: '', open: true, places: [] as unknown[] };
    const at = { ...said, file: 'main.tex', line: 6, page: 1 };
    const nowhere = { ...said, file: null, line: null, page: null };
    const notes = [
      { ...at, page: null, kind: 'errors', text: 'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence (main.tex, line 6)', mend: 'Correct them, then make the PDF again' },
      { ...nowhere, kind: 'sources', text: 'One source that is cited is not in the list, so the page shows a question mark for it. BibTeX could not find refs.bib. Add it to the project' },
      { ...nowhere, kind: 'slides', text: 'These are slides. The title of each frame is a heading. What a frame uncovers step by step is told once, and a step that replaces something is told whole. Names of sections are told only where a slide shows them' },
      { ...nowhere, kind: 'language', text: 'The PDF says it is in American English, because the source does not name a language. If that is wrong, load babel with the language of the paper' },
      { ...at, kind: 'table', text: '2 tables have no header row that was recognised', places: [{ file: 'main.tex', line: 6, page: 1 }, { file: 'main.tex', line: 9, page: 2 }] },
      { ...at, kind: 'drawing', text: '3 drawings in the text or in formulas have no words: a screen reader says at most their letters' },
      { ...at, kind: 'copied', text: 'A drawing is kept in a box and shown by \\copy or \\box, so a screen reader may miss it there or say it at another place. Show the box by \\usebox' },
      { ...at, kind: 'advice', text: 'The caption of Table 1 says that bold marks the best values. A listener does not hear that: say it in the text, or mark them with a sign' },
      { ...nowhere, page: 3, kind: 'unsure', text: 'A picture was not found in the second typeset, so no tag tells of it', mend: 'Read this place in the PDF' },
    ];
    await answers(page, id, [{ report: report({ notes, named: [{ text: 'ORCID', times: 2 }] }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('Your accessible PDF is made. 9 things need a look');
    await expect(page.getByTestId('accessible-others').getByRole('listitem')).toHaveText([
      'The document has 2 errors. The accessible PDF shows what the ordinary PDF shows; something may be missing in both. First error: Undefined control sequence. Correct them, then make the PDF again. main.tex, line 6',
      `${notes[1].text}. `,
      `${notes[2].text}. `,
      `${notes[3].text}. `,
      `${notes[4].text}. main.tex, line 6, page 1; main.tex, line 9, page 2`,
      `${notes[5].text}. main.tex, line 6, page 1`,
      `${notes[6].text}. main.tex, line 6, page 1`,
      `${notes[7].text}. main.tex, line 6, page 1`,
      `${notes[8].text}. Read this place in the PDF. Page 3`,
    ]);
    await expect(page.getByTestId('accessible-known')).toContainText('2 small pictures are read as “ORCID”.');
    await page.getByRole('button', { name: 'Go to main.tex, line 6', exact: true }).click();
    await expect(page.locator('.cm-activeLine')).toContainText('\\caption{Speed over time}');
  });

  test('asks about the notation, writes the answers as comments, and stays ready', async ({ page, request }) => {
    id = await createProject(request, 'Accessible questions');
    const text = ['\\documentclass{article}', '\\title{Mills}', '\\begin{document}', 'The sail $q^a$ turns, and $X \\sim P$.', '\\begin{tabular}{ll}', 'Mill & Sails\\\\', '\\end{tabular}', '\\end{document}', ''].join('\n');
    const put = async (path: string, content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    await put('paper/main.tex', text);
    expect((await request.patch(`/api/projects/${id}`, { data: { rootFile: 'paper/main.tex' } })).ok()).toBeTruthy();
    const at = (line: number) => ({ file: 'paper/main.tex', line, page: 1, source: text.split('\n')[line - 1], twin: { nth: 1, of: 1 }, answer: null, times: 1 });
    const power = (tex: string, more = {}) => ({ ...at(4), kind: 'script', notation: tex, tex, options: [{ answer: 'power', told: `${tex[0]} to the ${tex[2]}` }, { answer: 'label', told: `${tex[0]} superscript ${tex[2]}` }], now: `${tex[0]} to the ${tex[2]}`, ...more });
    const sim = { ...at(4), kind: 'sign', notation: 'X ∼ P', tex: '\\sim', options: [{ answer: 'is distributed as', told: 'X is distributed as P' }, { answer: 'is similar to', told: 'X is similar to P' }], now: 'X is similar to P' };
    const table = { ...at(5), kind: 'table', notation: '', comment: '% !header', options: [{ answer: 'first row', told: 'The first row names the columns' }, { answer: 'none', told: 'Each row is a row of values' }], now: 'Each row is a row of values' };
    const ask = [power('q^a', { times: 12 }), sim, table, power('r^b'), power('s^c'), power('t^d'), power('u^e'), power('v^f', { answer: 'label' })];
    const made = await answers(page, id, [
      { report: report({ passed: true, open: { ask, more: 3 } }) },
      { report: report({ passed: true, open: { ask: [power('q^a', { answer: 'label', now: 'q superscript a' })], more: 0 } }) },
    ]);
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    await expect(status).toHaveText('Your accessible PDF is made. 7 questions could make it read better. Listen to it before you share it.');
    await expect(status).toHaveAttribute('data-state', 'ready');
    const items = page.getByTestId('accessible-questions').locator('> ul').getByTestId('accessible-question');
    const old = page.getByTestId('accessible-answered');
    await expect(items).toHaveCount(5);
    await expect(items.first()).toContainText('Used 12 times, first on page 1. paper/main.tex, line 4');
    await expect(items.first().locator('.access__formula .katex')).toBeVisible();
    for (const colorScheme of ['light', 'dark'] as const) {
      await inTheme(page, colorScheme);
      const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
      expect(axe.violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }

    // by keyboard: nothing is chosen for the author
    const first = page.getByRole('group', { name: 'How to read q^a' });
    await expect(first.getByRole('radio', { name: 'Leave it open' })).toBeChecked();
    await page.getByRole('button', { name: 'Save answer for q^a' }).press('Enter');
    await expect(items.first().getByTestId('accessible-left')).toHaveText('Left open. Read now as: q to the a');
    await expect(items.first().getByTestId('accessible-question-problem')).toHaveCount(0);
    await expect(items.nth(1).getByRole('radio', { name: 'Leave it open' })).toBeFocused();
    await expect(status).toHaveText('Left open. Your accessible PDF is made. 7 questions could make it read better. Listen to it before you share it.');
    expect(await read(request, id, 'paper/main.tex')).toBe(text);
    await page.getByRole('button', { name: 'Change the answer for q^a' }).press('Enter');
    await expect(first.getByRole('radio', { name: 'Leave it open' })).toBeChecked();
    await expect(first.getByRole('radio', { name: 'Leave it open' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(first.getByRole('radio', { name: 'q superscript a' })).toBeChecked();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(items.first().getByTestId('accessible-answer')).toHaveText('Answer added to the source: q superscript a');
    await expect(items.nth(1).getByRole('radio', { name: 'Leave it open' })).toBeFocused();
    await expect(status).toContainText('Your accessible PDF is made. 1 question is done in the source. Make the PDF again to use the answer. 6 questions could make it read better.');

    await items.nth(1).getByRole('radio', { name: 'Something else' }).check();
    const own = page.getByRole('textbox', { name: 'How to read \\sim, in your own words' });
    await own.fill('follows 50 %');
    await own.press('Enter');
    await expect(items.nth(1).getByTestId('accessible-question-problem')).toContainText('Write plain words');
    await expect(own).toBeFocused();
    await own.fill('has the distribution');
    await own.press('Enter');
    await items.nth(2).getByRole('radio', { name: 'The first row names the columns' }).check();
    await items.nth(2).getByTestId('accessible-answer-save').click();
    await expect(items.getByTestId('accessible-answer')).toHaveCount(3);
    const three = text.replace('\\begin{document}', '% !say q^a = label\n% !say \\sim = has the distribution\n\\begin{document}').replace('\\begin{tabular}', '% !header = first row\n\\begin{tabular}');
    await expect.poll(() => read(request, id, 'paper/main.tex')).toBe(three);

    // an answer is changed, and taken out
    await page.getByRole('button', { name: 'Change the answer for \\sim' }).click();
    await expect(own).toHaveValue('has the distribution');
    await items.nth(1).getByRole('radio', { name: 'X is distributed as P' }).check();
    await items.nth(1).getByTestId('accessible-answer-save').click();
    await expect.poll(() => read(request, id, 'paper/main.tex')).toBe(three.replace('has the distribution', 'is distributed as'));
    await page.getByRole('button', { name: 'Change the answer for Table on page 1' }).click();
    await items.nth(2).getByRole('radio', { name: 'Leave it open' }).check();
    await items.nth(2).getByTestId('accessible-answer-save').click();
    await expect.poll(() => read(request, id, 'paper/main.tex')).toBe(three.replace('has the distribution', 'is distributed as').replace('% !header = first row\n', ''));

    await expect(page.getByTestId('accessible-questions-rest')).toHaveCount(0);
    await page.getByRole('button', { name: 'Show 2 more' }).click();
    await expect(items).toHaveCount(7);
    await expect(items.nth(5).getByRole('heading')).toBeFocused();
    await expect(page.getByTestId('accessible-questions-rest')).toHaveText('3 more questions are not listed. The ones here matter most.');
    // what the paper said already stands below, closed
    await expect(old.getByTestId('accessible-question')).toBeHidden();
    await old.getByText('Answered (1)').press('Enter');
    await expect(old.getByTestId('accessible-answer')).toHaveText('Answered in the source: v superscript f');
    await old.getByTestId('accessible-answer-change').click();
    await expect(old.getByRole('radio', { name: 'v superscript f' })).toBeChecked();
    await page.setViewportSize({ width: 390, height: 800 });
    expect(await page.getByTestId('accessible-dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    await page.getByTestId('accessible-again').click();
    await expect(status).toHaveText('Your accessible PDF is made, and Aldine’s check found nothing open. Listen to it before you share it.');
    expect(made()).toBe(2);
    await expect(items).toHaveCount(0);
    await old.getByText('Answered (1)').click();
    await expect(old.getByTestId('accessible-answer')).toHaveText('Answered in the source: q superscript a');

    // one step of undo for one answer
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press('Escape');
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => read(request, id, 'paper/main.tex')).toBe(three.replace('has the distribution', 'is distributed as'));
  });

  /** Rain at two stations, loaves of three bakeries in tables built alike, and a long list of bricks. */
  const WEATHER = ['\\documentclass{article}', '\\begin{document}',
    '\\begin{tabular}{lrrr}', 'Station & \\multicolumn{2}{c}{Rain} & Wind\\\\', ' & May & June & May\\\\', 'Hill & 12 & 9 & 4.0\\\\', 'Harbour & 15 & 11 & 6.2\\\\', '\\end{tabular}',
    ...['North', 'South', 'West'].flatMap((name) => ['', '\\begin{tabular}{lrr}', 'Loaf & 2024 & 2025\\\\', `${name} rye & 31 & 35\\\\`, '\\end{tabular}']),
    '', '\\begin{longtable}{lr}', 'Brick & Load\\\\', '\\end{longtable}', '\\end{document}', ''].join('\n');
  const weather = (line: number, more: Record<string, unknown>, of = 1, nth = 1) => ({ file: 'main.tex', line, page: 1, said: false, build: '', source: WEATHER.split('\n')[line - 1], twin: { nth, of }, ...more });
  const RAIN = weather(3, { name: 'Rain and wind at two stations', cells: [['Station', 'Rain', null, 'Wind'], [null, 'May', 'June', 'May'], ['Hill', '12', '9', '4.0'], ['Harbour', '15', '11', '6.2']], rows: 4, columns: 4, head: { rows: 1, columns: [1] } });
  const LOAVES = ['North', 'South', 'West'].map((name, i) => weather(10 + 5 * i, { name: `Loaves, ${name.toLowerCase()}`, cells: [['Loaf', '2024', '2025'], [`${name} rye`, '31', '35']], rows: 2, columns: 3, head: { rows: 1, columns: [] }, build: 'lrr/2' }, 3, i + 1));
  const BRICKS = weather(25, { name: 'Table on page 1', cells: [['Brick', 'Load'], ...Array.from({ length: 7 }, (_, i) => [`B${i + 1}`, String(30 + i)])], rows: 40, columns: 2, head: { rows: [1, 21], columns: [] } });
  const above = (text: string, line: number, answer: string) => text.split('\n').flatMap((l, i) => (i === line - 1 ? [`% !header = ${answer}`, l] : [l])).join('\n');

  test('goes through every table and puts it right', async ({ page, request }) => {
    id = await createProject(request, 'Accessible tables');
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WEATHER } })).ok()).toBeTruthy();
    await answers(page, id, [{ report: report({ passed: true, tables: [RAIN, ...LOAVES, BRICKS], tablesMore: 15 }) }, { report: report({ passed: true }) }]);
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    const items = page.getByTestId('accessible-table');
    await expect(items).toHaveCount(0);
    await page.getByText('Check how 5 tables are read').press('Enter');
    await expect(items).toHaveCount(5);
    await expect(page.getByTestId('accessible-tables-more')).toHaveText('5 of 20 tables are listed.');
    for (const colorScheme of ['light', 'dark'] as const) {
      await inTheme(page, colorScheme);
      const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
      expect(axe.violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    }

    // by keyboard: what is ticked is a header at once, for the eye and the ear
    const rain = items.first();
    const heard = (item: typeof rain) => item.getByTestId('accessible-table-heard');
    await expect(heard(rain)).toHaveText('A cell is heard as: Hill, Wind: 4.0');
    await expect(rain.getByRole('columnheader', { name: 'Rain' })).toHaveAttribute('colspan', '2');
    await expect(rain.getByRole('columnheader')).toHaveCount(3);
    const second = rain.getByRole('checkbox', { name: 'Row 2, May, names the columns' });
    await second.press('Space');
    await expect(second).toBeChecked();
    await expect(rain.getByRole('columnheader')).toHaveCount(6);
    await expect(rain.getByRole('rowheader')).toHaveText(['Hill', 'Harbour']);
    await expect(heard(rain)).toHaveText('A cell is heard as: Hill, Wind, May: 4.0');
    const save = (item: typeof rain) => item.getByTestId('accessible-table-save');
    await page.getByRole('button', { name: 'Save answer for Rain and wind at two stations' }).press('Enter');
    await expect(rain.getByTestId('accessible-table-answer')).toHaveText('Answer added to the source: The first two rows name the columns. The first column names the rows');
    await expect(save(rain)).toBeFocused();
    const first = above(WEATHER, 3, '2 rows and first column');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(first);
    await expect(status).toContainText('Your accessible PDF is made. 1 table is done in the source. Make the PDF again to use the answer.');
    await save(rain).press('Enter');
    await expect(rain.getByTestId('accessible-table-note')).toHaveText('Nothing needs to change: the table is read like this already.');
    await expect(rain.getByTestId('accessible-table-copy')).toHaveCount(0);

    // one that is right already changes nothing; one answer does for those built alike
    await save(items.nth(1)).click();
    await expect(items.nth(1).getByTestId('accessible-table-note')).toHaveText('Nothing needs to change: the table is read like this already.');
    expect(await read(request, id, 'main.tex')).toBe(first);
    await items.nth(1).getByTestId('accessible-tick-column-1').check();
    await save(items.nth(1)).click();
    await items.nth(1).getByRole('button', { name: 'Use for 2 tables like this' }).click();
    await expect(items.nth(1).getByTestId('accessible-table-note')).toHaveText('Answer added to the source for 2 more tables.');
    await expect(items.nth(1).getByRole('heading')).toBeFocused();
    await expect(items.nth(3).getByTestId('accessible-table-answer')).toHaveText('Answer added to the source: The first row names the columns. The first column names the rows');
    const four = above([20, 15, 10].reduce((t, line) => above(t, line, 'first row and first column'), WEATHER), 3, '2 rows and first column');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(four);
    await page.getByRole('button', { name: 'Undo my answer for Loaves, west' }).click();
    await expect(items.nth(3).getByTestId('accessible-table-undo')).toHaveCount(0);
    await expect(items.nth(3).getByRole('heading')).toBeFocused();
    await expect(items.nth(3)).toHaveAttribute('data-state', 'open');
    const three = above([15, 10].reduce((t, line) => above(t, line, 'first row and first column'), WEATHER), 3, '2 rows and first column');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(three);

    // a head further down than the picture goes stays one
    const bricks = items.nth(4);
    await expect(bricks.getByTestId('accessible-table-part')).toHaveText('First 8 of 40 rows. Row 21, not shown, names the columns too. Saving keeps that.');
    const same = bricks.getByTestId('accessible-table-same');
    await expect(same).toHaveText('7 cells are heard with the same names, for example 30 and 31. Tick column 1, Brick, to tell them apart.');
    await expect(heard(bricks)).toHaveText('A cell is heard as: Load: 30');
    await bricks.getByTestId('accessible-tick-column-1').check();
    await expect(same.locator('.access__same')).toHaveCount(0);
    await expect(same).toHaveText('No hint about cells with the same names any more.');
    await expect(heard(bricks)).toHaveText('A cell is heard as: B1, Load: 30');
    await save(bricks).click();
    await expect.poll(() => read(request, id, 'main.tex')).toContain('% !header = rows 1, 21 and first column\n\\begin{longtable}');

    // to the line of one and back: the list is as it was left
    await bricks.getByTestId('accessible-tick-row-2').check();
    await rain.getByTestId('accessible-table-jump').click();
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);
    await openDialog(page);
    await expect(rain.getByTestId('accessible-table-answer')).toContainText('The first two rows name the columns');
    await expect(bricks.getByTestId('accessible-tick-row-2')).toBeChecked();

    await page.setViewportSize({ width: 390, height: 800 });
    expect(await page.getByTestId('accessible-dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await page.getByTestId('accessible-again').click();
    await expect(status).toHaveText('Your accessible PDF is made, and Aldine’s check found nothing open. Listen to it before you share it.');
    // a compiler that lists no tables
    await expect(page.getByTestId('accessible-tables')).toHaveCount(0);
  });

  test('answers a question about a table with ticks, and says the same in both places', async ({ page, request }) => {
    id = await createProject(request, 'Accessible table question');
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WEATHER } })).ok()).toBeTruthy();
    const wide = { ...RAIN, cells: RAIN.cells.map((r, n) => [...r, ...Array.from({ length: 8 }, (_, i) => (n < 2 ? `Gauge ${i + 1}` : `${n}.${i}`))]), columns: 12 };
    const { line, source, twin } = RAIN;
    const ask = [{ file: 'main.tex', line, source, twin, page: 1, kind: 'table', notation: '', tex: '', times: 9, answer: null, now: 'first row and first column', options: [{ answer: 'first row and first column', told: 'The first row names the columns' }, { answer: 'first column', told: 'No row names the columns' }] }];
    await answers(page, id, [{ report: report({ passed: true, open: { ask, more: 0 }, tables: [wide, LOAVES[0]] }) }]);
    await openProject(page, id);
    await openDialog(page);
    const question = page.getByTestId('accessible-question');
    await expect(question.getByTestId('accessible-table-picture')).toHaveCount(0);
    await question.getByRole('radio', { name: 'Something else' }).check();
    await expect(question.getByTestId('accessible-tick-row-1')).toBeChecked();
    await expect(question.getByTestId('accessible-tick-row-2')).not.toBeChecked();
    await question.getByTestId('accessible-tick-row-2').check();
    await expect(question.getByTestId('accessible-table-heard')).toHaveText('A cell is heard as: Hill, Gauge 8, Gauge 8: 2.7');
    for (const [width, colorScheme] of [[1280, 'light'], [390, 'dark']] as const) {
      await page.setViewportSize({ width, height: 800 });
      await inTheme(page, colorScheme);
      const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
      expect(axe.violations.map((v) => `${colorScheme} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
      expect(await page.getByTestId('accessible-dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      // the picture scrolls by itself, by keyboard too
      const box = question.getByTestId('accessible-table-box');
      await expect(box).toHaveAttribute('tabindex', '0');
      await box.press('ArrowRight');
      await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    }
    // ticks begun in the list of tables do not outlast the answer given here
    await page.getByTestId('accessible-tables-summary').click();
    const item = page.getByTestId('accessible-table').first();
    await item.getByTestId('accessible-tick-row-4').check();
    await question.getByTestId('accessible-answer-save').click();
    await expect(question.getByTestId('accessible-answer')).toHaveText('Answer added to the source: The first two rows name the columns. The first column names the rows');
    await expect(item.getByTestId('accessible-tick-row-4')).not.toBeChecked();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(above(WEATHER, 3, '2 rows and first column'));
    await expect(page.getByTestId('accessible-status')).toContainText('1 question is done in the source.');

    await expect(item.getByTestId('accessible-table-answer')).toHaveText('Answer added to the source: The first two rows name the columns. The first column names the rows');
    await expect(item.getByTestId('accessible-tick-row-2')).toBeChecked();
    for (const n of [1, 2]) await item.getByTestId(`accessible-tick-row-${n}`).uncheck();
    await item.getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(above(WEATHER, 3, 'first column'));
    await expect(question.getByTestId('accessible-answer')).toHaveText('Answer added to the source: No row names the columns');
    await item.getByTestId('accessible-tick-column-1').uncheck();
    await item.getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(above(WEATHER, 3, 'none'));
    await question.getByTestId('accessible-answer-change').click();
    await expect(question.getByRole('radio', { name: 'Something else' })).toBeChecked();
    await question.getByRole('radio', { name: 'Leave it open' }).check();
    await question.getByTestId('accessible-answer-save').click();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(WEATHER);
    await expect(item).toHaveAttribute('data-state', 'open');
    await expect(item.getByTestId('accessible-tick-row-1')).toBeChecked();

    // the ticks as they are settle the open question
    await item.getByTestId('accessible-table-save').click();
    await expect(item.getByTestId('accessible-table-answer')).toHaveText('Answer added to the source: The first row names the columns. The first column names the rows');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(above(WEATHER, 3, 'first row and first column'));
    await expect(question.getByTestId('accessible-answer')).toHaveText('Answer added to the source: The first row names the columns');
    await item.getByTestId('accessible-table-save').click();
    await expect(item.getByTestId('accessible-table-note')).toHaveText('Nothing needs to change: the table is read like this already.');
  });

  test('writes one answer above all tables it stands for, in every file, and says which is missing', async ({ page, request }) => {
    id = await createProject(request, 'Accessible tables alike');
    const put = async (path: string, content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    const east = 'Loaves of one more bakery.\n\n\\begin{tabular}{lrr}\nLoaf & 2024 & 2025\\\\\nEast rye & 31 & 35\\\\\n\\end{tabular}\n';
    await put('main.tex', WEATHER);
    const [north, south, west] = LOAVES;
    const EAST = { ...north, file: 'east.tex', line: 3, twin: { nth: 1, of: 1 }, name: 'Loaves, east', cells: [['Loaf', '2024', '2025'], ['East rye', '31', '35']], rows: 40, head: { rows: [1, 30], columns: [] } };
    const line = ({ file, line, source, twin }: typeof north) => ({ file, line, source, twin });
    const ask = [{ ...line(north), page: 1, kind: 'table', notation: '', tex: '', times: 3, answer: null, now: 'first row', options: [{ answer: 'first row', told: 'The first row names the columns' }, { answer: 'none', told: 'Nothing names them' }], also: [line(south), line(EAST)] }];
    await answers(page, id, [{ report: report({ passed: true, open: { ask, more: 0 }, tables: [north, south, west, EAST] }) }]);
    // one of the tables was taken out of its file since
    await put('east.tex', 'No table.\n');
    await openProject(page, id);
    await openDialog(page);
    const question = page.getByTestId('accessible-question');
    await expect(question).toContainText('3 tables like this, and one answer for all of them');
    await page.getByTestId('accessible-tables-summary').click();
    const items = page.getByTestId('accessible-table');
    const both = (answer: string) => above(above(WEATHER, 15, answer), 10, answer);

    await question.getByRole('radio', { name: 'Nothing names them' }).check();
    await question.getByTestId('accessible-answer-save').click();
    await expect(question.getByTestId('accessible-question-problem')).toHaveText('Answer added to the source for 2 of 3 tables. Loaves, east: This table is no longer in east.tex. Make the PDF again to renew the list.', { timeout: 20_000 });
    await expect(question).toHaveAttribute('data-state', 'open');
    await expect(question.getByTestId('accessible-question-part')).toHaveText('2 of 3 tables have an answer.');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(both('none'));
    for (const [n, state] of ['answered', 'answered', 'open', 'open'].entries()) await expect(items.nth(n)).toHaveAttribute('data-state', state);
    await page.setViewportSize({ width: 390, height: 800 });
    expect(await page.getByTestId('accessible-dialog').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-dialog"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([]);
    await page.setViewportSize({ width: 1280, height: 800 });

    // ticks go to all of them, and each keeps what its picture does not show
    await put('east.tex', east);
    await question.getByRole('radio', { name: 'Something else' }).check();
    await question.getByTestId('accessible-tick-row-1').check();
    await question.getByTestId('accessible-tick-column-1').check();
    await expect(async () => {
      if (await question.getByTestId('accessible-answer-save').count()) await question.getByTestId('accessible-answer-save').click();
      await expect(question).toHaveAttribute('data-state', 'answered', { timeout: 3000 });
    }).toPass({ timeout: 30_000 });
    await expect.poll(() => read(request, id, 'east.tex')).toBe(above(east, 3, 'rows 1, 30 and first column'));
    await expect.poll(() => read(request, id, 'main.tex')).toBe(both('first row and first column'));
    await expect(page.getByTestId('accessible-status')).toContainText('1 question is done in the source.');
    for (const [n, state] of ['answered', 'answered', 'open', 'answered'].entries()) await expect(items.nth(n)).toHaveAttribute('data-state', state);

    // one of them alone, in the list
    await items.nth(1).getByTestId('accessible-tick-column-1').uncheck();
    await items.nth(1).getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'main.tex')).toBe(above(above(WEATHER, 15, 'first row'), 10, 'first row and first column'));
    await expect(question.getByTestId('accessible-answer')).toHaveText('Answer added to the source: The first row names the columns. The first column names the rows. 1 of the tables has an answer of its own');

    await question.getByTestId('accessible-answer-change').click();
    await question.getByRole('radio', { name: 'Leave it open' }).check();
    await question.getByTestId('accessible-answer-save').click();
    await expect(question).toHaveAttribute('data-state', 'left');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(WEATHER);
    await expect.poll(() => read(request, id, 'east.tex')).toBe(east);
    for (const n of [0, 1, 2, 3]) await expect(items.nth(n)).toHaveAttribute('data-state', 'open');
  });

  test('draws the cells of a table as the report has them, and changes its answer in the file where it stands', async ({ page, request }) => {
    id = await createProject(request, 'Accessible table said elsewhere');
    const put = async (path: string, content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    // a line lower than in the report
    const sty = 'New words.\n% !header = none\n\\def\\bricks{}\n% !header = first row\n\\def\\rain{}\n';
    await put('main.tex', WEATHER);
    await put('tables.tex', sty);
    const saidAt = (line: number, source: string) => ({ file: 'tables.tex', line, source, twin: { nth: 1, of: 1 } });
    const tables = [
      { ...RAIN, said: true, saidAt: saidAt(3, '% !header = first row'), spans: [[1, 1, 2, 1], [1, 2, 1, 2]] },
      { ...LOAVES[0], said: true, saidAt: saidAt(9, '% !header = 3 rows'), cells: [['Loaf', '2024'], ['Rye', null]], columns: 2, spans: [[1, 2, 2, 1]] },
    ];
    await answers(page, id, [{ report: report({ passed: true, tables }) }]);
    await openProject(page, id);
    await openDialog(page);
    await page.getByTestId('accessible-tables-summary').click();
    const [rain, loaves] = [0, 1].map((n) => page.getByTestId('accessible-table').nth(n));
    const spans = (item: typeof rain) => item.getByTestId('accessible-table-picture').locator('td, th').evaluateAll((all) => (all as HTMLTableCellElement[]).filter((c) => c.rowSpan * c.colSpan > 1).map((c) => [c.textContent, c.rowSpan, c.colSpan]));
    expect(await spans(rain)).toEqual([['Station', 2, 1], ['Rain', 1, 2]]);
    expect(await spans(loaves)).toEqual([['2024', 2, 1]]);

    await rain.getByTestId('accessible-tick-row-2').check();
    await rain.getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'tables.tex')).toBe(sty.replace('first row', '2 rows and first column'));
    await rain.getByTestId('accessible-tick-row-1').uncheck();
    await rain.getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'tables.tex')).toBe(sty.replace('first row', 'row 2 and first column'));
    await rain.getByTestId('accessible-table-undo').click();
    await expect.poll(() => read(request, id, 'tables.tex')).toBe(sty.replace('% !header = first row\n', ''));
    // its line is nowhere: a second one would be no help
    await loaves.getByTestId('accessible-tick-column-1').check();
    await loaves.getByTestId('accessible-table-save').click();
    await expect(loaves.getByTestId('accessible-table-note')).toHaveText('Nothing was changed: the line % !header that answers for this table is not where it was in tables.tex. Look for it there, or make the PDF again to renew the list.');
    expect(await read(request, id, 'tables.tex')).toBe(sty.replace('% !header = first row\n', ''));
    expect(await read(request, id, 'main.tex')).toBe(WEATHER);

    // given again, it stands above its table
    await rain.getByTestId('accessible-tick-row-2').check();
    await rain.getByTestId('accessible-table-save').click();
    await expect.poll(() => read(request, id, 'main.tex')).toContain('% !header = ');
    expect((await read(request, id, 'main.tex')).split('\n')[2]).toMatch(/^% !header = /);
  });

  test('changes an answer where it stands, in another file and as it is typed there', async ({ page, request }) => {
    id = await createProject(request, 'Accessible answers elsewhere');
    const put = async (path: string, content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    const main = '\\documentclass{article}\n\\newcommand{\\vv}{\\mathbf{v}}\n\\begin{document}\n\\input{mills}\n\\end{document}\n';
    // two lines lower than in the report
    const mills = 'New words.\n\n% !say \\vv^k = label\nThe sail $\\vv^k$ turns.\n';
    await put('main.tex', main);
    await put('mills.tex', mills);
    const answered = (tex: string, typed: string) => ({ kind: 'script', notation: tex, tex, options: [{ answer: 'power', told: 'v to the k' }, { answer: 'label', told: 'v superscript k' }], now: 'v superscript k', times: 2, file: 'mills.tex', line: 2, page: 1, source: null, twin: null, answer: 'label', said: { file: 'mills.tex', line: 1, tex: typed } });
    await answers(page, id, [{ report: report({ passed: true, open: { ask: [answered('\\mathbf{v}^k', '\\vv^k'), answered('\\mathbf{w}^k', '\\ww^k')], more: 0 } }) }]);
    await openProject(page, id);
    await openDialog(page);
    const old = page.getByTestId('accessible-answered');
    const item = old.getByTestId('accessible-question').first();
    await old.getByText('Answered (2)').click();
    const choose = async (name: string) => {
      await item.getByTestId('accessible-answer-change').click();
      await item.getByRole('radio', { name }).check();
      await item.getByTestId('accessible-answer-save').click();
      await expect(item).not.toHaveAttribute('data-state', 'open');
    };
    await choose('v to the k');
    await expect.poll(() => read(request, id, 'mills.tex')).toBe(mills.replace('label', 'power'));
    await choose('Leave it open');
    await expect.poll(() => read(request, id, 'mills.tex')).toBe(mills.replace('% !say \\vv^k = label\n', ''));
    // given again it stands in the main file, and is found there
    await choose('v superscript k');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(main.replace('\\begin{document}', '% !say \\mathbf{v}^k = label\n\\begin{document}'));
    await choose('v to the k');
    await expect.poll(() => read(request, id, 'main.tex')).toBe(main.replace('\\begin{document}', '% !say \\mathbf{v}^k = power\n\\begin{document}'));

    // one whose line is gone changes nothing
    const gone = old.getByTestId('accessible-question').nth(1);
    await gone.getByTestId('accessible-answer-change').click();
    await gone.getByRole('radio', { name: 'v to the k' }).check();
    await gone.getByTestId('accessible-answer-save').click();
    await expect(gone.getByTestId('accessible-question-problem')).toHaveText('Nothing was changed: the line % !say \\ww^k = is no longer in mills.tex. Make the PDF again to renew the list.');
    expect(await read(request, id, 'mills.tex')).not.toContain('ww');
    expect(await read(request, id, 'main.tex')).not.toContain('ww');
  });

  test('two people answer the same question, and Undo of one leaves the other’s whole', async ({ browser, request }) => {
    id = await createProject(request, 'Accessible together');
    const put = async (path: string, content: string, encoding?: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content, ...(encoding ? { encoding } : {}) } })).ok()).toBeTruthy();
    const source = ['\\documentclass{article}', '\\usepackage{graphicx}', '\\begin{document}', 'Here $X \\sim P$.', '\\includegraphics[width=2cm]{speed}', '% !header = none', '\\begin{tabular}{ll}', 'Mill & Sails\\\\', '\\end{tabular}', '\\end{document}', ''];
    const paperOf = (answer: string, { alt = '', head = 'none' } = {}) => source.map((l) => (l.startsWith('\\begin{document}') && answer ? `% !say \\sim = ${answer}\r\n${l}` : l.replace('[width', `[${alt && `alt={${alt}}, `}width`).replace('header = none', `header = ${head}`))).join('\r\n');
    await put('speed.png', PIXEL, 'base64');
    await put('main.tex', paperOf(''));
    const at = (line: number) => ({ file: 'main.tex', line, page: 1, source: source[line - 1], twin: { nth: 1, of: 1 }, times: 1 });
    const sim = { ...at(4), kind: 'sign', notation: 'X ∼ P', tex: '\\sim', options: [{ answer: 'is similar to', told: 'X is similar to P' }, { answer: 'scales as', told: 'X scales as P' }], now: 'X is similar to P', answer: null };
    const table = { ...at(7), kind: 'table', notation: '', tex: '', options: [{ answer: 'first row', told: 'The first row names the columns' }, { answer: 'none', told: 'No row names the columns' }], now: 'none', answer: 'none', said: { file: 'main.tex', line: 6, tex: '' } };
    const contexts = [await browser.newContext(), await browser.newContext()];
    try {
      const people = [await contexts[0].newPage(), await contexts[1].newPage()];
      const [ann, ben] = people;
      for (const page of people) {
        await makesAccessible(page);
        await answers(page, id, [{ report: report({ figures: [speed], open: { ask: [sim, table], more: 0 } }) }]);
        await openProject(page, id);
      }
      // without the other one's caret and name
      const linesOn = (page: Page) => page.locator('.cm-content').evaluate((el) => [...el.querySelectorAll('.cm-line')].map((line) => {
        const copy = line.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.cm-ySelectionCaret').forEach((x) => x.remove());
        return copy.textContent!.replace(/\u2060/g, '');
      }));
      const says = async (text: string) => {
        await expect.poll(() => read(request, id, 'main.tex')).toBe(text);
        for (const page of people) await expect.poll(() => linesOn(page)).toEqual(text.split('\r\n'));
      };
      const key = async (page: Page, keys: string) => { await page.locator('.cm-content').click(); await page.keyboard.press(keys); };
      const [undo, redo] = ['ControlOrMeta+z', 'ControlOrMeta+y'];
      const choose = async (page: Page, name: string) => {
        await openDialog(page);
        const item = page.getByTestId('accessible-question').first();
        await item.getByRole('radio', { name }).check();
        await item.getByTestId('accessible-answer-save').click();
        await expect(item).toHaveAttribute('data-state', 'answered');
        await page.getByTestId('accessible-close').click();
      };
      await choose(ann, 'X is similar to P');
      await says(paperOf('is similar to'));
      await choose(ben, 'X scales as P');
      await says(paperOf('scales as'));
      // nothing of Ann's answer is left to take back
      await key(ann, undo);
      await says(paperOf('scales as'));
      await key(ben, undo);
      await says(paperOf('is similar to'));
      await key(ben, redo);
      await says(paperOf('scales as'));

      // the description of a picture
      const figure = (page: Page) => page.getByTestId('accessible-figure').first();
      await openDialog(ann);
      await ann.getByTestId('accessible-words').fill('A mill');
      await ann.getByTestId('accessible-add').click();
      await expect(figure(ann)).toContainText('Description added to the source');
      await says(paperOf('scales as', { alt: 'A mill' }));
      // the other one is told of it, and writes nothing over it
      await openDialog(ben);
      await ben.getByTestId('accessible-words').fill('A milestone');
      await ben.getByTestId('accessible-add').click();
      await expect(figure(ben)).toContainText('It has a description already.');
      await figure(ann).getByTestId('accessible-change').click();
      await ann.getByTestId('accessible-words').fill('A milestone');
      await ann.getByTestId('accessible-add').click();
      await says(paperOf('scales as', { alt: 'A milestone' }));

      // an answer about a table from before
      const old = ann.getByTestId('accessible-answered');
      await old.getByText('Answered (1)').click();
      await expect(old.getByTestId('accessible-answer')).toHaveText('Answered in the source: No row names the columns');
      await old.getByTestId('accessible-answer-change').click();
      await old.getByRole('radio', { name: 'The first row names the columns' }).check();
      await old.getByTestId('accessible-answer-save').click();
      await says(paperOf('scales as', { alt: 'A milestone', head: 'first row' }));
      for (const page of people) await page.getByTestId('accessible-close').click();
      await key(ann, undo);
      await says(paperOf('scales as', { alt: 'A milestone' }));
      await key(ann, undo);
      await says(paperOf('scales as', { alt: 'A mill' }));
      await key(ben, undo);
      await says(paperOf('is similar to', { alt: 'A mill' }));
    } finally {
      for (const context of contexts) await context.close();
    }
  });

  test('two people describe a picture without options, and it never has two pairs of brackets', async ({ browser, request }) => {
    id = await createProject(request, 'Accessible brackets');
    const put = async (path: string, content: string, encoding?: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content, ...(encoding ? { encoding } : {}) } })).ok()).toBeTruthy();
    const paperOf = (options = '') => `\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nA mill.\n\\includegraphics${options}{speed}\n\\end{document}\n`;
    await put('speed.png', PIXEL, 'base64');
    // as an older version left it: opened, it can be typeset again
    await put('main.tex', paperOf('[alt={one}][alt={two}]'));
    const contexts = [await browser.newContext(), await browser.newContext()];
    try {
      const [ann, ben] = [await contexts[0].newPage(), await contexts[1].newPage()];
      const says = async (text: string) => {
        await expect.poll(() => read(request, id, 'main.tex')).toBe(text);
        for (const page of [ann, ben]) await expect.poll(() => page.locator('.cm-line').evaluateAll((lines) => lines.map((line) => {
          const copy = line.cloneNode(true) as HTMLElement;
          copy.querySelectorAll('.cm-ySelectionCaret').forEach((x) => x.remove());
          return copy.textContent!.replace(/\u2060/g, '');
        }))).toEqual(text.split('\n'));
      };
      for (const page of [ann, ben]) {
        await makesAccessible(page);
        await answers(page, id, [{ report: report({ figures: [{ ...speed, source: '\\includegraphics{speed}' }] }) }]);
        await openProject(page, id);
      }
      await says(paperOf('[alt={two}]'));
      const describeIt = async (page: Page, words: string) => {
        await openDialog(page);
        await page.getByTestId('accessible-words').fill(words);
        await page.getByTestId('accessible-add').click();
        await expect(page.getByTestId('accessible-done')).toBeVisible();
      };
      const key = async (page: Page, keys: string) => { await page.locator('.cm-content').click(); await page.keyboard.press(keys); };
      await describeIt(ann, 'One');
      await ann.getByTestId('accessible-close').click();
      await says(paperOf('[alt={two}]'));
      await put('main.tex', paperOf());
      await says(paperOf());

      await describeIt(ann, 'One');
      await ann.getByTestId('accessible-close').click();
      await says(paperOf('[alt={One}]'));
      await key(ann, 'ControlOrMeta+z');
      await says(paperOf());
      await describeIt(ben, 'Two');
      await ben.getByTestId('accessible-close').click();
      await says(paperOf('[alt={Two}]'));
      await key(ann, 'ControlOrMeta+y');
      await says(paperOf('[alt={Two}]'));
      await key(ben, 'ControlOrMeta+z');
      await says(paperOf());
      await key(ben, 'ControlOrMeta+y');
      await says(paperOf('[alt={Two}]'));
    } finally {
      for (const context of contexts) await context.close();
    }
  });

  test('goes to a figure’s line and back, with the words kept', async ({ page, request }) => {
    id = await paper(request, 'Accessible jump');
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
    await answers(page, id, [{ report: report({ figures: [speed] }) }]);
    await openProject(page, id);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('accessible PDF');
    await page.keyboard.press('Enter');
    const words = page.getByTestId('accessible-words');
    await expect(words).toBeVisible();
    // past the links to the guidelines
    for (let i = 0; i < 10 && !(await words.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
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
    await answers(page, id, [{ report: report({ passed: true }), older: true }, { report: report({ passed: true }) }]);
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-older')).toContainText('The project has changed since this PDF was made.');
    await page.getByTestId('accessible-again').click();
    await expect(page.getByTestId('accessible-status')).toContainText('Your accessible PDF is made');
    await expect(page.getByTestId('accessible-older')).toHaveCount(0);
    // this one came without a web page
    await expect(page.getByTestId('accessible-download')).toBeVisible();
    await expect(page.getByTestId('accessible-download-web')).toHaveCount(0);
  });

  test('waits for its turn while other typesets run', async ({ page, request }) => {
    id = await paper(request, 'Accessible turn');
    await answers(page, id, [{ report: report({ passed: true }) }]);
    let asked = 0;
    await page.route(`**/api/projects/${id}/accessible`, (route) => (asked++ ? route.fallback() : route.fulfill({ status: 429, json: { error: 'Too many typesets in flight' } })));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-status')).toContainText('Waiting for your other typesets.');
    await expect(page.getByTestId('accessible-status')).toContainText('Your accessible PDF is made');
    await expect(page.getByTestId('accessible-error')).toHaveCount(0);
  });

  test('waits in line, says when its turn has come, and gives its place up on Cancel', async ({ page, request }) => {
    id = await paper(request, 'Accessible line');
    const left: string[] = [];
    const askers: unknown[] = [];
    let phase: 'line' | 'cut' | 'begun' | 'done' = 'line';
    const line = { job: 'j1', state: 'running', waiting: true, step: 'Waiting for another accessible PDF on this server', elapsedMs: 5000 };
    await page.route(`**/api/projects/${id}/accessible`, (route) => { askers.push(route.request().postDataJSON().asker); return route.fulfill({ status: 202, json: line }); });
    await page.route(`**/api/projects/${id}/accessible/*`, (route) => (askers.push(new URL(route.request().url()).searchParams.get('asker')), phase === 'cut' ? route.abort() : route.fulfill({ json: {
      line, begun: { ...line, waiting: undefined, step: 'Typesetting a copy and marking its parts' },
      done: { job: 'j1', state: 'done', step: '', elapsedMs: 1, url: `/api/projects/${id}/output?branch=main&path=.aldine-out/x.pdf`, web: null, report: report({ passed: true }), older: false },
    }[phase] })));
    await page.route(`**/api/projects/${id}/accessible/*/leave`, (route) => { askers.push(route.request().postDataJSON().asker); left.push(new URL(route.request().url()).pathname.split('/').at(-2)!); return route.fulfill({ json: { ok: true } }); });
    await openProject(page, id);
    await openDialog(page);
    const status = page.getByTestId('accessible-status');
    await expect(status).toHaveText('Waiting for another accessible PDF on this server. 5 s');
    await expect(page.getByTestId('accessible-waiting')).toHaveText('Cancel gives up your place in line.');
    await expect(page.getByRole('button', { name: 'Cancel' })).toHaveAccessibleDescription('Cancel gives up your place in line.');
    expect((await new AxeBuilder({ page }).include('.modal--access').analyze()).violations).toEqual([]);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => left).toEqual(['j1']);
    expect(askers[0]).toMatch(/^[\w-]{8,64}$/);
    expect([...new Set(askers)], 'asking, following and leaving, by the same name').toHaveLength(1);

    await openDialog(page);
    await expect(page.getByTestId('accessible-waiting')).toBeVisible();
    phase = 'cut';
    await page.waitForEvent('requestfailed', (r) => new URL(r.url()).pathname.endsWith('/accessible/j1'));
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
    await expect(status).toContainText('Your accessible PDF is made');
    await expect(page.getByTestId('accessible-begun')).toHaveCount(0);
    await page.getByTestId('accessible-close').click();
    // one that had begun is not taken back
    expect(left).toEqual(['j1']);
  });

  test('says that one of yours waits for another paper, and does not ask again by itself', async ({ page, request }) => {
    id = await paper(request, 'Accessible second');
    await answers(page, id, [{ report: report({ passed: true }) }]);
    const waits = 'You already have an accessible PDF waiting in line, for another project or branch. Try again when that one has begun, or cancel it where you asked for it. If you closed that tab, wait three minutes.';
    let asked = 0;
    await page.route(`**/api/projects/${id}/accessible`, (route) => (asked++ ? route.fallback() : route.fulfill({ status: 409, json: { error: waits } })));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-error')).toHaveText(waits);
    expect(asked).toBe(1);
    await page.getByTestId('accessible-dialog').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('accessible-status')).toContainText('Your accessible PDF is made');
  });

  test('says that another one is being made, and tries again', async ({ page, request }) => {
    id = await paper(request, 'Accessible busy');
    const made = await answers(page, id, [{ report: report({ passed: true }) }]);
    const busy = 'Another accessible PDF is being made on this server. Try again in a minute.';
    await page.route(`**/api/projects/${id}/accessible/*`, (route) => (made() > 1 ? route.fallback() : route.fulfill({ status: 503, json: { job: 'j1', state: 'failed', step: '', elapsedMs: 1, error: busy } })));
    await openProject(page, id);
    await openDialog(page);
    await expect(page.getByTestId('accessible-error')).toHaveText(busy);
    await page.getByTestId('accessible-dialog').getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByTestId('accessible-status')).toContainText('Your accessible PDF is made');
    await expect(page.getByTestId('accessible-error')).toHaveCount(0);
  });

  test('has one button to make it once more, named as the message beside it says', async ({ page, request }) => {
    id = await paper(request, 'Accessible once more');
    const made = await answers(page, id, [{ report: report({ passed: true }) }]);
    const busy = 'Another accessible PDF is being made on this server. Try again in a minute.';
    await page.route(`**/api/projects/${id}/accessible/*`, (route) => (made() !== 2 ? route.fallback() : route.fulfill({ status: 503, json: { job: 'j2', state: 'failed', step: '', elapsedMs: 1, error: busy } })));
    await openProject(page, id);
    const dialog = await openDialog(page);
    const again = dialog.getByRole('button', { name: /again/ });
    await expect(again).toHaveText(['Make it again']);
    await again.click();
    await expect(page.getByTestId('accessible-error')).toHaveText(busy);
    await expect(again).toHaveText(['Try again']);
    await again.click();
    await expect(page.getByTestId('accessible-error')).toHaveCount(0);
    await page.route(`**/api/projects/${id}/output/exists**`, (route) => route.fulfill({ json: { exists: false } }));
    await page.getByTestId('accessible-download').click();
    await expect(page.getByTestId('accessible-error')).toHaveText('It is no longer on the server. Make it again.');
    await expect(again).toHaveText(['Make it again']);
  });

  test('offers no PDF whose pages would look different', async ({ page, request }) => {
    id = await paper(request, 'Accessible changed');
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
    await expect(page.getByTestId('accessible-status')).toContainText('Aldine’s check found nothing open.');
    const saved = page.waitForEvent('download');
    await page.getByTestId('accessible-download-web').click();
    const html = await fs.readFile((await (await saved).path())!, 'utf8');
    expect(html.match(/<img[^>]* alt="[^"]*"/g)?.map((x) => / alt="([^"]*)"/.exec(x)![1])).toEqual(['Each mill has four sails']);
  });
});
