import type { Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { autoTypesetItem, cleanup, createProject, expectTypesetOk, openProject, typeset } from './helpers';

/**
 * Live pages (aldine.experimental.livePages): the page someone types on is
 * drawn into the PDF as they type, ahead of any typeset. Runs against a
 * compiler that has them; where it says it has not, or cannot take this
 * document, there is nothing to test.
 */
const FLAG = 'aldine.experimental.livePages';
const WORDS = 'The quick brown fox jumps over the lazy dog while the band plays on and nobody in the hall is watching the clock. ';
const PAGES = 24;
/** One width for all, so that finding the first does not find the tenth. */
const mark = (n: number) => `MARK${String(n).padStart(3, '0')}`;
const SOURCE = `\\documentclass{article}
\\begin{document}
${Array.from({ length: PAGES }, (_, i) => `Page ${i + 1} starts here. ${mark(i + 1)}\n\n${`${WORDS.repeat(4)}\n\n`.repeat(4)}\\newpage`).join('\n')}
The end.
\\end{document}
`;

interface Sample { rev: number; page: number; ms: number; parts: Record<string, number> }
const samples = (page: Page) => page.evaluate(() => (window as unknown as { __aldineLive?: { samples: Sample[] } }).__aldineLive?.samples ?? []);
/** Prints what it took from the last key in a page to that page painted. A shared runner is no place to hold a
 *  tenth of a second to; a typeset would take longer than this limit. */
function report(what: string, got: Sample[]) {
  const mid = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1];
  const parts = Object.fromEntries(['wait', 'server', 'compiler', 'hop', 'open', 'draw', 'swap', 'frame', 'frames'].map((k) => [k, mid(got.map((s) => s.parts[k] ?? NaN).filter((x) => !Number.isNaN(x)))]));
  const ms = got.map((s) => s.ms);
  console.log(`live pages, ${what}: ${got.length} pages painted, median ${mid(ms)} ms, slowest ${Math.max(...ms)} ms; medians of the parts ${JSON.stringify(parts)}`);
  expect(mid(ms)).toBeLessThan(500);
}
/** The page's pixels, as one number. */
const pixels = (page: Page, n: number) => page.locator(`canvas.pdf-page[data-page="${n}"]`).evaluate((el) => {
  const c = el as HTMLCanvasElement;
  if (!c.width) return 0;
  const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
  let h = 0;
  for (let i = 0; i < data.length; i += 4) h = (h * 31 + data[i]) | 0;
  return h;
});
interface Seen { top: number[]; blank: number; other: number; run: boolean }
/** Looks at a page in every frame: its element, its place, and whether it is blank. */
const watchPage = (page: Page, n: number) => page.evaluate((num) => {
  const find = () => document.querySelector<HTMLCanvasElement>(`canvas.pdf-page[data-page="${num}"]`)!;
  const el = find();
  const pane = document.querySelector('[data-testid="pdf-pane"]')!;
  const seen: Seen = { top: [], blank: 0, other: 0, run: true };
  (window as unknown as { __seen: Seen }).__seen = seen;
  const look = () => {
    const now = find();
    if (now !== el) seen.other++;
    seen.top.push(Math.round(pane.scrollTop + now.getBoundingClientRect().top));
    const { data } = now.getContext('2d')!.getImageData(0, 0, now.width, Math.round(now.height / 3));
    if (!data.some((v, i) => i % 4 === 0 && v < 128)) seen.blank++;
    if (seen.run) requestAnimationFrame(look);
  };
  look();
}, n);
const watched = (page: Page) => page.evaluate(() => {
  const { __seen: seen } = window as unknown as { __seen: Seen };
  seen.run = false;
  return seen;
});
const pageCount = (page: Page) => page.locator('canvas.pdf-page').count();
/** The caret right behind `text`. */
async function caretAfter(page: Page, text: string) {
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+f');
  await page.locator('.cm-panels input').first().fill(text);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowRight');
}

