import { test, expect } from '../fixtures';

/** Unique email per run so re-runs don't collide with the persisted user store. */
const uniq = (tag: string) => `${tag}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

/** The auth stack is started with ALDINE_ADMIN_EMAILS=admin@test.com (see
 *  playwright.auth.config.ts); a re-run finds that account already registered. */
const ADMIN_EMAIL = 'admin@test.com';

/** Register (first run) or sign in (re-run against the persisted store); the
 *  page shares the request context's cookie jar, so the UI is signed in after. */
async function signIn(page: import('@playwright/test').Page, email: string, name: string) {
  const reg = await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } });
  if (reg.ok()) {
    // The admin list ignores an address until it is confirmed (ALDINE_TEST_HOOKS hands over the logged link).
    const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
    const token = new URL(link, 'http://x').searchParams.get('confirm_email');
    expect((await page.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
  } else {
    const login = await page.request.post('/api/auth/login', { data: { email, password: 'password123' } });
    expect(login.ok()).toBeTruthy();
  }
  await page.goto('/');
  await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
}

/** A researcher at the mock ORCID (mock-orcid.mjs) no earlier run used. */
async function orcidPersona(): Promise<{ code: string }> {
  const digits = `${Date.now()}${Math.floor(Math.random() * 1e4)}`.padStart(15, '0').slice(-12);
  const p = { code: `a${digits}`, orcid: `0009-${digits.slice(0, 4)}-${digits.slice(4, 8)}-${digits.slice(8, 12)}`, name: 'Admin-listed Researcher', email: null };
  const res = await fetch(`http://localhost:${Number(process.env.E2E_AUTH_MOCK_PORT || 4929)}/__personas`, { method: 'POST', body: JSON.stringify(p) });
  expect(res.ok, 'the mock ORCID took the persona').toBeTruthy();
  return p;
}

