import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { test, expect } from '../fixtures';

/**
 * "What changed since you last looked" (docs/SINCE_LAST_VISIT.md) with two
 * signed-in people and an assistant: when the line comes up, what the dialog
 * shows and leads to, and what does and does not count as having looked.
 * SINCE_SHOTS=<dir> also writes screenshots.
 */
const SHOTS = process.env.SINCE_SHOTS;
const shot = async (page: Page, name: string) => { if (!SHOTS) return; await page.waitForTimeout(600); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

const contrast = async (page: Page) => (await new AxeBuilder({ page }).include('[data-testid=since-dialog]').withRules(['color-contrast']).analyze()).violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')));

async function signUp(browser: Browser, name: string, ip: string, phone = false) {
  const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {}), extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  const email = `${name.split(' ')[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  expect((await page.request.post('/api/auth/confirm-email', { data: { token: new URL(link, 'http://x').searchParams.get('confirm_email') } })).ok()).toBeTruthy();
  return { ctx, page, api: page.request, email };
}

const MAIN = `\\documentclass{article}
\\begin{document}
\\section{Introduction}
Tides shape the coast.

${Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1} describes the harbour.\n`).join('\n')}
\\section{Results}
The harbour silts up slowly.
\\end{document}
`;

async function setup(browser: Browser, baseURL: string, n: number, phone = false) {
  const ada = await signUp(browser, 'Ada Lovelace', `203.0.113.${n}`, phone);
  const ben = await signUp(browser, 'Ben Okafor', `203.0.113.${n + 1}`);
  const { id } = await (await ada.api.post('/api/projects', { data: { name: 'Tides and harbours', files: { 'main.tex': MAIN, 'notes.tex': 'Notes.\n' } } })).json();
  expect((await ada.api.post(`/api/projects/${id}/share`, { data: { mode: 'private', collaborators: [ben.email] } })).ok()).toBeTruthy();
  const invites = await (await ben.api.get('/api/invitations')).json();
  expect((await ben.api.post(`/api/invitations/${invites.find((i: { project: { id: string } }) => i.project.id === id).id}/accept`)).ok()).toBeTruthy();
  const save = async (who: typeof ada, file: string, content: string, message: string) => {
    expect((await who.api.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: file, content } })).ok()).toBeTruthy();
    expect((await who.api.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message } })).ok()).toBeTruthy();
  };
  const { token } = await (await ada.api.post('/api/tokens', { data: { name: 'Since e2e' } })).json();
  const mcp = new Client({ name: 'aldine-e2e-auth', version: '0.0.0' });
  await mcp.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown>) => {
    const res = await mcp.callTool({ name, arguments: { project: id, ...args } });
    expect(res.isError, JSON.stringify(res.content)).not.toBe(true);
    return JSON.parse((res.content as Array<{ text: string }>)[0].text);
  };
  const open = async (page: Page) => {
    await page.goto(`/p/${id}`);
    await expect(page.locator('.cm-content')).toContainText('Tides', { timeout: 20_000 });
  };
  /** What the server answers before the page asks: the page's own answer may be gone by the time it is read. */
  const answer = async () => (await ada.api.get(`/api/projects/${id}/since-visit?branch=main`)).json();
  /** Opens the project and waits until the page has its answer, so a missing line is missing. */
  const reopen = async (page: Page) => {
    const now = await answer();
    const asked = page.waitForResponse((r) => r.url().includes('/since-visit?'));
    await open(page);
    await (await asked).finished();
    await page.waitForTimeout(300);
    return now;
  };
  const end = async () => {
    await mcp.close();
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    await ada.ctx.close();
    await ben.ctx.close();
  };
  return { ada, ben, id, save, call, open, answer, reopen, end };
}

