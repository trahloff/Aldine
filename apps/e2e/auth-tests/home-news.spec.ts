import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Browser, Page } from '@playwright/test';
import { test, expect } from '../fixtures';

/**
 * What is new in a paper's comments, on Home (docs/SINCE_LAST_VISIT.md): a
 * co-author's comment that mentions nobody. HOME_NEWS_SHOTS=<dir> also
 * writes screenshots.
 */
const SHOTS = process.env.HOME_NEWS_SHOTS;
const shot = async (page: Page, name: string) => { if (!SHOTS) return; await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

async function signUp(browser: Browser, name: string, ip: string) {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  const email = `${name.split(' ')[0].toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  expect((await page.request.post('/api/auth/confirm-email', { data: { token: new URL(link, 'http://x').searchParams.get('confirm_email') } })).ok()).toBeTruthy();
  return { ctx, page, api: page.request, email };
}

const MAIN = '\\documentclass{article}\n\\begin{document}\nTides shape the coast.\n\nThe harbour silts up slowly.\n\\end{document}\n';

async function setup(browser: Browser, n: number) {
  const ada = await signUp(browser, 'Ada Lovelace', `203.0.114.${n}`);
  const ben = await signUp(browser, 'Ben Okafor', `203.0.114.${n + 1}`);
  const { id } = await (await ada.api.post('/api/projects', { data: { name: 'Tides and harbours', files: { 'main.tex': MAIN } } })).json();
  expect((await ada.api.post(`/api/projects/${id}/share`, { data: { mode: 'private', collaborators: [ben.email] } })).ok()).toBeTruthy();
  const invites = await (await ben.api.get('/api/invitations')).json();
  expect((await ben.api.post(`/api/invitations/${invites.find((i: { project: { id: string } }) => i.project.id === id).id}/accept`)).ok()).toBeTruthy();
  const say = async (body: string, more: object = {}) => {
    const quote = 'The harbour';
    const from = MAIN.indexOf(quote);
    const res = await ben.api.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { quote, from, to: from + quote.length }, body, ...more } });
    expect(res.ok(), await res.text()).toBeTruthy();
    return res.json();
  };
  /** Ada looks at the paper with nothing new in it, which sets her mark. */
  const firstLook = async () => {
    const recorded = ada.page.waitForResponse((r) => r.url().endsWith('/since-visit/seen'));
    await ada.page.goto(`/p/${id}`);
    await expect(ada.page.locator('.cm-content')).toContainText('Tides', { timeout: 20_000 });
    await (await recorded).finished();
  };
  /** By the button of the page: no reload. */
  const home = async () => {
    const listed = ada.page.waitForResponse((r) => /\/api\/projects$/.test(r.url()));
    await ada.page.getByTestId('back-to-projects').click();
    await (await listed).finished();
    await expect(ada.page.getByTestId(`open-${id}`)).toBeVisible();
  };
  const end = async () => {
    await ada.api.delete(`/api/projects/${id}?permanent=1`);
    await ada.ctx.close();
    await ben.ctx.close();
  };
  return { ada, ben, id, say, firstLook, home, end };
}

test('a co-author\'s comment without a mention shows on Home, leads to it, and goes when marked as seen', async ({ browser }) => {
  test.slow();
  const { ada, ben, id, say, firstLook, home, end } = await setup(browser, 11);
  const { page } = ada;
  const news = page.getByTestId(`news-${id}`);
  try {
    // never looked at: its history is not new
    await say('From before');
    await page.goto('/');
    await expect(page.getByTestId(`open-${id}`)).toBeVisible();
    await expect(news).toHaveCount(0);

    await firstLook();
    await say('Is this still true?');
    await say('Cite someone here.');
    await say('Which harbour?', { decision: { question: 'Which harbour do we mean?', options: [{ label: 'The old one' }, { label: 'The new one' }] } });
    await home();
    await expect(news).toHaveText('2 new comments, 1 open question in Tides and harbours');
    await expect(page.getByRole('link', { name: '2 new comments, 1 open question in Tides and harbours' })).toHaveCount(1);
    await expect(page.getByTestId(`open-${id}`)).toHaveAccessibleDescription(/^2 new comments, 1 open question /);
    // looking at Home is not reading
    await page.reload();
    await expect(news).toHaveText(/^2 new comments, 1 open question/);

    // both themes, a phone and a narrow one
    for (const theme of ['dark', 'light']) {
      await page.evaluate((t) => { localStorage.setItem('aldine.theme', t); document.documentElement.dataset.theme = t; }, theme);
      expect((await new AxeBuilder({ page }).include(`[data-testid=project-card-${id}]`).withRules(['color-contrast', 'link-name', 'target-size']).analyze()).violations.map((v) => v.id)).toEqual([]);
      await shot(page, `home-${theme}`);
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        // the toolbar takes its phone form a moment after the resize
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const card = (await page.getByTestId(`project-card-${id}`).boundingBox())!;
        const line = (await news.boundingBox())!;
        expect(line.x).toBeGreaterThanOrEqual(card.x - 0.5);
        expect(line.x + line.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
        await shot(page, `home-${theme}-${width}`);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    }

    // by keyboard: the next stop after the paper; it opens on the comments
    await page.getByTestId(`open-${id}`).focus();
    await page.keyboard.press('Tab');
    await expect(news).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByTestId('since-dialog');
    await expect(dialog.getByTestId('since-comment')).toHaveCount(3, { timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`/p/${id}$`));
    await expect(page.getByTestId('since-line')).toHaveText(/^2 comments and 1 open question by Ben Okafor since/);
    await shot(page, 'dialog');
    await dialog.getByTestId('since-comment').filter({ hasText: 'Is this still true?' }).click();
    await expect(page.locator('[data-comment-card]').filter({ hasText: 'Is this still true?' }).first()).toBeVisible();

    // one of three read: Home still says what the line says
    await home();
    await expect(news).toHaveText(/^2 new comments, 1 open question/);
    await news.click();
    await dialog.getByTestId('since-dialog-seen').click();
    // straight back, without waiting for the server
    await page.getByTestId('back-to-projects').click();
    await expect(page.getByTestId(`open-${id}`)).toBeVisible();
    await expect(news).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId(`open-${id}`)).toBeVisible();
    await page.waitForTimeout(500);
    await expect(news).toHaveCount(0);

    // Ben is not told of his own
    await ben.page.goto('/');
    await expect(ben.page.getByTestId(`open-${id}`)).toBeVisible();
    await expect(ben.page.getByTestId(`news-${id}`)).toHaveCount(0);
  } finally { await end(); }
});

test('opening every new comment is reading them: the line and Home let go without a button', async ({ browser }) => {
  test.slow();
  const { ada, id, say, firstLook, home, end } = await setup(browser, 21);
  const { page } = ada;
  const news = page.getByTestId(`news-${id}`);
  try {
    await firstLook();
    const c = await say('Only this one.');
    await home();
    await expect(news).toHaveText(/^1 new comment in/);
    await news.click();
    await page.getByTestId('since-dialog').getByTestId('since-comment').click();
    await expect(page.getByTestId(`comment-${c.id}`)).toBeVisible();
    await expect(page.getByTestId('since-line')).toHaveCount(0);
    await home();
    await expect(news).toHaveCount(0);
    // the next one is new again
    await say('And another.');
    await page.reload();
    await expect(news).toHaveText(/^1 new comment in/);
  } finally { await end(); }
});

test('news that was not in front of the person stays: a passing caret, a filtered card', async ({ browser }) => {
  test.slow();
  const { ada, id, say, firstLook, home, end } = await setup(browser, 31);
  const { page } = ada;
  const news = page.getByTestId(`news-${id}`);
  const line = page.getByTestId('since-line');
  const click = (text: string) => page.locator('.cm-line', { hasText: text }).click({ position: { x: 40, y: 8 } });
  try {
    await firstLook();
    const c = await say('Unread');
    await page.reload();
    await expect(line).toBeVisible();
    await page.getByTestId('tab-review').click();
    await expect(page.getByTestId(`comment-${c.id}`)).toBeVisible();
    await click('Tides shape');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(2500);
    await expect(line).toBeVisible();
    await page.getByTestId('review-filter').click();
    await page.getByTestId('review-filter-mine').click();
    await expect(page.getByTestId(`comment-${c.id}`)).toHaveCount(0);
    await click('The harbour');
    await page.waitForTimeout(2500);
    await expect(line).toBeVisible();

    // read, and gone before the server has answered: Home waits for it
    await home();
    await news.click();
    await expect(page.getByTestId('since-comment')).toBeVisible();
    await page.route(/since-visit\?/, async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    const asked = page.waitForRequest(/since-visit\?/);
    await page.getByTestId('since-dialog').getByTestId('since-comment').click();
    await asked;
    await page.getByTestId('back-to-projects').click();
    await expect(page.getByTestId(`open-${id}`)).toBeVisible();
    await expect(news).toHaveCount(0);
  } finally { await end(); }
});
