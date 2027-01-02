import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { expect, makesAccessible, test } from '../fixtures';
import { cleanup, createProject, openProject } from './helpers';

/**
 * "How it is read aloud": the reader over the accessible PDF's dialog. Its
 * web page is one the compiler's own code makes from a paper of its fixtures,
 * and the browser's voices are faked: a test ends each utterance itself.
 */
const ROOT = path.resolve(__dirname, '../../..');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SENTENCE = 'This takes two lines of text, so that there is a break\nsomewhere in it, and then it ends.';
const SOURCE = `\\documentclass{article}\n\\begin{document}\nWe listen to birds in towns. ${SENTENCE}\n\\end{document}\n`;

/** The web page of a paper of the fixtures, as the compiler writes it. */
function pageOf(paper: string): string {
  const require = createRequire(path.join(ROOT, 'package.json'));
  const access = path.join(ROOT, 'apps/compiler/access');
  const dir = path.join(ROOT, 'apps/server/test/fixtures/accessible', paper);
  const { tag } = require(path.join(access, 'tag.js'));
  const { Page: WebPage } = require(path.join(access, 'web.js'));
  const { each } = require(path.join(access, 'elements.js'));
  const made = tag({ pdf: fs.readFileSync(path.join(dir, 'main.pdf')), record: fs.readFileSync(path.join(dir, 'main.record')), dir, rootFile: 'main.tex', fonts: '/nonexistent', glyphs: null }).web;
  const pictures = new Map();
  each(made.doc, (x: { role: string }) => { if (x.role === 'Figure') pictures.set(x, { type: 'image/png', data: PNG, width: 160, height: 100 }); });
  return new WebPage(made, pictures).write(null);
}

const report = {
  passed: true, title: null, language: { tag: 'en-US', from: 'default' }, pages: { total: 1, equal: 1, standIn: [], different: [] },
  figures: [], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null,
  tables: [
    { file: 'main.tex', line: 2, page: 1, name: 'Tabularx.', cells: [['Bird']], rows: 6, columns: 3, head: { rows: 1, columns: [1] }, said: false, build: '', source: null },
    { file: 'main.tex', line: 3, page: 1, name: 'Regression.', cells: [['Town']], rows: 9, columns: 3, head: { rows: 2, columns: [1] }, said: false, build: '', source: null },
  ],
};
type FakeVoice = { name: string; lang: string; localService: boolean };
const ANNA: FakeVoice = { name: 'Anna', lang: 'en-US', localService: true };
const CLOUD: FakeVoice = { name: 'Cloud', lang: 'en-GB', localService: false };

/** What the page asked to have spoken is in `window.spoken`; `window.done()` ends the one being spoken. */
async function fakeVoices(page: Page, voices: FakeVoice[]) {
  await page.addInitScript((all) => {
    const w = window as unknown as Record<string, unknown>;
    const spoken: Array<Record<string, unknown>> = [];
    let now: any = null;
    class Utterance { text: string; constructor(text: string) { this.text = text; } }
    const list = all.map((v, i) => ({ ...v, default: i === 0, voiceURI: v.name }));
    const synth = {
      getVoices: () => list, resume() {}, pause() {}, addEventListener() {}, removeEventListener() {},
      speak(u: any) { now = u; spoken.push({ text: u.text, voice: u.voice?.name, lang: u.lang, rate: u.rate }); u.onstart?.(); },
      cancel() { const was = now; now = null; was?.onerror?.({ error: 'canceled' }); },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: Utterance });
    Object.assign(w, { spoken, done: () => { const was = now; now = null; was?.onend?.(); }, at: (letter: number) => now?.onboundary?.({ charIndex: letter }), isSpeaking: () => !!now });
  }, voices);
}
/**
 * One voice for all tabs, as Chromium has it (content/browser/speech/tts_controller_impl.cc):
 * an utterance waits while another is spoken, and cancel() of any page ends that
 * one and throws out what waits. An utterance goes on until it is cancelled.
 * Gives the page that is heard.
 */