test('coming back: the line, the changes, a jump to the text, and marked as seen', async ({ browser, baseURL }) => {
  test.slow();
  const { ada, ben, id, save, call, reopen, end } = await setup(browser, baseURL!, 101);
  const { page } = ada;
  const line = page.getByTestId('since-line');
  const dialog = page.getByTestId('since-dialog');
  try {
    // a first visit, and one's own edits, bring nothing up
    const recorded = page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    expect((await reopen(page)).first).toBe(true);
    await recorded;
    await expect(line).toHaveCount(0);
    await page.goto('/');
    await save(ada, 'notes.tex', 'Notes by Ada.\n', 'My notes');
    expect((await reopen(page)).count).toBe(0);
    await expect(line).toHaveCount(0);
    await page.goto('/');

    // Ben, an assistant, and a comment
    await save(ben, 'main.tex', MAIN.replace('silts up slowly', 'silts up within a decade'), 'Stronger claim');
    await call('edit_file', { path: 'main.tex', edits: [{ quote: 'Tides shape the coast.', replacement: 'Tides shape the coast and its harbours.' }], message: 'Tighten the first sentence' });
    const from = MAIN.indexOf('Paragraph 3 ');
    expect((await ben.api.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { quote: 'Paragraph 3 ', from, to: from + 12 }, body: 'Do we need this paragraph?' } })).ok()).toBeTruthy();

    await reopen(page);
    await expect(line).toHaveText(/^2 changes and 1 comment by Ben Okafor and an assistant since \d/);
    await expect(page.getByTestId('agent-away-review')).toHaveCount(0);
    // it takes no focus and covers nothing
    expect(await page.evaluate(() => !document.activeElement?.closest('[data-testid=since-line]'))).toBe(true);
    const [l, w] = [await line.boundingBox(), await page.locator('.workspace').boundingBox()];
    expect(l!.y + l!.height).toBeLessThanOrEqual(w!.y + 0.5);
    await shot(page, 'line-dark');

    // a reload keeps it; so does another device
    await reopen(page);
    await expect(line).toBeVisible();

    // by keyboard: the dialog opens, Escape closes it, the line is still there
    await line.getByTestId('since-show').focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    // not on a button: Enter again, or still held, dismisses nothing
    await expect(dialog.getByRole('heading', { level: 2 })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(line.getByTestId('since-show')).toBeFocused();

    // held down on Show changes: the dialog opens and stays
    await page.keyboard.down('Enter');
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await dialog.getByTestId('since-dialog-seen').focus();
    for (let i = 0; i < 5; i++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(dialog).toBeVisible();
    const file = dialog.getByTestId('since-file');
    await expect(file).toHaveCount(1);
    await expect(file).toHaveAttribute('data-path', 'main.tex');
    await expect(file).toContainText(/Ben Okafor/);
    await expect(file).toContainText(/for Ada Lovelace/);
    await expect(file.locator('.diff__add').last()).toContainText('silts up within a decade');
    await expect(file.getByText('diff --git')).toHaveCount(0);
    expect(await contrast(page)).toEqual([]);
    await shot(page, 'dialog-dark');
    await page.evaluate(() => { localStorage.setItem('aldine.theme', 'light'); document.documentElement.dataset.theme = 'light'; });
    // colours fade to their end first: in between no contrast is right
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)));
    expect(await contrast(page)).toEqual([]);
    await shot(page, 'dialog-light');

    // the jump
    await file.getByTestId('diff-jump').last().click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('.cm-line', { hasText: 'silts up within a decade' })).toBeInViewport({ timeout: 10_000 });
    await expect(line).toBeVisible();
    await shot(page, 'line-light');

    // a comment leads to its thread
    await line.getByTestId('since-show').click();
    await dialog.getByTestId('since-comment').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Do we need this paragraph?').first()).toBeVisible();

    // what arrives after the dialog was opened stays unseen
    await line.getByTestId('since-show').click();
    await expect(dialog).toBeVisible();
    await save(ben, 'notes.tex', 'Notes by Ben.\n', 'Late');
    await dialog.getByTestId('since-dialog-seen').click();
    await expect(line).toHaveCount(0);
    await reopen(page);
    await expect(line).toHaveText(/^1 change by Ben Okafor since/);
    await line.getByTestId('since-seen').click();
    await expect(line).toHaveCount(0);
    expect((await reopen(page)).count).toBe(0);
    await expect(line).toHaveCount(0);
  } finally { await end(); }
});