test.describe('server admin', () => {
  test('the support contact set on /admin reaches the sign-in page and the account menu (#288)', async ({ page, browser }) => {
    await signIn(page, ADMIN_EMAIL, 'Admin');
    try {
      await page.goto('/admin');
      const card = page.getByTestId('admin-support');
      await expect(card).toBeVisible();
      // the row shows the contact; Edit opens the field in place, focused
      await card.getByTestId('admin-support-edit').click();
      await expect(card.getByTestId('admin-support-input')).toBeFocused();
      await card.getByTestId('admin-support-input').fill('javascript:alert(1)');
      await card.getByTestId('admin-support-save').click();
      await expect(card.getByTestId('admin-support-error')).toHaveText('Enter an email address or a link that starts with https://');

      await card.getByTestId('admin-support-input').fill('mailto:latex-help@example.org');
      await card.getByTestId('admin-support-save').click();
      await expect(page.getByTestId('admin-support-message')).toHaveText('Saved. People see latex-help@example.org after their next page load.');
      await expect(card.getByTestId('admin-support-value')).toHaveText('latex-help@example.org');
      await expect(card.getByTestId('admin-support-input')).toHaveCount(0);
      await expect(card.getByTestId('admin-support-edit')).toBeFocused();

      const visitor = await browser.newContext();
      const anon = await visitor.newPage();
      await anon.goto('/');
      await expect(anon.getByTestId('operator-support')).toHaveAttribute('href', 'mailto:latex-help@example.org');
      await expect(anon.getByTestId('operator-name')).toHaveCount(0);
      await expect(anon.getByTestId('wordmark').first()).toBeVisible();
      await visitor.close();

      await page.goto('/');
      await page.getByTestId('account-menu').click();
      await expect(page.getByTestId('get-help')).toBeVisible();
      await page.keyboard.press('Escape');

      const plain = await browser.newContext();
      const other = await plain.newPage();
      await signIn(other, uniq('plain-support'), 'Plain');
      expect((await other.request.put('/api/admin/instance', { data: { support: 'evil@example.org' } })).status()).toBe(403);
      await plain.close();

      await page.goto('/admin');
      await page.getByTestId('admin-support-edit').click();
      await expect(page.getByTestId('admin-support-input')).toHaveValue('latex-help@example.org');
      await page.getByTestId('admin-support-clear').click();
      await expect(page.getByTestId('admin-support-message')).toHaveText('Cleared. People see no support contact.');
    } finally {
      await page.request.put('/api/admin/instance', { data: { support: '' } });
    }
    await page.goto('/');
    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('open-about')).toBeVisible();
    await expect(page.getByTestId('get-help')).toHaveCount(0);
  });

  test('a regular account gets no link, no page, and 403 from the API', async ({ page }) => {
    await signIn(page, uniq('plain'), 'Plain');
    await expect(page.getByTestId('account-menu')).toBeVisible();
    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('user-name')).toBeVisible();
    await expect(page.getByTestId('admin-link')).toHaveCount(0);
    await page.keyboard.press('Escape');

    const denied = await page.request.get('/api/admin/stats');
    expect(denied.status()).toBe(403);

    await page.goto('/admin');
    await expect(page.getByTestId('admin-denied')).toBeVisible();
    await expect(page.getByTestId('admin-page')).toHaveCount(0);
  });

  test('the allow-listed account sees counts and the accounts table', async ({ page, browser }) => {
    // One more account guarantees the table has somebody besides the admin;
    // it connects ORCID, so its Sign-in column lists both ways in.
    const other = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.88' } });
    const otherEmail = uniq('other');
    await other.request.post('/api/auth/register', { data: { email: otherEmail, password: 'password123', name: 'Other' } });
    await other.request.post('/api/projects', { data: { name: 'Counted' } });
    const persona = await orcidPersona();
    const start = await other.request.post('/api/auth/sign-in-methods/orcid', { data: {} });
    expect(start.ok(), 'connect starts').toBeTruthy();
    const otherPage = await other.newPage();
    await otherPage.goto((await start.json()).url);
    await otherPage.getByTestId(`persona-${persona.code}`).click();
    await expect(otherPage.getByTestId('sign-in-method-orcid-disconnect')).toBeVisible({ timeout: 15_000 });
    await other.close();

    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('admin-link').click();
    await expect(page.getByTestId('admin-page')).toBeVisible();

    const total = Number(await page.getByTestId('stat-users-total').locator('.admin__stat-value').textContent());
    expect(total).toBeGreaterThanOrEqual(2);
    const active = Number(await page.getByTestId('stat-users-active7d').locator('.admin__stat-value').textContent());
    expect(active).toBeGreaterThanOrEqual(2);
    expect(active).toBeLessThanOrEqual(total);

    const rows = page.getByTestId('admin-user-row');
    await expect(rows.filter({ hasText: otherEmail })).toHaveCount(1);
    await expect(rows.filter({ hasText: otherEmail })).toContainText('1'); // owns one project
    await expect(rows.filter({ hasText: ADMIN_EMAIL })).toContainText('admin');
    await expect(rows.filter({ hasText: otherEmail }).getByTestId('admin-sign-in')).toHaveText('Password, ORCID');
    await expect(rows.filter({ hasText: ADMIN_EMAIL }).getByTestId('admin-sign-in')).toHaveText('Password');

    // the badge's text on its tint; drawn on a canvas, which blends the tint over the surfaces under it
    for (const theme of ['light', 'dark']) {
      const ratio = await page.locator('.admin__badge').first().evaluate((el, t) => {
        document.documentElement.dataset.theme = t;
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const paint = (color: string) => {
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 1, 1);
          const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const under: string[] = [];
        for (let n: Element | null = el; n; n = n.parentElement) under.unshift(getComputedStyle(n).backgroundColor);
        const ground = under.map(paint).pop()!;
        const [hi, lo] = [paint(getComputedStyle(el).color), ground].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      }, theme);
      expect(ratio, theme).toBeGreaterThanOrEqual(4.5);
    }

    const stats = await (await page.request.get('/api/admin/stats')).json();
    expect(stats.admins).toEqual([ADMIN_EMAIL]);
    expect(stats.users.total).toBe(total);
  });
});