async function sharedVoice(context: BrowserContext): Promise<() => Page | undefined> {
  const queue: Array<{ page: Page; n: number }> = [];
  const tell = ({ page, n }: { page: Page; n: number }, what: string) => page.evaluate(([k, w]) => (window as any).voiceSays(k, w), [n, what] as const).catch(() => {});
  await context.exposeBinding('voiceSpeak', ({ page }, n: number) => { if (queue.push({ page, n }) === 1) void tell(queue[0], 'start'); });
  await context.exposeBinding('voiceCancel', () => { for (const u of queue.splice(0)) void tell(u, 'canceled'); });
  await context.addInitScript(() => {
    const w = window as any;
    const all = new Map<number, any>();
    let now: any = null;
    const synth = {
      getVoices: () => voices, resume() {}, pause() {}, addEventListener() {}, removeEventListener() {},
      // knows its own page only
      get speaking() { return !!now; },
      speak(u: any) { now = u; all.set(all.size, u); w.voiceSpeak(all.size - 1); },
      cancel() { now = null; w.voiceCancel(); },
    };
    const voices = [{ name: 'Anna', lang: 'en-US', localService: true, default: true, voiceURI: 'Anna' }];
    w.voiceSays = (n: number, what: string) => { const u = all.get(n); if (what === 'start') { u.onstart?.(); return; } if (now === u) now = null; u.onerror?.({ error: what }); };
    Object.defineProperty(window, 'speechSynthesis', { value: synth });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { text: string; constructor(text: string) { this.text = text; } } });
  });
  return () => queue[0]?.page;
}
const spoken = (page: Page) => page.evaluate(() => (window as any).spoken.map((s: any) => s.text) as string[]);
const last = async (page: Page) => (await spoken(page)).at(-1);
const now = (page: Page) => page.locator('.reader__piece[data-now]');

async function openDialog(page: Page, request: APIRequestContext, html: string, voices: FakeVoice[] | null = [ANNA]): Promise<string> {
  const id = await createProject(request, 'Read aloud');
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: SOURCE } })).ok()).toBeTruthy();
  await makesAccessible(page);
  if (voices) await fakeVoices(page, voices);
  const at = (kind: string) => `/api/projects/${id}/output?branch=main&path=.aldine-out/x.${kind}`;
  await page.route(`**/api/projects/${id}/accessible`, (r) => r.fulfill({ status: 202, json: { job: 'j', state: 'running', step: '', elapsedMs: 0 } }));
  await page.route(`**/api/projects/${id}/accessible/j*`, (r) => r.fulfill({ json: { job: 'j', state: 'done', step: '', elapsedMs: 1, url: at('pdf'), web: at('html'), report } }));
  await page.route(`**/api/projects/${id}/output?**x.html`, (r) => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }));
  await openProject(page, id);
  await page.getByTestId('pdf-download').click();
  await page.getByTestId('download-accessible').click();
  return id;
}
async function openReader(page: Page, request: APIRequestContext, html: string, voices: FakeVoice[] | null = [ANNA]): Promise<string> {
  const id = await openDialog(page, request, html, voices);
  await page.getByTestId('accessible-read').click();
  await expect(page.getByTestId('reader-text')).toBeVisible();
  return id;
}

