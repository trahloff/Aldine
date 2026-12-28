import { test, expect, takeBlocked } from '../fixtures';
import type { Browser, Page } from '@playwright/test';
import { openPluginTab } from '../tests/helpers';

/**
 * A server with a plugin of its own that loads something from elsewhere
 * (fixtures/own-plugins, on the third server of playwright.auth.config.ts):
 * with ALDINE_CSP unset the policy is only reported there, and the plugin
 * works as it did before there was one.
 */
const ORIGIN = process.env.ALDINE_AUTH_LOGOUT_URL || `http://localhost:${Number(process.env.E2E_AUTH_LOGOUT_PORT || 3211)}`;
test.skip(!!process.env.ALDINE_AUTH_URL && !process.env.ALDINE_AUTH_LOGOUT_URL, 'needs a server with the fixture plugin (ALDINE_AUTH_LOGOUT_URL)');

async function editorWithPlugin(browser: Browser): Promise<{ page: Page; id: string }> {
  const ctx = await browser.newContext({ baseURL: ORIGIN, extraHTTPHeaders: { 'x-forwarded-for': `198.20.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}` } });
  const page = await ctx.newPage();
  const cors = { 'access-control-allow-origin': '*' };
  await page.route('https://plugins.example/**', (r) => r.fulfill(r.request().url().endsWith('.js')
    ? { contentType: 'text/javascript', headers: cors, body: 'export default "script here";' }
    : { contentType: 'text/plain', headers: cors, body: 'data here' }));
  const email = `plugin${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Ada' } })).ok()).toBeTruthy();
  const { id } = await (await page.request.post('/api/projects', { data: { name: 'Own plugin' } })).json();
  return { page, id };
}

async function load(page: Page): Promise<void> {
  await openPluginTab(page, 'from-elsewhere');
  await page.getByTestId('from-elsewhere-load').click();
}

/** The browser's words reach the test after the page has its answer. */
async function namesBoth(): Promise<void> {
  const named: string[] = [];
  await expect.poll(() => {
    named.push(...takeBlocked());
    return ['widget.js', 'data'].filter((what) => named.some((n) => n.includes('Policy event') && n.includes(`https://plugins.example/${what}`)));
  }).toEqual(['widget.js', 'data']);
}

test('an operator’s own plugin goes on loading from elsewhere, and the console names what the policy would block', async ({ browser }) => {
  const { page, id } = await editorWithPlugin(browser);
  const res = await page.goto(`/p/${id}`);
  expect(res!.headers()['content-security-policy']).toBe("frame-ancestors 'none'");
  await load(page);
  await expect(page.getByTestId('from-elsewhere-result')).toHaveText('script here, data here');
  await namesBoth();
  await page.context().close();
});

test('the same plugin is stopped where the policy is enforced, and works again with its origin allowed', async ({ browser }) => {
  const { page, id } = await editorWithPlugin(browser);
  let allow = '';
  // what ALDINE_CSP=on and ALDINE_CSP_ALLOW send (apps/server/test/csp.test.mjs)
  await page.route(`${ORIGIN}/p/${id}`, async (route) => {
    const r = await route.fetch();
    const { 'content-security-policy-report-only': policy, ...rest } = r.headers();
    await route.fulfill({ response: r, headers: { ...rest, 'content-security-policy': policy.replace(/(script-src|connect-src) [^;]*/g, (d) => `${d}${allow}`) } });
  });
  await page.goto(`/p/${id}`);
  await load(page);
  await expect(page.getByTestId('from-elsewhere-result')).toHaveText('no script, no data');
  await namesBoth();
  allow = ' https://plugins.example';
  await page.reload();
  takeBlocked(); // what was still said about the page before
  await load(page);
  await expect(page.getByTestId('from-elsewhere-result')).toHaveText('script here, data here');
  await page.context().close();
});