/** A browser of its own, signing in from its own address: the auth suite
 *  shares one per-address sign-in budget (RL_LOGIN_BURST), and these tests
 *  sign in often. TRUST_PROXY=1 on this stack makes the header count. */
async function ownBrowser(browser: import('@playwright/test').Browser) {
  const addr = `198.18.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
  return (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': addr } })).newPage();
}

test('Server admin is in the menu and the command search right after signing in, and goes with the account', async ({ browser }) => {
  const setup = await ownBrowser(browser);
  await signIn(setup, ADMIN_EMAIL, 'Admin');
  await setup.context().close();
  const page = await ownBrowser(browser);
  const plain = uniq('no-admin');
  expect((await page.request.post('/api/auth/register', { data: { email: plain, password: 'password123', name: 'Plain' } })).ok()).toBeTruthy();
  expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
  let loads = 0;
  page.on('load', () => { loads++; });
  await page.goto('/');
  const enter = async (email: string) => {
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('new-project')).toBeVisible();
  };
  const offered = async (there: boolean) => {
    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('logout')).toBeVisible();
    await expect(page.getByTestId('admin-link')).toHaveCount(there ? 1 : 0);
    await page.keyboard.press('Escape');
    await page.getByTestId('palette-open').click();
    await page.getByTestId('palette-input').fill('server admin');
    await expect(page.getByTestId('palette-item-admin')).toHaveCount(there ? 1 : 0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette-input')).toHaveCount(0);
  };
  const leave = async () => {
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();
  };
  await enter(ADMIN_EMAIL);
  await offered(true);
  await leave();
  // the next account, before the server has said what it may do, and after
  let answer = () => {};
  const held = new Promise<void>((r) => { answer = r; });
  await page.route('**/api/auth/me', async (route) => { await held; await route.continue(); });
  await enter(plain);
  await offered(false);
  const said = page.waitForResponse('**/api/auth/me');
  answer();
  await said;
  await offered(false);
  await leave();
  await enter(ADMIN_EMAIL);
  await offered(true);
  expect(loads, 'all without a reload').toBe(1);
  await page.context().close();
});

test('signing in at /admin says nothing about access before the server has, and offers another try when it does not answer', async ({ browser }) => {
  const setup = await ownBrowser(browser);
  await signIn(setup, ADMIN_EMAIL, 'Admin');
  await setup.context().close();
  const page = await ownBrowser(browser);
  const enter = async () => {
    await page.getByTestId('auth-email').fill(ADMIN_EMAIL);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
  };
  await page.goto('/admin');
  await expect(page.getByTestId('auth-email')).toBeVisible(); // the page's own first question is answered: the next one is that of the sign-in
  let answer = () => {};
  const held = new Promise<void>((r) => { answer = r; });
  await page.route('**/api/auth/me', async (route) => { await held; await route.fulfill({ status: 503, json: { error: 'busy' } }); });
  const asked = page.waitForRequest('**/api/auth/me');
  await enter();
  await asked;
  await expect(page.getByTestId('auth-email')).toHaveCount(0);
  await expect(page.getByTestId('admin-checking').or(page.getByTestId('admin-denied'))).toHaveAttribute('data-testid', 'admin-checking');
  answer();
  await expect(page.getByTestId('admin-unchecked')).toBeVisible();
  await expect(page.getByTestId('admin-denied')).toHaveCount(0);
  await page.unroute('**/api/auth/me');
  await page.getByTestId('admin-unchecked-retry').click();
  await expect(page.getByTestId('admin-page')).toBeVisible();

  // elsewhere a message says it, and its button brings the entry into the menu
  await page.goto('/');
  await page.getByTestId('account-menu').click();
  await page.getByTestId('logout').click();
  await expect(page.getByTestId('auth-email')).toBeVisible();
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 503, json: { error: 'busy' } }));
  await enter();
  await expect(page.getByTestId('rights-retry')).toBeVisible();
  await page.unroute('**/api/auth/me');
  await page.getByTestId('rights-retry').click();
  await expect(page.getByTestId('rights-retry')).toHaveCount(0);
  await page.getByTestId('account-menu').click();
  await expect(page.getByTestId('admin-link')).toBeVisible();
  await page.context().close();
});

test.describe('account actions on the admin page', () => {
  test('disable signs the account out and keeps it out; enable lets it back in', async ({ browser }) => {
    const victimEmail = uniq('victim');
    const victim = await ownBrowser(browser);
    await signIn(victim, victimEmail, 'Victim');

    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    const row = page.getByTestId('admin-user-row').filter({ hasText: victimEmail });
    // an active account shows no status: the row says only what is not the norm
    await expect(row).toHaveAttribute('data-status', 'active');
    await expect(row.locator('.admin-pill')).toHaveCount(0);
    await row.getByTestId('admin-manage').click();
    await page.getByTestId('admin-disable').click();
    await expect(page.getByTestId('admin-action-message')).toContainText('signed out everywhere');
    await page.getByTestId('admin-action-confirm').click();
    await expect(page.getByTestId('admin-account-status')).toContainText('Disabled since');
    await page.getByTestId('admin-account-close').click();
    await expect(row.getByTestId('admin-status-disabled')).toBeVisible();

    // The victim's next request is signed out, and signing in again fails.
    expect((await victim.request.get('/api/projects')).status()).toBe(401);
    await victim.reload();
    await expect(victim.getByTestId('auth-email')).toBeVisible();
    await victim.getByTestId('auth-email').fill(victimEmail);
    await victim.getByTestId('auth-password').fill('password123');
    await victim.getByTestId('auth-submit').click();
    await expect(victim.getByTestId('auth-error')).toContainText('This account is disabled');

    await row.getByTestId('admin-manage').click();
    await page.getByTestId('admin-enable').click();
    await page.getByTestId('admin-action-confirm').click();
    await expect(page.getByTestId('admin-account-status')).toHaveText('Active');
    await page.getByTestId('admin-account-close').click();
    await expect(row).toHaveAttribute('data-status', 'active');
    await expect(row.getByTestId('admin-status-disabled')).toHaveCount(0);

    await victim.getByTestId('auth-submit').click();
    await expect(victim.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await victim.context().close();
    await page.context().close();
  });

  test('sign out everywhere ends every session and token without locking the account', async ({ browser }) => {
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    const email = `out${Date.now()}@test.com`;
    const target = await ownBrowser(browser);
    await signIn(target, email, 'Olga Out');
    const { token } = await (await target.request.post('/api/tokens', { data: { name: 'script' } })).json();
    const script = await browser.newContext({ extraHTTPHeaders: { authorization: `Bearer ${token}` } });
    expect((await script.request.get('/api/projects')).status()).toBe(200);

    await page.goto('/admin');
    await page.getByTestId('admin-user-row').filter({ hasText: email }).getByTestId('admin-manage').click();
    await page.getByTestId('admin-sign-out').click();
    await expect(page.getByTestId('admin-action-message')).toContainText('They can sign in again.');
    await expect(page.getByTestId('admin-sign-out-revoke')).toBeChecked();
    await page.getByTestId('admin-action-confirm').click();
    await expect(page.getByTestId('admin-notice')).toHaveText(`${email} is signed out everywhere, and their access tokens and agent connections are revoked.`);
    expect((await (await target.request.get('/api/auth/me')).json()).user).toBeNull();
    expect((await script.request.get('/api/projects')).status()).toBe(401);
    await signIn(target, email, 'Olga Out');
    await script.close();
    await target.context().close();
    await page.context().close();
  });

  test('accounts show only exceptions and dates by name; a row opens Manage, which closes from its header; a phone gets list rows', async ({ browser }) => {
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1, name: 'Server admin' })).toBeVisible();
    await expect(page.getByTestId('admin-updated')).toHaveText(/^Updated /);
    const row = page.getByTestId('admin-user-row').filter({ hasText: ADMIN_EMAIL });
    await expect(row).toHaveAttribute('data-status', 'active');
    // Joined names the month in the interface's language, whatever the browser's locale
    const me = (await (await page.request.get('/api/admin/users')).json()).find((u: { email: string }) => u.email === ADMIN_EMAIL);
    const expected = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(me.createdAt));
    const joined = await page.getByRole('columnheader').evaluateAll((ths) => ths.findIndex((th) => th.textContent === 'Joined'));
    await expect(row.locator(':scope > *').nth(joined)).toHaveText(expected);

    // a press anywhere on the row opens Manage
    await row.locator(':scope > *').nth(joined).click();
    const dialog = page.getByTestId('admin-account-dialog');
    await expect(dialog.getByTestId('admin-account-facts')).toContainText('Address confirmed');
    await expect(dialog.getByTestId('admin-account-facts')).toContainText('Signs in with a password');
    // The sign-in log names accounts by this id only.
    await expect(dialog.getByTestId('admin-account-id')).toHaveText(/^[\w-]{12}$/);
    await expect(dialog.getByTestId('admin-account-status')).toHaveText('Active');
    await expect(dialog.getByTestId('admin-delete')).toHaveClass(/btn--danger-quiet/);
    await page.getByTestId('admin-account-close').click();
    await expect(dialog).toHaveCount(0);

    // a phone: one bar, the accounts as rows that open Manage, nothing wider than the screen
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('admin-bar').getByRole('heading', { name: 'Server admin' })).toBeVisible();
    await expect(page.locator('table[data-testid="admin-users"]')).toHaveCount(0);
    const item = page.getByTestId('admin-user-row').filter({ hasText: ADMIN_EMAIL }).getByTestId('admin-manage');
    await expect(item).toHaveAccessibleName(/^Manage Maria|^Manage Admin/);
    await item.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.context().close();
  });

  test('search finds accounts by name or address; column headers and, on a phone, a menu sort them (#474)', async ({ browser }) => {
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
    // Ångström: the search ignores accents and case; Zed owns a project
    for (const [name, projects] of [[`Ångström ${stamp}`, 0], [`Zed ${stamp}`, 1]] as const) {
      const ctx = (await ownBrowser(browser)).context();
      expect((await ctx.request.post('/api/auth/register', { data: { email: uniq(`find${stamp}-`), password: 'password123', name } })).ok()).toBeTruthy();
      for (let i = 0; i < projects; i++) expect((await ctx.request.post('/api/projects', { data: { name: `Sorted ${i}` } })).ok()).toBeTruthy();
      await ctx.close();
    }
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    const rows = page.getByTestId('admin-user-row');
    const names = () => rows.locator('.admin-person__text').allTextContents();

    const search = page.getByTestId('admin-users-search');
    await search.fill(`angstrom ${stamp}`);
    await expect(rows).toHaveCount(1);
    await expect(page.getByTestId('admin-users-matches')).toHaveText(/^1 of \d+ accounts$/);
    await search.fill(stamp);
    await expect(rows).toHaveCount(2);

    // Person sorts A to Z first, then Z to A; Projects sorts most first
    const person = page.getByTestId('admin-sort-name');
    await person.click();
    await expect.poll(names).toEqual([`Ångström ${stamp}`, `Zed ${stamp}`]);
    await expect(page.getByRole('columnheader', { name: 'Person' })).toHaveAttribute('aria-sort', 'ascending');
    await person.click();
    await expect.poll(names).toEqual([`Zed ${stamp}`, `Ångström ${stamp}`]);
    await page.getByTestId('admin-sort-projects').click();
    await expect(page.getByRole('columnheader', { name: 'Projects' })).toHaveAttribute('aria-sort', 'descending');
    await expect(page.getByRole('columnheader', { name: 'Person' })).not.toHaveAttribute('aria-sort');
    await expect.poll(names).toEqual([`Zed ${stamp}`, `Ångström ${stamp}`]);

    await search.fill(`nobody-${stamp}`);
    await expect(rows).toHaveCount(0);
    await expect(page.getByTestId('admin-users-matches')).toHaveText(`No account matches “nobody-${stamp}”.`);
    await search.press('Escape');
    await expect(search).toHaveValue('');

    // a phone has no column headers: the same orders come from a menu
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('admin-users-search').fill(stamp);
    const sort = page.getByTestId('admin-users-sort');
    await expect(sort).toHaveValue('projects');
    await sort.selectOption('name');
    await expect.poll(() => rows.locator('.admin-person__text').allTextContents()).toEqual([`Ångström ${stamp}`, `Zed ${stamp}`]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.context().close();
  });

  test('a table wider than the window keeps the person column and fades its right edge', async ({ browser }) => {
    const long = `maximilian.alexander.von-hohenstein-schwarzenberg.${Date.now()}@physik.uni-heidelberg.example.org`;
    const other = (await ownBrowser(browser)).context();
    expect((await other.request.post('/api/auth/register', { data: { email: long, password: 'password123', name: 'Maximilian Alexander von Hohenstein-Schwarzenberg' } })).ok()).toBeTruthy();
    await other.close();
    const page = await ownBrowser(browser);
    await page.setViewportSize({ width: 920, height: 800 });
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    const pin = page.getByTestId('admin-user-row').filter({ hasText: long }).locator('th');
    await expect(pin).toBeVisible();
    const frame = page.getByTestId('admin-users-frame');
    const wrap = frame.locator('.admin__table-wrap');
    // the columns fit this window now; a wider table stands in for a server with more of them
    if (!(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth))) await page.addStyleTag({ content: '.admin__table--accounts { min-width: 1400px; }' });
    expect(await wrap.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(frame).toHaveClass(/has-more/);
    const before = (await pin.boundingBox())!.x;
    await wrap.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await expect(frame).toHaveClass(/is-scrolled/);
    await expect(frame).not.toHaveClass(/has-more/);
    expect(Math.round((await pin.boundingBox())!.x)).toBe(Math.round(before));
    await page.context().close();
  });

  test('Escape leaves the support contact unchanged and focus on Edit; Cancel in a step returns focus to its action', async ({ browser }) => {
    const email = uniq('focus');
    const other = (await ownBrowser(browser)).context();
    expect((await other.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Focus' } })).ok()).toBeTruthy();
    await other.close();
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    const value = await page.getByTestId('admin-support-value').textContent();
    await page.getByTestId('admin-support-edit').click();
    await page.getByTestId('admin-support-input').fill('mailto:nobody@example.org');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('admin-support-input')).toHaveCount(0);
    await expect(page.getByTestId('admin-support-edit')).toBeFocused();
    await expect(page.getByTestId('admin-support-value')).toHaveText(value!);

    await page.getByTestId('admin-user-row').filter({ hasText: email }).getByTestId('admin-manage').click();
    await page.getByTestId('admin-disable').click();
    await expect(page.getByTestId('admin-action-step')).toHaveAccessibleName(/^Disable Focus\?/);
    await page.getByTestId('admin-action-cancel').click();
    await expect(page.getByTestId('admin-disable')).toBeFocused();
    // the header's × in a step goes back to the actions, like Cancel
    await page.getByTestId('admin-disable').click();
    await page.getByTestId('admin-account-close').click();
    await expect(page.getByTestId('admin-disable')).toBeFocused();
    await page.context().close();
  });

  test('a server that cannot keep projects apart is named: they lie open, or nothing is typeset', async ({ browser }) => {
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    let said: Record<string, unknown> = { unconfined: 'no Landlock in this kernel or container', typesetsNothing: false };
    await page.route('**/api/admin/stats', async (route) => {
      const res = await route.fetch();
      const stats = await res.json();
      await route.fulfill({ response: res, json: { ...stats, users: { ...stats.users, total: 2 }, ...said } });
    });
    await page.goto('/admin');
    await expect(page.getByTestId('admin-unconfined')).toContainText('anyone who can typeset can read every project on it (no Landlock in this kernel or container)');
    await expect(page.getByTestId('admin-typesets-nothing')).toHaveCount(0);
    said = { ...said, typesetsNothing: true };
    await page.reload();
    await expect(page.getByTestId('admin-typesets-nothing')).toContainText('Nothing is typeset on this server: it cannot keep projects apart (no Landlock in this kernel or container), and COMPILE_SANDBOX=require forbids');
    await expect(page.getByTestId('admin-unconfined')).toHaveCount(0);
    await page.context().close();
  });

  test('the admin cannot disable or delete their own account', async ({ browser }) => {
    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    await page.getByTestId('admin-user-row').filter({ hasText: ADMIN_EMAIL }).getByTestId('admin-manage').click();
    await expect(page.getByTestId('admin-disable')).toBeDisabled();
    await expect(page.getByTestId('admin-delete')).toBeDisabled();
    await expect(page.getByTestId('admin-account-dialog')).toContainText('You cannot disable or delete your own account.');
    await page.context().close();
  });

  test('confirm an address by hand, and hand out a reset link', async ({ browser }) => {
    const email = uniq('pending');
    const other = (await ownBrowser(browser)).context();
    expect((await other.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Pending' } })).ok()).toBeTruthy();

    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    const row = page.getByTestId('admin-user-row').filter({ hasText: email });
    await expect(row.getByTestId('admin-email-pending')).toBeVisible();
    await row.getByTestId('admin-manage').click();
    await page.getByTestId('admin-confirm-email').click();
    await page.getByTestId('admin-action-confirm').click();
    await expect(page.getByTestId('admin-confirm-email')).toHaveCount(0);
    expect((await (await other.request.get('/api/auth/me')).json()).user.emailPending).toBeUndefined();

    // This stack sends no email: the link comes back to the administrator.
    await page.getByTestId('admin-reset-link').click();
    await expect(page.getByTestId('admin-action-message')).toContainText('sends no email');
    await page.getByTestId('admin-action-confirm').click();
    const link = await page.getByTestId('admin-reset-link-value').inputValue();
    // shown once, so only Done closes it
    await page.keyboard.press('Escape');
    await page.mouse.click(5, 5);
    await expect(page.getByTestId('admin-reset-link-value')).toBeVisible();
    const token = new URL(link).searchParams.get('reset_token');
    expect(token).toBeTruthy();
    expect((await other.request.post('/api/auth/reset', { data: { token, newPassword: 'reset-by-admin' } })).ok()).toBeTruthy();
    expect((await other.request.post('/api/auth/login', { data: { email, password: 'reset-by-admin' } })).ok()).toBeTruthy();
    await other.close();
    await page.context().close();
  });

  test('delete an account and give its projects to another', async ({ browser }) => {
    const ownerEmail = uniq('leaving');
    const heirEmail = uniq('heir');
    const owner = (await ownBrowser(browser)).context();
    expect((await owner.request.post('/api/auth/register', { data: { email: ownerEmail, password: 'password123', name: 'Leaving' } })).ok()).toBeTruthy();
    const name = `Handover ${Date.now()}`;
    expect((await owner.request.post('/api/projects', { data: { name } })).ok()).toBeTruthy();
    const heir = await ownBrowser(browser);
    await signIn(heir, heirEmail, 'Heir');

    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    await page.getByTestId('admin-user-row').filter({ hasText: ownerEmail }).getByTestId('admin-manage').click();
    await page.getByTestId('admin-delete').click();
    await expect(page.getByTestId('admin-delete-submit')).toBeDisabled();
    await page.getByTestId('admin-delete-transfer').check();
    await page.getByTestId('admin-delete-transfer-to').selectOption({ label: `Heir — ${heirEmail}` });
    await page.getByTestId('admin-delete-confirm-input').fill('not the address');
    await expect(page.getByTestId('admin-delete-submit')).toBeDisabled();
    await page.getByTestId('admin-delete-confirm-input').fill(ownerEmail);
    await page.getByTestId('admin-delete-submit').click();
    await expect(page.getByTestId('admin-notice')).toHaveText(`Deleted ${ownerEmail}. ${heirEmail} now owns 1 project.`);
    await expect(page.getByTestId('admin-user-row').filter({ hasText: ownerEmail })).toHaveCount(0);

    expect((await owner.request.get('/api/projects')).status()).toBe(401);
    await heir.goto('/');
    await expect(heir.getByTestId('project-grid')).toContainText(name, { timeout: 15_000 });
    await owner.close();
    await heir.context().close();
    await page.context().close();
  });

  test('delete an account and give its shared projects to a co-author', async ({ browser }) => {
    const [ownerEmail, coauthorEmail] = [uniq('leaves'), uniq('coauthor')];
    const owner = (await ownBrowser(browser)).context();
    expect((await owner.request.post('/api/auth/register', { data: { email: ownerEmail, password: 'password123', name: 'Leaves' } })).ok()).toBeTruthy();
    const create = async (name: string): Promise<string> => (await (await owner.request.post('/api/projects', { data: { name } })).json()).id;
    const [joint, open, own] = [await create('Joint'), await create('Open'), await create('Own')];
    expect((await owner.request.post(`/api/projects/${open}/share`, { data: { mode: 'link' } })).ok()).toBeTruthy();
    const coauthor = await ownBrowser(browser);
    await signIn(coauthor, coauthorEmail, 'Coauthor');
    const { link } = await (await coauthor.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(coauthorEmail)}`)).json();
    const token = new URL(link, coauthor.url()).searchParams.get('confirm_email');
    expect((await coauthor.request.post('/api/auth/confirm-email', { data: { token } })).ok()).toBeTruthy();
    const { invitations } = await (await owner.request.post(`/api/projects/${joint}/invitations`, { data: { to: coauthorEmail } })).json();
    expect((await coauthor.request.post(`/api/invitations/${invitations[0].id}/accept`, { data: {} })).ok()).toBeTruthy();

    const page = await ownBrowser(browser);
    await signIn(page, ADMIN_EMAIL, 'Admin');
    await page.goto('/admin');
    await page.getByTestId('admin-user-row').filter({ hasText: ownerEmail }).getByTestId('admin-manage').click();
    await page.getByTestId('admin-delete').click();
    await page.getByTestId('admin-delete-transfer').check();
    await expect(page.getByTestId('admin-delete-by-address')).toHaveCount(0);
    await page.getByTestId('admin-delete-coauthors').check();
    await expect(page.getByTestId('admin-delete-by-address')).toContainText('1 project can still be edited by anyone signed in who has its address');
    await page.getByTestId('admin-delete-confirm-input').fill(ownerEmail);
    await page.getByTestId('admin-delete-submit').click();
    await expect(page.getByTestId('admin-notice')).toHaveText(`Deleted ${ownerEmail}. 1 project went to co-authors, 2 projects to the trash.`);
    await expect(page.getByTestId('admin-user-row').filter({ hasText: ownerEmail })).toHaveCount(0);

    const projects = await (await coauthor.request.get('/api/projects')).json();
    expect(projects.find((p: { id: string }) => p.id === joint).access).toBe('owner');
    for (const id of [open, own]) expect((await coauthor.request.get(`/api/projects/${id}`)).status()).toBe(404);
    await owner.close();
    await coauthor.context().close();
    await page.context().close();
  });
});