test.describe('how it is read aloud', () => {
  let id = '';
  test.afterEach(async ({ request }) => { if (id) await cleanup(request, id); id = ''; });

  test('plays, pauses, goes on and shows what is spoken', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    await expect(page.getByTestId('reader-status')).toHaveText('');
    // nothing is spoken before somebody asks for it
    expect(await spoken(page)).toEqual([]);
    const play = page.getByTestId('reader-play');
    await play.click();
    await expect(play).toHaveText('Pause');
    expect(await last(page)).toBe('Graphical Abstract');
    await expect(now(page)).toHaveText('Graphical Abstract');
    await page.evaluate(() => (window as any).done());
    await expect(now(page)).toContainText('Loud Birds in Towns');
    expect(await last(page)).toBe('Loud Birds in Towns mark open star');
    await page.getByTestId('reader-next').click();
    await page.getByTestId('reader-next').click();
    expect(await last(page)).toBe('Ada Example, Bob Sample');
    await page.getByTestId('reader-previous').click();
    expect(await last(page)).toBe('Note. open star Funded by nobody.');
    await play.click();
    await expect(play).toHaveText('Play');
    expect(await page.evaluate(() => (window as any).isSpeaking())).toBe(false);
    const before = (await spoken(page)).length;
    await page.getByTestId('reader-next').click();
    expect((await spoken(page)).length, 'a step while it is paused says nothing').toBe(before);

    // from any place, with the formula the voice is in
    await page.getByTestId('reader-formulas').click();
    await page.getByTestId('reader-entry').filter({ hasText: 'p is less than 0.05' }).click();
    await expect(now(page)).toHaveCount(0);
    await expect(page.locator('.reader__table [data-now]')).toBeInViewport();
    await page.getByTestId('reader-formula').filter({ hasText: 'n is greater than 0' }).first().click();
    expect(await last(page)).toBe('Require: n is greater than 0');
    await expect(now(page)).toBeInViewport();
    await page.evaluate(() => (window as any).at(12));
    await expect(page.locator('.reader__math[data-now]')).toHaveText(/n is greater than 0/);
    await page.getByTestId('reader-rate').selectOption('1.5');
    expect(await page.evaluate(() => (window as any).spoken.at(-1))).toMatchObject({ text: 'Require: n is greater than 0', rate: 1.5, voice: 'Anna' });

    // closing it ends the voice, and leads back to the dialog
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('accessible-reader')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).isSpeaking())).toBe(false);
    await expect(page.getByTestId('accessible-read')).toBeFocused();
  });

  test('a cell is heard with its names, and lists lead to headings, tables and figures', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    await expect(page.getByTestId('reader-count')).toHaveText('4 headings.');
    await page.getByTestId('reader-tables').click();
    await expect(page.getByTestId('reader-entry')).toHaveText(['Table 1: Tabularx.', 'Table 2: Regression.']);
    await page.getByTestId('reader-entry').first().click();
    const table = page.locator('.reader__place--table').first();
    await expect(table.getByTestId('reader-heard')).toHaveText(/This cell is heard as: Robin, What it does: sings in the morning/);
    await table.getByRole('cell', { name: '3', exact: true }).click();
    expect(await last(page)).toBe('Robin, n: 3');
    await expect(table.getByTestId('reader-heard')).toHaveText('This cell is heard as: Robin, n: 3');
    await page.getByTestId('reader-play').click();

    await page.getByTestId('reader-figures').click();
    await expect(page.getByTestId('reader-count')).toHaveText('3 figures, 3 without a description.');
    await page.getByTestId('reader-entry').nth(1).click();
    await expect(page.getByTestId('reader-figure').nth(1)).toBeInViewport();
    await expect(page.getByTestId('reader-figure').nth(1)).toContainText('Nobody has described this picture yet.');

    await page.getByTestId('reader-search').fill('GREATER than');
    await expect(page.getByTestId('reader-count')).toHaveText('2 sentences.');
    await page.getByTestId('reader-found').nth(1).click();
    await expect(now(page)).toHaveText(/while .* do/);
    await page.getByTestId('reader-search').press('Escape');
    await expect(page.getByTestId('reader-search')).toHaveValue('');
    await expect(page.getByTestId('accessible-reader')).toBeVisible();
  });

  test('works with the keyboard alone, and a checker finds nothing', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('reader-play')).toBeFocused();
    const text = page.getByTestId('reader-text');
    await text.focus();
    await page.keyboard.press('h');
    await expect(now(page)).toHaveText(/Loud Birds in Towns/);
    await expect(text).toBeFocused();
    await page.keyboard.press('h');
    await page.keyboard.press('h');
    await expect(now(page)).toHaveText(/1\. Introduction/);
    await page.keyboard.press('Shift+H');
    await expect(now(page)).toHaveText(/Abstract/);
    await page.keyboard.press('ArrowRight');
    await expect(now(page)).toHaveText(/We listen to birds/);
    await page.keyboard.press('Space');
    expect(await last(page)).toBe('We listen to birds in towns.');
    await page.keyboard.press('Space');
    await expect(page.getByTestId('reader-play')).toHaveText('Play');
    await page.keyboard.press('f');
    await expect(page.locator('.reader__table [data-now]')).toHaveCount(1);
    await page.keyboard.press('g');
    await expect(page.getByTestId('reader-figure').nth(1).locator('[data-now]')).toBeVisible();
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      for (const list of ['headings', 'formulas', 'figures']) {
        await page.getByTestId(`reader-${list}`).click();
        const axe = await new AxeBuilder({ page }).include('[data-testid="accessible-reader"]').analyze();
        expect(axe.violations.map((v) => `${theme} ${list} ${v.id}: ${v.nodes.map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' ')}`)).toEqual([]);
      }
    }
  });

  test('focus stays on something, and what is chosen is announced while no voice speaks', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    const focused = page.locator('.reader :focus');
    const step = page.getByTestId('reader-step');
    const live = page.getByTestId('accessible-reader').locator('[role="status"], [role="alert"], [aria-live]');
    // a heading gets focus itself: with its role and level a screen reader says it
    const heading = page.getByTestId('reader-entry').filter({ hasText: 'Introduction' });
    await heading.press('Enter');
    await expect(focused).toHaveText(/1\. Introduction/);
    await expect(focused).toHaveRole('heading');
    await expect(step).toHaveText('');
    await page.getByTestId('reader-search').fill('GREATER than');
    await page.getByTestId('reader-found').nth(1).press('Enter');
    await expect(focused).toHaveText(/while .* do/);

    // a step leaves focus on its button, and says the sentence
    await page.getByTestId('reader-search').fill('birds');
    await page.getByTestId('reader-search').press('Escape');
    await page.getByTestId('reader-entry').first().press('Enter');
    const [previous, next] = [page.getByTestId('reader-previous'), page.getByTestId('reader-next')];
    while (!(await previous.isDisabled())) await previous.press('Enter');
    await expect(previous).toBeFocused();
    await expect(step).toHaveText('Graphical Abstract');
    await expect(step).toHaveAttribute('role', 'status');
    await next.press('Enter');
    await expect(next).toBeFocused();
    await expect(step).toHaveText('Loud Birds in Towns mark open star');

    // the voice says it then, and nothing talks over it
    await page.getByTestId('reader-play').press('Enter');
    await expect(page.getByTestId('reader-play')).toBeFocused();
    await heading.press('Enter');
    expect(await last(page)).toMatch(/Introduction/);
    await expect(heading).toBeFocused();
    await next.press('Enter');
    await expect(step).toHaveText('');
    await expect(live).toHaveCount(0);

    // on a narrow screen the list goes away with the entry that was pressed
    await page.setViewportSize({ width: 390, height: 800 });
    const openList = page.getByTestId('reader-list-open');
    // a key pressed on what is not shown yet goes to what has focus
    await expect(openList).toBeVisible();
    await expect(heading).toBeHidden();
    await openList.press('Enter');
    await expect(heading).toBeVisible();
    await heading.press('Enter');
    await expect(heading).toBeHidden();
    await expect(page.getByTestId('reader-play')).toBeFocused();
    await page.getByTestId('reader-play').press('Enter');
    await openList.press('Enter');
    await expect(heading).toBeVisible();
    await heading.press('Enter');
    await expect(focused).toHaveText(/1\. Introduction/);
  });

  test('a step to a sentence with the same words is announced too', async ({ page, request }) => {
    const html = pageOf('elsarticle').replace('<main>', '<main>\n<p>The same words.</p>\n<p>The same words.</p>');
    id = await openReader(page, request, html);
    const words = page.getByTestId('reader-step').locator('p');
    await page.getByTestId('reader-next').press('Enter');
    await expect(words).toHaveText('The same words.');
    // a screen reader announces what is new in the document, not what stays there
    const first = await words.elementHandle();
    await page.getByTestId('reader-previous').press('Enter');
    await expect(page.getByTestId('reader-previous')).toBeDisabled();
    await expect(words).toHaveText('The same words.');
    expect(await first!.evaluate((el) => el.isConnected)).toBe(false);
  });

  test('leads to the line in the source', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    await page.getByTestId('reader-search').fill('This takes two lines');
    await page.getByTestId('reader-found').click();
    await page.getByTestId('reader-source').click();
    await expect(page.getByTestId('accessible-reader')).toHaveCount(0);
    await expect(page.getByTestId('accessible-dialog')).toHaveCount(0);
    await expect(page.locator('.cm-activeLine')).toContainText('We listen to birds in towns.');
    // the list is still there, and a place nobody finds is said to be one
    await page.getByTestId('accessible-back').click();
    await page.getByTestId('accessible-read').click();
    await page.getByTestId('reader-search').fill('Keywords');
    await page.getByTestId('reader-found').click();
    await page.getByTestId('reader-source').click();
    await expect(page.getByTestId('reader-status')).toHaveText('Aldine did not find this place in the source. Try the sentence before or after it.');
    // the report knows the line of a table
    await page.getByTestId('reader-search').fill('');
    await page.getByTestId('reader-tables').click();
    await page.getByTestId('reader-entry').first().click();
    await page.getByTestId('reader-source').click();
    await expect(page.locator('.cm-activeLine')).toContainText('\\begin{document}');
  });

  test('is a text without voices, and says when a voice is online', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'), []);
    await expect(page.getByTestId('reader-status')).toHaveText('This browser has no voices, so nothing is spoken here. The text shows what is read.');
    await expect(page.getByTestId('reader-play')).toBeDisabled();
    await expect(page.getByTestId('reader-voice')).toHaveCount(0);
    await page.getByTestId('reader-next').click();
    await expect(now(page)).toContainText('Loud Birds in Towns');
    await cleanup(request, id);
    await page.context().clearCookies();

    const other = await page.context().newPage();
    id = await openReader(other, request, pageOf('elsarticle'), [CLOUD, { name: 'Jean', lang: 'fr-FR', localService: true }]);
    await expect(other.getByTestId('reader-status')).toHaveText('There is only an online voice for English: when you press Play, your browser sends the text to the maker of the voice.');
    await expect(other.getByTestId('reader-voice').locator('option')).toHaveText(['Cloud (online)']);
    await cleanup(request, id);
    const third = await page.context().newPage();
    id = await openReader(third, request, pageOf('elsarticle'), [CLOUD, ANNA]);
    await expect(third.getByTestId('reader-voice')).toHaveValue('Anna');
    await expect(third.getByTestId('reader-status')).toHaveText('');
  });

  test('two tabs do not talk over each other, and nothing else is announced while it speaks', async ({ page, request }) => {
    id = await openReader(page, request, pageOf('elsarticle'));
    await page.getByTestId('reader-play').click();
    expect(await page.getByTestId('accessible-reader').locator('[role="status"], [role="alert"], [aria-live]').count()).toBe(0);
    const other = await page.context().newPage();
    const second = await openReader(other, request, pageOf('elsarticle'));
    await expect(page.getByTestId('reader-play'), 'opening one says nothing').toHaveText('Pause');
    await other.getByTestId('reader-play').click();
    await expect(page.getByTestId('reader-play')).toHaveText('Play');
    await expect(page.getByTestId('reader-status')).toHaveText('Another tab began to read aloud, so this one paused.');
    expect(await page.evaluate(() => (window as any).isSpeaking())).toBe(false);
    await expect(other.getByTestId('reader-play')).toHaveText('Pause');
    await cleanup(request, second);
  });

  test('a tab that takes over is heard, although the other one ends the voice of both', async ({ page, request }) => {
    test.setTimeout(90_000);
    const heard = await sharedVoice(page.context());
    id = await openReader(page, request, pageOf('elsarticle'), null);
    const other = await page.context().newPage();
    const second = await openReader(other, request, pageOf('elsarticle'), null);
    for (let round = 0; round < 4; round++) {
      for (const [tab, silent] of [[page, other], [other, page]]) {
        await tab.getByTestId('reader-play').click();
        await expect(silent.getByTestId('reader-play')).toHaveText('Play');
        await expect.poll(() => heard() === tab, 'the tab where Play was pressed is heard').toBe(true);
        await expect(tab.getByTestId('reader-play')).toHaveText('Pause');
      }
    }
    await page.getByTestId('reader-close').click();
    expect(heard() === other, 'closing the silent one leaves the other').toBe(true);
    await other.getByTestId('reader-close').click();
    await expect.poll(heard).toBeUndefined();
    await cleanup(request, second);
  });

  test('its code comes when it is opened, and it fits a narrow phone', async ({ page, request }) => {
    const scripts: string[] = [];
    page.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()); });
    const loaded = () => scripts.filter((s) => /AccessibleReader/.test(s)).length;
    id = await openDialog(page, request, pageOf('elsarticle'));
    await expect(page.getByTestId('accessible-read')).toBeVisible();
    expect(loaded()).toBe(0);
    await page.getByTestId('accessible-read').click();
    await expect(page.getByTestId('reader-text')).toBeVisible();
    expect(loaded()).toBe(1);
    await page.setViewportSize({ width: 320, height: 640 });
    const reader = page.getByTestId('accessible-reader');
    const fits = () => reader.evaluate((el) => [el, ...el.querySelectorAll('.reader, .reader__bar, .reader__side, .reader__text')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className));
    expect(await fits()).toEqual([]);
    await page.getByTestId('reader-list-open').click();
    await expect(page.getByTestId('reader-text')).toBeHidden();
    expect(await fits()).toEqual([]);
    await page.getByTestId('reader-tables').click();
    await page.getByTestId('reader-entry').first().click();
    await expect(page.locator('.reader__place--table').first()).toBeInViewport();
    expect(await fits()).toEqual([]);
  });

  test('a book of thousands of formulas opens at once and is there to its end', async ({ page, request }) => {
    const row = (i: number) => `<h2 id="h${i}">Part ${i}</h2><p>${Array.from({ length: 5 }, (_, k) => `The mill turns with <math alttext="omega sub ${i} squared plus ${k}"><msubsup><mi>ω</mi><mn>${i}</mn><mn>2</mn></msubsup><mo>+</mo><mn>${k}</mn></math> in the wind of that day, as the miller wrote it down.`).join(' ')}</p>`;
    await page.addInitScript(() => { (window as any).slow = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) (window as any).slow = Math.max((window as any).slow, e.duration); }).observe({ entryTypes: ['longtask'] }); });
    id = await openDialog(page, request, `<!DOCTYPE html><html lang="en"><head><title>x</title></head><body><main>${Array.from({ length: 1200 }, (_, i) => row(i)).join('\n')}</main></body></html>`);
    await page.evaluate(() => { (window as any).slow = 0; });
    await page.getByTestId('accessible-read').click();
    await expect(now(page)).toBeVisible();
    await page.getByTestId('reader-formulas').click();
    await expect(page.getByTestId('reader-count')).toHaveText('6,000 different formulas.');
    await page.getByTestId('reader-search').fill('omega sub 1199 squared plus 4');
    await page.getByTestId('reader-found').click();
    await expect(now(page)).toBeInViewport();
    await expect(page.getByTestId('reader-text')).toHaveAttribute('data-all', 'true', { timeout: 60_000 });
    await expect(now(page)).toBeInViewport();
    const slow = await page.evaluate(() => (window as any).slow as number);
    expect(slow, 'the longest time the page does not answer, in ms').toBeLessThan(5000);
  });

  test('a hostile page is text and nothing else', async ({ page, request }) => {
    const asked: string[] = [];
    page.on('request', (r) => { if (r.url().includes('evil')) asked.push(r.url()); });
    const evil = `<!DOCTYPE html><html lang="en"><head><title>x</title><script>window.evil=1</script><link rel="stylesheet" href="https://evil.example/a.css"></head><body onload="window.evil=2"><main>
<h1 id="a">Loaves<script>window.evil=3</script></h1>
<p onclick="window.evil=4">Flour <img src="x" onerror="window.evil=5" alt="a picture"> and <math alttext="x squared &lt;img src=x onerror=window.evil=6&gt;"><mi onclick="window.evil=7" href="javascript:window.evil=8">x</mi><annotation-xml encoding="text/html"><script>window.evil=9</script><img src="https://evil.example/p.png"></annotation-xml><mtext><img src=x onerror="window.evil=10">y</mtext></math> rise.</p>
<div class="pics"><img src="https://evil.example/b.png" alt="A mill"><img src="javascript:window.evil=11" alt="A wheel"></div>
<p><a href="javascript:window.evil=12">a link</a> <iframe src="https://evil.example"></iframe><svg><script>window.evil=13</script></svg></p></main></body></html>`;
    id = await openReader(page, request, evil);
    const text = page.getByTestId('reader-text');
    await expect(text).toContainText('x squared <img src=x onerror=window.evil=6>');
    await expect(text).toContainText('A mill');
    await expect(text.getByTestId('reader-formula').locator('mi')).toHaveText('x');
    await text.getByText('a link').click();
    expect(await text.evaluate((el) => ({
      tags: [...new Set([...el.querySelectorAll('*')].map((x) => x.localName))].filter((t) => !['div', 'p', 'span', 'math', 'mi', 'mtext'].includes(t)),
      attributes: [...el.querySelectorAll('*')].flatMap((x) => x.getAttributeNames()).filter((n) => /^on|href|src/.test(n)),
    }))).toEqual({ tags: [], attributes: [] });
    expect(await page.evaluate(() => (window as any).evil)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});
