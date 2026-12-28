import { test, expect, choseSource } from '../fixtures';
import { openPluginTab } from '../tests/helpers';

/**
 * ALDINE_OUTSIDE_SERVICES=off (docs/OUTSIDE_SERVICES.md) takes off the page
 * what needs an outside service: the paper search and the look-up in
 * References, the Zotero panel and the Zotero key in Account settings. What
 * is sent is counted in apps/server/test/outside-services.test.mjs; this
 * server has the setting on, so its answers are changed on the way.
 */
test('without outside services, the page offers no paper search and no Zotero', async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.150' } });
  const page = await ctx.newPage();
  await choseSource(page);
  const email = `u${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Ada' } })).ok()).toBeTruthy();
  const { id } = await (await page.request.post('/api/projects', { data: { name: 'Closed' } })).json();

  let off = false;
  await page.route('**/api/auth/me', async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, json: { ...(await res.json()), ...(off ? { outside: false } : {}) } }); });
  await page.route('**/api/references/status', async (route) => { if (off) await route.fulfill({ json: { outside: false } }); else await route.continue(); });
  await page.route('**/api/plugins', async (route) => {
    const res = await route.fetch();
    const list = await res.json();
    await route.fulfill({ response: res, json: off ? list.map((p: { id: string }) => (p.id === 'zotero' ? { ...p, enabled: false } : p)) : list });
  });
  const asked: string[] = [];
  page.on('request', (r) => { if (/\/api\/(zotero|references\/search)/.test(r.url())) asked.push(r.url()); });

  await page.goto(`/p/${id}`);
  await openPluginTab(page, 'references');
  await expect(page.getByTestId('reference-search')).toBeVisible();
  await openPluginTab(page, 'zotero');
  await expect(page.getByTestId('zotero-panel')).toBeVisible();
  await openPluginTab(page, 'references');

  off = true;
  asked.length = 0;
  await page.reload();
  await openPluginTab(page, 'references');
  await expect(page.getByTestId('cite-find-off')).toContainText('does not connect to outside services');
  await expect(page.getByTestId('reference-search')).toHaveCount(0);
  await expect(page.getByTestId('reference-add')).toHaveCount(0);
  await expect(page.getByTestId('cite-import-zotero')).toHaveCount(0);
  // a panel without room for a tab of its own is in More
  const more = page.getByTestId('tab-more');
  if (await more.isVisible()) await more.click();
  await expect(page.getByTestId('tab-plugin:zotero')).toHaveCount(0);

  await page.goto('/');
  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  await settings.getByTestId('account-tab-connections').click();
  await expect(settings.getByTestId('account-git-hosts')).toBeVisible();
  await expect(settings.getByTestId('account-zotero')).toHaveCount(0);
  expect(asked).toEqual([]);
  await ctx.close();
});