test.describe('live pages', () => {
  let id = '';
  test.beforeEach(async ({ page, request }) => {
    id = await createProject(request, 'Live pages');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: SOURCE } });
    await page.addInitScript(() => localStorage.setItem('aldine.autoTypeset', '0'));
  });
  test.afterEach(async ({ request }) => { await cleanup(request, id); });

  async function openLive(page: Page) {
    await page.addInitScript((flag) => localStorage.setItem(flag, '1'), FLAG);
    await openProject(page, id);
    await typeset(page);
    await expectTypesetOk(page);
    const live = page.getByTestId('pdf-live');
    await expect(live).toHaveAttribute('data-state', /^(ready|off|unavailable)$/, { timeout: 60_000 });
    const state = await live.getAttribute('data-state');
    test.skip(state !== 'ready', `this compiler has no live pages for the document (${state}: ${await live.getAttribute('data-tip')})`);
  }

  test('the page follows the typing without a typeset, a jump or a flash', async ({ page }) => {
    await openLive(page);
    const run = await page.getByTestId('preview').getAttribute('data-pdf');
    await page.locator('canvas.pdf-page[data-page="2"]').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await expect(page.getByTestId('pdf-page-indicator')).toContainText('2');
    await caretAfter(page, mark(2));
    await page.waitForTimeout(500);
    const before = await pixels(page, 2);
    const other = await pixels(page, 3);
    await watchPage(page, 2);
    await page.keyboard.type(' zebra', { delay: 120 });
    await expect.poll(() => pixels(page, 2)).not.toBe(before);
    await expect.poll(async () => (await samples(page)).length).toBeGreaterThan(2);
    const seen = await watched(page);
    expect(seen.blank).toBe(0);
    expect(seen.other).toBe(0);
    expect(new Set(seen.top).size).toBe(1);
    expect(await pixels(page, 3)).toBe(other);
    expect(await page.getByTestId('preview').getAttribute('data-pdf')).toBe(run);
    await expect(page.getByTestId('pdf-live')).toContainText(/^Live · \d+\.\d\d s$/);
    expect(await page.getByTestId('pdf-live').locator('.pdf-live__text').evaluate((el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= el.closest('[data-testid="pdf-live"]')!.getBoundingClientRect().right + 1)).toBe(true);
    // The text to select follows when the typing rests.
    await expect(page.locator('.pdf-page-wrap', { has: page.locator('canvas[data-page="2"]') }).getByTestId('pdf-text')).toContainText('zebra');
    report('short document', await samples(page));

    // The typeset holds what was typed, and the pages go on from it.
    await typeset(page);
    await expect(page.getByTestId('preview')).not.toHaveAttribute('data-pdf', run!);
    await expectTypesetOk(page);
    await expect(page.locator('.pdf-page-wrap', { has: page.locator('canvas[data-page="2"]') }).getByTestId('pdf-text')).toContainText('zebra');
    const after = await pixels(page, 2);
    await page.locator('.cm-content').press('Q');
    await expect.poll(() => pixels(page, 2)).not.toBe(after);
  });

  test('typesets behind the typing neither blank the page nor take back what was typed', async ({ page }) => {
    await openLive(page);
    // Typesetting by itself, as it is by default.
    await (await autoTypesetItem(page)).click();
    await page.keyboard.press('Escape');
    await caretAfter(page, mark(1));
    await page.waitForTimeout(500);
    const run = await page.getByTestId('preview').getAttribute('data-pdf');
    await watchPage(page, 1);
    const words = ' one two three four five six seven eight';
    for (const word of words.trim().split(' ')) {
      await page.keyboard.type(` ${word}`, { delay: 60 });
      await page.waitForTimeout(700);
    }
    await expect(page.getByTestId('preview')).not.toHaveAttribute('data-pdf', run!, { timeout: 60_000 });
    await expectTypesetOk(page);
    await expect(page.getByTestId('pdf-text').filter({ hasText: words.trim() })).toHaveCount(1);
    const seen = await watched(page);
    expect(seen.blank).toBe(0);
    expect(new Set(seen.top).size).toBe(1);
  });

  test('a page with an error waits for a pause and says what is wrong', async ({ page }) => {
    await openLive(page);
    await caretAfter(page, mark(1));
    await page.waitForTimeout(500);
    await page.keyboard.type(' \\nosuchthing');
    await expect(page.getByTestId('pdf-live-error')).toContainText('Undefined control sequence', { timeout: 10_000 });
    for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
    await expect(page.getByTestId('pdf-live-error')).toHaveCount(0);
    await expect(page.getByTestId('pdf-live')).toHaveAttribute('data-state', 'ready');
  });

  test('pages are added at the end and taken away again', async ({ page }) => {
    await openLive(page);
    const before = await pageCount(page);
    await page.locator(`canvas.pdf-page[data-page="${before}"]`).evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await caretAfter(page, 'The end.');
    await page.waitForTimeout(500);
    await page.keyboard.type('\\newpage One more page.');
    await expect.poll(() => pageCount(page)).toBe(before + 1);
    await expect(page.getByTestId('pdf-page-indicator')).toContainText(String(before + 1));
    for (let i = 0; i < 23; i++) await page.keyboard.press('Backspace');
    await expect.poll(() => pageCount(page)).toBe(before);
  });

  test('a page deep in a long document is on screen soon after the key', async ({ page, request }) => {
    const LONG = 180;
    const chapters = Array.from({ length: LONG / 10 }, (_, c) => `\\chapter{Chapter ${c + 1}}\\label{c${c + 1}}\n${
      Array.from({ length: 10 }, (_x, i) => `\\section{Part ${c * 10 + i + 1}} ${mark(c * 10 + i + 1)} See chapter \\ref{c${c + 1}} and $\\int_0^1 x^{${i}}\\,dx$.\n\n${`${WORDS.repeat(5)}\n\n`.repeat(6)}`).join('\n')}`);
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content:
      `\\documentclass{report}\n\\begin{document}\n\\tableofcontents\n${chapters.join('\n')}\n\\end{document}\n` } });
    await openLive(page);
    expect(await pageCount(page)).toBeGreaterThan(150);
    await caretAfter(page, mark(LONG / 2 + 5));
    await page.getByTestId('jump-to-pdf').click();
    const shown = async () => Number(await page.getByTestId('pdf-page-indicator').textContent().then((t) => t?.match(/\d+/)?.[0]));
    await expect.poll(shown).toBeGreaterThan(50);
    await page.waitForTimeout(1000);
    const at = await page.getByTestId('pdf-pane').evaluate((el) => el.scrollTop);
    await page.locator('.cm-content').focus();
    await page.keyboard.type(' typed far down in the text', { delay: 150 });
    await expect.poll(async () => (await samples(page)).length).toBeGreaterThan(10);
    report('long document', await samples(page));
    expect(await page.getByTestId('pdf-pane').evaluate((el) => el.scrollTop)).toBe(at);
    await expect(page.getByTestId('pdf-text').filter({ hasText: 'typed far down in the text' })).toHaveCount(1);
  });

  test('a minted listing has its colours while it is typed in, also before any typeset had it', async ({ page, request }) => {
    const listing = '\\begin{minted}{python}\ndef double(x):  # twice\n    return 2 * x\n\\end{minted}\n';
    const source = (code: string) => `\\documentclass{article}\n\\usepackage{minted}\n\\begin{document}\nHere it is. ${mark(1)}\n\n${code}\nThe end.\n\\end{document}\n`;
    const write = (content: string) => request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
    await write(source(listing));
    const { errors = [] } = await (await request.post(`/api/projects/${id}/compile`, { data: { branch: 'main' } })).json() as { errors?: { message: string }[] };
    test.skip(errors.some((e) => /not installed|minted\.sty/.test(e.message)), 'this compiler has no minted');
    await write(source(''));
    await openLive(page);

    /** Pixels of a colour of their own on the first page; its text is black on white. */
    const coloured = () => page.locator('canvas.pdf-page[data-page="1"]').evaluate((el) => {
      const c = el as HTMLCanvasElement;
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) > 60) n++;
      return n;
    });
    const text = page.locator('.pdf-page-wrap', { has: page.locator('canvas[data-page="1"]') }).getByTestId('pdf-text');
    expect(await coloured()).toBe(0);
    const run = await page.getByTestId('preview').getAttribute('data-pdf');
    await caretAfter(page, mark(1));
    await page.locator('.cm-content').evaluate((el, t) => {
      const data = new DataTransfer();
      data.setData('text/plain', t);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, `\n\n${listing}`);
    await expect(text).toContainText('def double', { timeout: 30_000 });
    await expect.poll(coloured).toBeGreaterThan(50);
    await caretAfter(page, '# twice');
    await page.keyboard.type('andagain', { delay: 120 });
    await expect(text).toContainText('twiceandagain');
    expect(await coloured()).toBeGreaterThan(50);
    expect(await page.getByTestId('preview').getAttribute('data-pdf')).toBe(run);
    report('a listing', await samples(page));
  });

  test('it is off until the command palette turns it on', async ({ page }) => {
    const sockets: string[] = [];
    page.on('websocket', (ws) => { sockets.push(ws.url()); });
    await openProject(page, id);
    await typeset(page);
    await expectTypesetOk(page);
    await expect(page.getByTestId('pdf-live')).toHaveCount(0);
    expect(sockets.filter((u) => u.includes('/collab/live'))).toEqual([]);
    expect(await page.evaluate(() => '__aldineLive' in window)).toBe(false);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('experimental live pages');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('pdf-live')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate((flag) => localStorage.getItem(flag), FLAG)).toBe('1');
  });
});
