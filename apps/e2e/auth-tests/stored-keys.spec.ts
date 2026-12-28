import { test, expect } from '../fixtures';

/**
 * How people's keys for Zotero and git hosts are stored (ALDINE_SECRETS_KEY,
 * apps/server/test/stored-keys.test.mjs): /admin says when they are readable
 * and when this server cannot read them, and Account settings says the
 * second at the connection. This server sets no key, so the answers that
 * need one are put in on the way to the page.
 */
const ADMIN_EMAIL = 'admin@test.com';

test('the server check and Account settings say how stored keys fare', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.140' } });
  const page = await ctx.newPage();
  const reg = await page.request.post('/api/auth/register', { data: { email: ADMIN_EMAIL, password: 'password123', name: 'Admin' } });
  if (reg.ok()) {
    const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(ADMIN_EMAIL)}`)).json();
    const token = new URL(link, 'http://x').searchParams.get('confirm_email');
    expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
  } else {
    expect((await page.request.post('/api/auth/login', { data: { email: ADMIN_EMAIL, password: 'password123' } })).ok()).toBeTruthy();
  }
  const real = (await (await page.request.get('/api/admin/stats')).json()).storedKeys;
  expect(real).toEqual({ keySet: false, readable: expect.any(Number), unreadable: 0 });

  let storedKeys = { keySet: false, readable: 0, unreadable: 0 };
  await page.route('**/api/admin/stats', async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), storedKeys } });
  });
  await page.goto('/admin');
  await expect(page.getByTestId('admin-stats')).toBeVisible();
  await expect(page.getByTestId('admin-keys-readable')).toHaveCount(0);
  await expect(page.getByTestId('admin-keys-unreadable')).toHaveCount(0);
  storedKeys = { keySet: false, readable: 1, unreadable: 0 };
  await page.reload();
  await expect(page.getByTestId('admin-keys-readable')).toContainText('1 key for Zotero or a git host is stored readable, also in every backup. Set ALDINE_SECRETS_KEY to encrypt it.');
  storedKeys = { keySet: true, readable: 0, unreadable: 3 };
  await page.reload();
  await expect(page.getByTestId('admin-keys-unreadable')).toContainText('cannot read 3 keys for Zotero or a git host: ALDINE_SECRETS_KEY is not the one they were stored with');

  await page.route('**/api/remotes/connections', (route) => route.fulfill({ json: [{ provider: 'github', login: 'ada', unreadable: true }, { provider: 'gitlab', login: 'ada-l' }] }));
  await page.route('**/api/zotero/key*', (route) => route.fulfill({ json: { saved: true, userID: 7, username: 'ada', oauth: false, viaOAuth: false, unreadable: true } }));
  await page.goto('/');
  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  await settings.getByTestId('account-tab-connections').click();
  await expect(settings.getByTestId('account-git-github-unreadable')).toContainText('can no longer read the key it saved');
  await expect(settings.getByTestId('account-git-gitlab-unreadable')).toHaveCount(0);
  await expect(settings.getByTestId('account-zotero-unreadable')).toBeVisible();
  await expect(settings.getByTestId('account-git-github-disconnect')).toBeEnabled();
  await ctx.close();
});