test('a background tab swallows nothing, and two tabs agree', async ({ browser, baseURL }) => {
  test.slow();
  const { ada, ben, id, save, open, reopen, end } = await setup(browser, baseURL!, 111);
  const { page } = ada;
  const line = page.getByTestId('since-line');
  try {
    const recorded = page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await reopen(page);
    await recorded;
    await page.goto('/');
    await save(ben, 'notes.tex', 'Notes by Ben.\n', 'Ben edits');

    // opened behind another tab, then closed: it never asked, and never marked
    const back = await ada.ctx.newPage();
    await back.addInitScript(() => {
      Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
      document.hasFocus = () => false;
    });
    const calls: string[] = [];
    back.on('request', (r) => { if (r.url().includes('since-visit')) calls.push(`${r.method()} ${r.url()}`); });
    await open(back);
    await back.waitForTimeout(1500);
    await back.close();
    expect(calls).toEqual([]);

    // opened for a moment and closed: still there
    await reopen(page);
    await expect(line).toBeVisible();
    const second = await ada.ctx.newPage();
    await reopen(second);
    await expect(second.getByTestId('since-line')).toBeVisible();
    await second.getByTestId('since-seen').click();
    await expect(second.getByTestId('since-line')).toHaveCount(0);
    // the first tab learns of it when it is used again
    await page.evaluate(() => {
      const has = document.hasFocus.bind(document);
      document.hasFocus = () => false;
      window.dispatchEvent(new Event('blur'));
      document.hasFocus = has;
      document.hasFocus = () => true;
      window.dispatchEvent(new Event('focus'));
    });
    await expect(line).toHaveCount(0);

    // Ben's own mark is his: nobody else is told
    const raw = await (await ben.api.get(`/api/projects/${id}`)).text();
    expect(raw).not.toMatch(/since:|lastLooked/);
  } finally { await end(); }
});

test('at work: what others do waits without a word for the next return', async ({ browser, baseURL }) => {
  test.slow();
  const { ada, ben, save, open, answer, reopen, end } = await setup(browser, baseURL!, 131);
  const { page } = ada;
  const line = page.getByTestId('since-line');
  await page.clock.install();
  const minute = async () => { await page.mouse.move(500 + Math.random() * 50, 400); await page.clock.runFor(61_000); };
  try {
    const recorded = page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await open(page);
    await recorded;
    await save(ben, 'main.tex', MAIN.replace('silts up slowly', 'silts up within a decade'), 'Stronger claim');
    await expect(page.locator('.cm-content')).toContainText('Tides');
    for (let i = 0; i < 7; i++) await minute();
    // another window for a moment
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(500);
    await expect(line).toHaveCount(0);
    expect((await answer()).count).toBe(1);
    // back after a coffee
    await page.clock.runFor(11 * 60_000);
    await expect(line).toHaveCount(0);
    await page.mouse.move(450, 380);
    await expect(line).toHaveText(/^1 change by Ben Okafor since/);
    await reopen(page);
    await expect(line).toBeVisible();
  } finally { await end(); }
});

test('on a phone the line wraps, and the dialog fits', async ({ browser, baseURL }) => {
  test.slow();
  const { ada, ben, save, call, reopen, end } = await setup(browser, baseURL!, 121, true);
  const { page } = ada;
  try {
    const recorded = page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await reopen(page);
    await recorded;
    await page.goto('/');
    await save(ben, 'main.tex', MAIN.replace('silts up slowly', 'silts up within a decade'), 'Stronger claim');
    await save(ben, 'aldine-response.sty', '% a response letter\n', 'Start a revision round');
    await call('edit_file', { path: 'main.tex', edits: [{ quote: 'Paragraph 60 describes', replacement: 'Paragraph 60 covers' }], message: 'Shorter word' });
    await reopen(page);
    const line = page.getByTestId('since-line');
    await expect(line).toBeVisible();
    for (const b of ['since-show', 'since-seen']) expect((await line.getByTestId(b).boundingBox())!.height).toBeGreaterThanOrEqual(36);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await shot(page, 'phone-line');
    await page.setViewportSize({ width: 320, height: 640 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await shot(page, 'narrow-line');
    await line.getByTestId('since-show').click();
    const dialog = page.getByTestId('since-dialog');
    await expect(dialog.locator('.diff__add').first()).toBeVisible();
    // Aldine's own style file is last, and folded
    await expect(dialog.getByTestId('since-file').last()).toHaveAttribute('data-path', 'aldine-response.sty');
    await expect(dialog.getByTestId('since-file').last().getByRole('button', { expanded: false })).toBeVisible();
    await expect(dialog.getByTestId('since-file').last().locator('.diff')).toHaveCount(0);
    const rows = async () => new Set(await dialog.locator('.since__actions button').evaluateAll((all) => all.map((b) => Math.round(b.getBoundingClientRect().top)))).size;
    await expect(dialog.locator('.since__actions button')).toHaveCount(4);
    expect(await rows()).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    for (const b of await dialog.locator('.since__actions button').all()) {
      const { x, width } = (await b.boundingBox())!;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(320);
    }
    await shot(page, 'narrow-dialog');
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await rows()).toBeLessThanOrEqual(2);
    await shot(page, 'phone-dialog');
    await dialog.getByTestId('diff-jump').first().click();
    await expect(page.locator('.cm-line', { hasText: 'silts up within a decade' })).toBeInViewport({ timeout: 10_000 });
    await shot(page, 'phone-jumped');
  } finally { await end(); }
});

test('one notice for the same edits of an assistant, and reviewed ones are not told again', async ({ browser, baseURL }) => {
  test.slow();
  const [a, b] = await Promise.all([setup(browser, baseURL!, 141), setup(browser, baseURL!, 151)]);
  const [here, there] = [a.ada.page, b.ada.page];
  const line = here.getByTestId('since-line');
  const notice = here.getByTestId('agent-session-review');
  const edit = (p: typeof a, quote: string, replacement: string) => p.call('edit_file', { path: 'main.tex', edits: [{ quote, replacement }], message: 'Reword' });
  const ended = (p: typeof a) => expect.poll(async () => (await (await p.ada.api.get(`/api/projects/${p.id}/agent-activity?branch=main`)).json()).sessionActive, { timeout: 90_000 }).toBe(false);
  try {
    for (const p of [a, b]) {
      const recorded = p.ada.page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
      await p.reopen(p.ada.page);
      await recorded;
    }
    // one comes back within the minute of an edit, the other is there while it is made
    await here.goto('/');
    await edit(a, 'Tides shape the coast.', 'Tides shape every coast.');
    await a.reopen(here);
    await expect(line).toHaveText(/^1 change by an assistant since/);
    await expect(here.getByTestId('presence-agent')).toBeVisible();
    await edit(a, 'silts up slowly', 'silts up');
    await edit(b, 'silts up slowly', 'silts up');
    await expect(there.getByTestId('presence-agent')).toBeVisible();

    await Promise.all([ended(a), ended(b)]);
    // the line takes the edits made since; no second notice
    await expect(line).toHaveText(/^2 changes by an assistant since/, { timeout: 20_000 });
    await here.waitForTimeout(3000);
    await expect(notice).toHaveCount(0);
    await line.getByTestId('since-seen').click();
    await expect(line).toHaveCount(0);
    await a.reopen(here);
    await expect(line).toHaveCount(0);
    await expect(here.getByTestId('agent-away-review')).toHaveCount(0);

    // no line was up there: the notice comes, and what was reviewed is seen
    const counted = there.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await there.getByTestId('agent-session-review').click({ timeout: 20_000 });
    await expect(there.getByTestId('agent-review-modal')).toBeVisible();
    await (await counted).finished();
    expect((await b.reopen(there)).count).toBe(0);
    await expect(there.getByTestId('since-line')).toHaveCount(0);
  } finally { await Promise.all([a.end(), b.end()]); }
});

test('on a phone, a comment opened from the changes shows its thread, not the text over it', async ({ browser, baseURL }) => {
  test.slow();
  const { ada, ben, id, reopen, end } = await setup(browser, baseURL!, 131, true);
  const { page } = ada;
  try {
    const recorded = page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await reopen(page);
    await recorded;
    await page.goto('/');
    const from = MAIN.indexOf('Paragraph 3 ');
    const c = await (await ben.api.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { quote: 'Paragraph 3 ', from, to: from + 12 }, body: 'Do we need this paragraph?' } })).json();
    await reopen(page);
    await page.getByTestId('since-show').click();
    await page.getByTestId('since-dialog').getByTestId('since-comment').click();
    const card = page.getByTestId(`comment-${c.id}`);
    await expect(card).toBeInViewport({ timeout: 10_000 });
    await page.waitForTimeout(800);
    await expect(card).toBeInViewport();
    await expect(card).toHaveAttribute('aria-current', 'true');
  } finally { await end(); }
});
