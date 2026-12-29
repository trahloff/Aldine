import { choseSource, test, expect } from '../fixtures';
import AxeBuilder from '@axe-core/playwright';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/** Unique email per run so re-runs don't collide with the persisted user store. */
const uniq = () => `u${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

/** The confirmation link the server logged for `email` (ALDINE_TEST_HOOKS). */
async function confirmationLink(request: import('@playwright/test').APIRequestContext, email: string): Promise<string> {
  const r = await request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`);
  expect(r.ok(), 'the server logged a confirmation link').toBeTruthy();
  return (await r.json()).link;
}
/** Confirm the address of the account `request` is signed in to, as following the link would. */
async function confirmEmail(request: import('@playwright/test').APIRequestContext, email: string) {
  const token = new URL(await confirmationLink(request, email), 'http://x').searchParams.get('confirm_email');
  const r = await request.post('/api/auth/confirm-email', { data: { token } });
  expect(r.ok(), `confirming ${email}`).toBeTruthy();
}

/** Accept, as the account `request` is signed in to, its invitation to `projectId`. */
async function acceptInvitation(request: import('@playwright/test').APIRequestContext, projectId: string) {
  const mine = await (await request.get('/api/invitations')).json();
  const inv = mine.find((i: { project: { id: string } }) => i.project.id === projectId);
  expect(inv, 'an invitation waits for this account').toBeTruthy();
  expect((await request.post(`/api/invitations/${inv.id}/accept`)).ok()).toBeTruthy();
}

type Page = import('@playwright/test').Page;
type Locator = import('@playwright/test').Locator;
/** Opens the menu of a share link's row and chooses `item` (a test id). */
async function linkMenu(page: Page, row: Locator, item: string) {
  await row.getByTestId('share-link-menu').click();
  await page.getByTestId(item).click();
}
/** Creates a link in the open Share dialog (a Can review link, copied), then
 *  sets its role, name, a 30-day expiry and guests from its row's menu. */
async function makeLink(page: Page, o: { role?: 'edit' | 'review' | 'view'; label?: string; expires?: boolean; guests?: boolean } = {}) {
  const rows = page.getByTestId('share-link-row');
  const n = await rows.count();
  await page.getByTestId('share-link-create').click();
  await expect(rows).toHaveCount(n + 1);
  // copied, or, without clipboard access, shown under its row to copy by hand
  await expect(page.locator('.toast', { hasText: /^Link created/ }).last()).toBeVisible();
  const row = rows.nth(n);
  await expect(row.getByTestId('share-link-role')).toHaveText('Can review');
  if (o.role && o.role !== 'review') {
    await linkMenu(page, row, `share-link-role-${o.role}`);
    await expect(row.getByTestId('share-link-role')).toHaveText(o.role === 'edit' ? 'Can edit' : 'Can view');
  }
  if (o.label) {
    await linkMenu(page, row, 'share-link-rename');
    await page.getByTestId('dialog-input').fill(o.label);
    await page.getByTestId('dialog-confirm').click();
    await expect(row.getByTestId('share-link-label')).toHaveText(o.label);
  }
  if (o.expires) {
    await linkMenu(page, row, 'share-link-expiry-menu');
    await page.getByTestId('share-link-expiry-30').click();
    await expect(row.getByTestId('share-link-expiry')).toContainText('Expires');
  }
  if (o.guests) {
    await linkMenu(page, row, 'share-link-toggle-guests');
    await expect(row.getByTestId('share-link-guests')).toHaveText('No account needed');
  }
  return row;
}
/** Focus is somewhere inside the open Share dialog, not on the page behind it. */
const focusInShare = (page: Page) => page.evaluate(() => !!document.activeElement?.closest('[data-testid="share-modal"]'));
/** The expiry choices of a link's menu that show as chosen, by test id, and how many there are. */
async function checkedExpiry(page: Page, row: Locator) {
  await linkMenu(page, row, 'share-link-expiry-menu');
  const items = page.locator('[role^="menuitem"][data-testid^="share-link-expiry-"]:not([data-testid="share-link-expiry-menu"])');
  await expect(items.first()).toBeVisible();
  const ids = await items.evaluateAll((els) => els.filter((e) => e.getAttribute('aria-checked') === 'true').map((e) => (e as HTMLElement).dataset.testid));
  const all = await items.count();
  // one Escape per open level; one more would close the dialog
  for (let i = 0; i < 2 && await page.getByTestId('share-link-menu-list').count(); i++) await page.keyboard.press('Escape');
  await expect(page.getByTestId('share-link-menu-list')).toHaveCount(0);
  return { ids, all };
}
/** The entries on the Share dialog's list of people with access, in order. */
const peopleOnList = (page: Page) => page.locator('[data-testid="person-row"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.to));
/** Chooses `item` from the role menu of a person or invitation row. */
async function roleMenu(page: Page, row: Locator, testId: 'person-role' | 'invite-role', item: string) {
  await row.getByTestId(testId).click();
  await page.getByTestId(item).click();
}

async function register(page: import('@playwright/test').Page, email: string, password = 'password123', name = 'Tester') {
  await page.goto('/');
  await expect(page.getByTestId('auth-email')).toBeVisible();
  await page.getByTestId('auth-switch').click(); // to register mode
  await page.getByTestId('auth-name').fill(name);
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill(password);
  await page.getByTestId('auth-submit').click();
  // wait for a signed-in-only control — NOT .home__brand, which also renders on
  // the login screen (so it wouldn't confirm the session actually established).
  await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
}

test.describe('auth', () => {
  test('gate blocks unauthenticated access and shows login', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByTestId('auth-submit')).toBeVisible();
  });

  test('/signup opens the form on creating an account, for a "Request access" link on another site', async ({ page }) => {
    const email = uniq();
    await page.goto('/signup');
    await expect(page.getByTestId('auth-name')).toBeVisible();
    await expect(page.getByTestId('auth-submit')).toHaveText('Create account');
    await expect(page.getByTestId('auth-note'), 'nobody approves sign-ups here, so nothing asks why').toHaveCount(0);
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/$/);
    // Signed in, the address leads home.
    await page.goto('/signup');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('new-project')).toBeVisible();
  });

  test('register, create a project, sign out, sign back in — project persists', async ({ page }) => {
    const email = uniq();
    await register(page, email);
    // signed in — create a project
    await page.getByTestId('new-project').click();
    await page.getByTestId('new-project-name').fill('My Private Paper');
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await expect(page.getByTestId('code-pane')).toBeVisible();

    // back home, sign out
    await page.goto('/');
    await expect(page.getByTestId('account-menu')).toBeVisible();
    // the avatar is a circle, not squeezed by the button around it
    const face = (await page.locator('.home-avatar__face').boundingBox())!;
    expect(Math.abs(face.width - face.height)).toBeLessThan(0.5);
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();

    // sign back in — project is still there
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('project-grid')).toContainText('My Private Paper', { timeout: 15_000 });
  });

  test('sign-in is a labelled form a password manager can fill', async ({ page }) => {
    const email = uniq();
    await register(page, email);
    await page.goto('/');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page).toHaveTitle('Sign in – Aldine');
    await expect(page.getByRole('main')).toBeVisible();
    const emailField = page.getByLabel('Email');
    const password = page.getByLabel('Password');
    await expect(emailField).toHaveAttribute('autocomplete', 'username');
    await expect(emailField).toHaveAttribute('type', 'email');
    await expect(password).toHaveAttribute('autocomplete', 'current-password');
    await expect(password).toHaveAttribute('type', 'password');

    await emailField.fill(email);
    await password.fill('wrongpassword');
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/api/auth/login', async (route) => { await held; await route.continue(); });
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-submit')).toHaveText('Signing in…');
    await expect(page.getByTestId('auth-submit')).toBeDisabled();
    release();
    await expect(page.getByRole('alert')).toContainText(/incorrect/i);
    await expect(page.getByTestId('auth-submit')).toHaveText('Sign in');
  });

  test('wrong password is rejected', async ({ page }) => {
    const email = uniq();
    await register(page, email);
    await page.goto('/');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('wrongpassword');
    const card = page.locator('.login__card');
    const before = (await card.boundingBox())!;
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText(/incorrect/i);
    // the field that was wrong says so and is ready to be typed again; the card does not move
    const password = page.getByTestId('auth-password');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAttribute('aria-describedby', 'auth-error');
    await expect(password).toBeFocused();
    await expect.poll(() => password.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 'wrongpassword'.length]);
    expect(Math.round((await card.boundingBox())!.y)).toBe(Math.round(before.y));
  });

  test('the sign-in card: Forgot password in the password row, the other mode on one line under the button', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('.login__card');
    await expect(page.getByTestId('auth-email')).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(Math.round(box.width)).toBe(360);
    // pinned near the top: switching modes grows the card downward
    await expect(page.locator('label[for="auth-password"]')).toBeVisible();
    const forgot = (await page.getByTestId('auth-forgot').boundingBox())!;
    const label = (await page.locator('label[for="auth-password"]').boundingBox())!;
    expect(Math.abs((forgot.y + forgot.height / 2) - (label.y + label.height / 2))).toBeLessThanOrEqual(2);
    expect(forgot.height).toBeGreaterThanOrEqual(24);
    expect(forgot.x + forgot.width).toBeGreaterThan(box.x + box.width - 40);
    const submit = (await page.getByTestId('auth-submit').boundingBox())!;
    expect(Math.round(submit.height)).toBe(36);
    await expect(page.locator('.login__alt')).toHaveText('Need an account? Sign up');
    const alt = (await page.locator('.login__alt').boundingBox())!;
    expect(Math.round(alt.y - (submit.y + submit.height))).toBe(16);
    await page.getByTestId('auth-switch').click();
    await expect(page.getByTestId('auth-name')).toBeVisible();
    expect(Math.round((await card.boundingBox())!.y)).toBe(Math.round(box.y));
    await expect(page.locator('.login__alt')).toHaveText('Have an account? Sign in');
    await page.getByTestId('auth-switch').click();
    await page.getByTestId('auth-forgot').click();
    await expect(page.getByTestId('auth-back')).toHaveText('Back to sign in');
    expect(Math.round((await card.boundingBox())!.y)).toBe(Math.round(box.y));
    await page.getByTestId('auth-back').click();
    await expect(page.getByTestId('auth-password')).toBeVisible();
  });

  test('Tab from the email goes to the password, and a space in it stays a space', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('auth-email').fill('tab@test.com');
    await page.getByTestId('auth-email').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('auth-password')).toBeFocused();
    await page.keyboard.type('two words');
    await expect(page.getByTestId('auth-password')).toHaveValue('two words');
    await expect(page.getByTestId('auth-password')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('auth-forgot')).toBeFocused();
  });

  test('a refused sign-in that is not the password leaves the password alone', async ({ page }) => {
    await page.route('**/api/auth/login', (r) => r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: 'Too many attempts. Try again in a minute.' }) }));
    await page.goto('/');
    await page.getByTestId('auth-email').fill('slow@test.com');
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-error')).toContainText('Too many attempts');
    await expect(page.getByTestId('auth-password')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('on a phone the sign-in form is the page, not a card on it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByTestId('auth-email')).toBeVisible();
    const card = page.locator('.login__card');
    await expect(card).toHaveCSS('box-shadow', 'none');
    await expect(card).toHaveCSS('border-top-width', '0px');
    expect(Math.round((await page.getByTestId('auth-email').boundingBox())!.width)).toBeGreaterThanOrEqual(350);
    expect((await page.getByTestId('auth-forgot').boundingBox())!.height).toBeGreaterThanOrEqual(24);
  });

  test('a second user cannot access a private project but can after accepting the invitation', async ({ browser, request }) => {
    // Alice (API) creates a project
    const alice = await browser.newContext();
    const aEmail = uniq();
    const reg = await alice.request.post('/api/auth/register', { data: { email: aEmail, password: 'password123', name: 'Alice' } });
    expect(reg.ok()).toBeTruthy();
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Alice Secret' } })).json();

    // Bob cannot open it
    const bob = await browser.newContext();
    const bEmail = uniq();
    await bob.request.post('/api/auth/register', { data: { email: bEmail, password: 'password123' } });
    const denied = await bob.request.get(`/api/projects/${proj.id}`);
    expect(denied.status()).toBe(403);

    // Alice shares with Bob
    const shared = await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bEmail] } });
    expect(shared.ok()).toBeTruthy();

    // …which grants nothing, not even once Bob has confirmed the address
    expect((await bob.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    await confirmEmail(bob.request, bEmail);
    expect((await bob.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    await acceptInvitation(bob.request, proj.id);

    // Bob can now open it and it shows in his list
    const allowed = await bob.request.get(`/api/projects/${proj.id}`);
    expect(allowed.ok()).toBeTruthy();
    const bobList = await (await bob.request.get('/api/projects')).json();
    expect(bobList.some((p: { id: string }) => p.id === proj.id)).toBeTruthy();

    // Bob cannot delete (owner-only)
    const del = await bob.request.delete(`/api/projects/${proj.id}`);
    expect(del.status()).toBe(403);

    await alice.close();
    await bob.close();
  });

  test('link sharing grants access by URL and lists the project only for those who open it, until they remove it', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Linked Paper' } })).json();
    const dEmail = uniq();
    const shared = await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [dEmail] } });
    expect(shared.ok()).toBeTruthy();

    const carol = await browser.newContext();
    const carolReg = await carol.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    expect(carolReg.ok()).toBeTruthy();
    // direct URL works…
    const opened = await carol.request.get(`/api/projects/${proj.id}`);
    expect(opened.ok()).toBeTruthy();
    // …but reading it does not put it on Carol's list
    const listRes = await carol.request.get('/api/projects');
    expect(listRes.ok()).toBeTruthy();
    const list = await listRes.json();
    expect(Array.isArray(list)).toBeTruthy();
    expect(list.some((p: { id: string }) => p.id === proj.id)).toBeFalsy();
    // opening it in the editor does, through the link, until she removes it
    const carolPage = await carol.newPage();
    await carolPage.goto(`/p/${proj.id}`);
    const listedRow = async () => (await (await carol.request.get('/api/projects')).json()).find((p: { id: string }) => p.id === proj.id);
    await expect.poll(async () => (await listedRow())?.access).toBe('link');
    await carolPage.close();
    const listed = await listedRow();
    expect(listed?.opened?.branch).toBe('main');
    expect((await carol.request.delete(`/api/projects/${proj.id}/listing`)).ok()).toBeTruthy();
    expect((await (await carol.request.get('/api/projects')).json()).some((p: { id: string }) => p.id === proj.id)).toBeFalsy();
    expect((await carol.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();

    // Positive controls — "not listed" must not be passing because nothing is
    // listed: the owner still sees it, and so does a collaborator invited by
    // email even though the mode is 'link'.
    const aliceList = await (await alice.request.get('/api/projects')).json();
    expect(aliceList.some((p: { id: string }) => p.id === proj.id)).toBeTruthy();

    const dana = await browser.newContext();
    await dana.request.post('/api/auth/register', { data: { email: dEmail, password: 'password123' } });
    await confirmEmail(dana.request, dEmail);
    await acceptInvitation(dana.request, proj.id);
    const danaList = await (await dana.request.get('/api/projects')).json();
    expect(danaList.some((p: { id: string }) => p.id === proj.id)).toBeTruthy();

    await alice.close();
    await carol.close();
    await dana.close();
  });

  test('a file preview is served to people who can open the project and to nobody else', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Figures' } })).json();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
    expect((await alice.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'fig.svg', content: svg } })).ok()).toBeTruthy();
    const url = `/api/projects/${proj.id}/file?branch=main&path=fig.svg`;
    const own = await alice.request.get(url);
    expect(own.status()).toBe(200);
    expect(own.headers()['content-type']).toBe('image/svg+xml');

    const bob = await browser.newContext();
    await bob.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    expect((await bob.request.get(url)).status()).toBe(403);
    const anon = await browser.newContext();
    expect((await anon.request.get(url)).status()).toBe(401);

    // a link lets a signed-in visitor in, and the editor previews the file
    expect((await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [] } })).ok()).toBeTruthy();
    expect((await bob.request.get(url)).status()).toBe(200);
    expect((await anon.request.get(url)).status()).toBe(401);
    const bobPage = await bob.newPage();
    await bobPage.goto(`/p/${proj.id}`);
    await bobPage.getByTestId('file-fig.svg').click();
    await expect(bobPage.getByTestId('preview-dimensions')).toHaveText('10 × 10 px');

    await alice.close();
    await bob.close();
    await anon.close();
  });

  test('a link visitor gets the document, not the project: no roster, no rename, no Zotero, no remote', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Link Limits' } })).json();
    const invitee = uniq();
    await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [invitee] } });

    const carol = await browser.newContext();
    await carol.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });

    // opens the project, but the owner's invite list is not disclosed
    const detail = await (await carol.request.get(`/api/projects/${proj.id}`)).json();
    expect(detail.share.mode).toBe('link');
    expect(detail.share.collaborators).toEqual([]);
    expect(detail.isOwner).toBeFalsy();
    expect(detail.isMember).toBeFalsy();
    // …while the owner still sees who she invited
    const invited = await (await alice.request.get(`/api/projects/${proj.id}/invitations`)).json();
    expect(invited.map((i: { to: string }) => i.to)).toEqual([invitee]);
    expect((await carol.request.get(`/api/projects/${proj.id}/invitations`)).status()).toBe(403);

    // and cannot reconfigure the project or reach the owner's linked accounts
    expect((await carol.request.patch(`/api/projects/${proj.id}`, { data: { name: 'Renamed by a stranger' } })).status()).toBe(403);
    expect((await carol.request.get(`/api/projects/${proj.id}/zotero/search?q=a`)).status()).toBe(403);
    expect((await carol.request.delete(`/api/projects/${proj.id}/zotero`)).status()).toBe(403);
    expect((await carol.request.post(`/api/projects/${proj.id}/github/reset-to-remote`)).status()).toBe(403);
    expect((await carol.request.post(`/api/projects/${proj.id}/remote/reset-to-remote`)).status()).toBe(403);
    // the name is untouched
    expect((await (await alice.request.get(`/api/projects/${proj.id}`)).json()).name).toBe('Link Limits');

    await alice.close();
    await carol.close();
  });

  test('a link visitor sees the project settings read-only, is not offered them in the palette, and can make a copy from the palette and the list', async ({ browser }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    const alice = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.61' } });
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const name = `Link Copy ${Date.now()}`;
    const proj = await (await alice.request.post('/api/projects', { data: { name } })).json();
    expect((await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [] } })).ok()).toBeTruthy();

    const carol = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.61' } });
    const page = await carol.newPage();
    await register(page, uniq(), 'password123', 'Carol');
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    // the name is not a field she could type into
    await expect(page.getByTestId('project-name')).toHaveText(name);
    await expect(page.getByTestId('project-name')).not.toHaveAttribute('contenteditable');
    await expect(page.getByTestId('project-name')).toHaveAttribute('data-tip', 'Only the owner and collaborators can rename this project');
    // what is stored with the project is shown, not offered; this browser's settings still are
    await page.getByTestId('project-settings-open').click();
    await expect(page.getByTestId('settings-project-locked')).toHaveText('Only the owner and collaborators can change these.');
    for (const control of ['settings-name', 'settings-root-file', 'settings-engine', 'settings-stop-on-error', 'settings-commit-mode-auto', 'settings-commit-mode-manual']) {
      await expect(page.getByTestId(control), control).toBeDisabled();
    }
    await page.getByTestId('settings-tab-editor').click();
    await expect(page.getByTestId('settings-auto-typeset')).toBeEnabled();
    await page.getByTestId('settings-close').click();
    // and the file tree does not offer to change the main document
    await page.getByTestId('file-main.tex').click({ button: 'right' });
    await expect(page.getByTestId('file-menu')).toBeVisible();
    await expect(page.getByTestId('file-menu-rename')).toBeVisible();
    await expect(page.getByTestId('file-menu-set-root')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // nor does the palette: the engine, Stop on first error and Commit changes are the project's
    const configCommands = async (shown: boolean) => {
      await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
      await page.getByTestId('palette-input').fill('Typeset');
      await expect(page.getByTestId('palette-item-typeset')).toBeVisible();
      await expect(page.getByTestId('palette-item-engine-lualatex')).toHaveCount(shown ? 1 : 0);
      for (const [query, item] of [['Stop on first error', 'stop-on-error'], ['Commit changes', 'manual-commits']]) {
        await page.getByTestId('palette-input').fill(query);
        await expect(page.getByTestId(`palette-item-${item}`), item).toHaveCount(shown ? 1 : 0);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('command-palette')).toHaveCount(0);
    };
    await configCommands(false);

    // a copy from the palette is hers
    await page.keyboard.press(`${process.platform === 'darwin' ? 'Meta' : 'Control'}+k`);
    await page.getByTestId('palette-input').fill('Make a copy');
    await page.getByTestId('palette-item-make-copy').click();
    const made = page.locator('.toast', { hasText: `Made a copy: “${name} copy”` });
    await expect(made).toBeVisible();
    await made.getByTestId('copy-open').click();
    await expect(page).not.toHaveURL(new RegExp(`/p/${proj.id}$`));
    await expect(page.getByTestId('project-name')).toHaveText(`${name} copy`);
    await expect(page.getByTestId('project-name')).toHaveAttribute('contenteditable', 'true');
    await configCommands(true);
    const copyId = new URL(page.url()).pathname.split('/')[2];
    expect((await (await carol.request.get(`/api/projects/${copyId}`)).json()).isOwner).toBe(true);

    // and so is one from the project list's menu
    await page.goto('/');
    await page.getByTestId(`project-menu-${proj.id}`).click();
    await expect(page.getByTestId('menu-duplicate')).toHaveText('Make a copy');
    await expect(page.getByTestId('menu-rename')).toHaveCount(0);
    await page.getByTestId('menu-duplicate').click();
    await expect(page.locator('.toast', { hasText: `Duplicated ${name} as` })).toBeVisible();
    const mine = (await (await carol.request.get('/api/projects')).json()) as { name: string; isOwner?: boolean }[];
    expect(mine.filter((p) => p.name === `${name} copy` && p.isOwner)).toHaveLength(2);
    // the original is untouched
    expect((await (await alice.request.get(`/api/projects/${proj.id}`)).json()).name).toBe(name);

    await alice.close();
    await carol.close();
  });

  test('share from the editor toolbar: owner-only access, a share link, invite links', async ({ page, browser }) => {
    const email = uniq();
    await register(page, email);
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Toolbar Share' } })).json();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();

    // the owner sees Share; the dialog opens with no share links yet
    await page.getByTestId('share-project').click();
    await expect(page.getByTestId('share-modal')).toBeVisible();
    await expect(page.getByTestId('share-link-row')).toHaveCount(0);

    await expect(page.getByTestId('share-links-empty')).toBeVisible();
    await expect(page.getByTestId('share-owner')).toContainText(email);

    // a link applies when it is created: a Can review link named after when it was made, its role changed from its menu
    const link = await makeLink(page, { role: 'edit' });
    await expect(page.getByTestId('share-link-label')).toHaveText(/^Link created /);
    const madeName = await page.getByTestId('share-link-label').textContent();
    // a name can be cleared again: the link goes back to its made-at name
    const second = await makeLink(page, { label: 'Temporary' });
    await linkMenu(page, second, 'share-link-rename');
    await expect(page.getByTestId('dialog-message')).toHaveText(/^Anyone who opens the link sees this name/);
    await page.getByTestId('dialog-input').fill('');
    await expect(page.getByTestId('dialog-confirm')).toBeEnabled();
    await page.getByTestId('dialog-confirm').click();
    await expect(second.getByTestId('share-link-label')).toHaveText(/^Link created /);
    // made in the same minute, the two still have different names
    await expect(second.getByTestId('share-link-label')).not.toHaveText(madeName!);
    // revoking it leaves the first link's name as it was, and focus in the dialog
    await linkMenu(page, second, 'share-link-revoke');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.getByTestId('share-link-row')).toHaveCount(1);
    await expect(page.getByTestId('share-link-label')).toHaveText(madeName!);
    expect(await focusInShare(page)).toBe(true);
    // expiry: none, a preset that shows as chosen with no extra dated entry, a custom date, and none again
    expect(await checkedExpiry(page, link)).toEqual({ ids: ['share-link-expiry-never'], all: 5 });
    await linkMenu(page, link, 'share-link-expiry-menu');
    await page.getByTestId('share-link-expiry-7').click();
    await expect(page.locator('.toast', { hasText: /expires at the end of/ }).last()).toBeVisible();
    await expect(link.getByTestId('share-link-expiry')).toContainText('Expires');
    expect(await checkedExpiry(page, link)).toEqual({ ids: ['share-link-expiry-7'], all: 5 });
    await linkMenu(page, link, 'share-link-expiry-menu');
    await page.getByTestId('share-link-expiry-90').click();
    await expect.poll(async () => (await checkedExpiry(page, link)).ids).toEqual(['share-link-expiry-90']);
    await linkMenu(page, link, 'share-link-expiry-menu');
    await page.getByTestId('share-link-expiry-custom').click();
    await page.getByTestId('dialog-input').fill('2099-12-31');
    await page.getByTestId('dialog-confirm').click();
    await expect(link.getByTestId('share-link-expiry')).toContainText('2099');
    expect(await checkedExpiry(page, link)).toEqual({ ids: ['share-link-expiry-custom'], all: 5 });
    await linkMenu(page, link, 'share-link-expiry-menu');
    await page.getByTestId('share-link-expiry-never').click();
    await expect(page.locator('.toast', { hasText: 'no longer expires' })).toBeVisible();
    await expect(link.getByTestId('share-link-expiry')).toHaveText('No expiry');
    await expect(page.getByTestId('share-invite')).toBeDisabled();
    await page.getByTestId('share-emails').fill('not-an-email');
    await page.getByTestId('share-invite').click();
    await expect(page.locator('.toast', { hasText: 'Not an email address or ORCID iD: not-an-email' })).toBeVisible();
    await expect(page.getByTestId('share-emails')).toHaveValue('not-an-email'); // refused, kept

    // this server sends no email, so the dialog offers the invite links
    const invitee = uniq();
    await page.getByTestId('share-emails').fill(`${invitee}, 0000-0002-1825-0097`);
    await page.getByTestId('share-emails').press('Enter');
    await expect(page.getByTestId('share-invite-manual')).toContainText(`This server doesn’t send email, so copy the invite link for ${invitee} and send it yourself.`);
    await expect(page.getByTestId('share-invite-manual')).toContainText('ORCID iDs get no email: copy the invite link for 0000-0002-1825-0097');
    await expect(page.getByTestId('share-invite-sent')).toHaveCount(0);
    await expect(page.getByTestId('invite-row')).toHaveCount(2);
    await expect(page.locator(`[data-testid="invite-row"][data-to="${invitee}"]`).getByTestId('invite-state')).toHaveText('Pending · not emailed');
    await expect(page.getByTestId('share-emails')).toHaveValue('');
    // two invitations and a link fit without scrolling at 1440×900
    expect(await page.locator('.modal').evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
    // nothing to resend without email; withdrawing is the menu's last item
    await page.locator(`[data-testid="invite-row"][data-to="${invitee}"]`).getByTestId('invite-role').click();
    await expect(page.getByTestId('invite-withdraw')).toBeVisible();
    await expect(page.getByTestId('invite-resend')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('share-modal')).toBeVisible();
    await page.getByTestId('share-done').click();
    await expect(page.getByTestId('share-modal')).toHaveCount(0);
    // inviting someone already invited says so and keeps the dialog open
    await page.getByTestId('share-project').click();
    await page.getByTestId('share-emails').fill(invitee);
    await page.getByTestId('share-invite').click();
    await expect(page.locator('.toast', { hasText: `${invitee} is invited already` })).toBeVisible();
    // the emptied field takes the focus the Invite button held
    await expect(page.getByTestId('share-emails')).toBeFocused();
    await page.getByTestId('share-done').click();
    await expect(page.getByTestId('share-modal')).toHaveCount(0);
    // Done with an address still typed invites it; with no email to send, it
    // stays open on the note to send the invite link by hand, and closes after
    const late = uniq();
    await page.getByTestId('share-project').click();
    await page.getByTestId('share-emails').fill(late);
    await page.getByTestId('share-done').click();
    await expect(page.getByTestId('share-invite-manual')).toContainText(`copy the invite link for ${late}`);
    await expect(page.locator(`[data-testid="invite-row"][data-to="${late}"]`).getByTestId('invite-copy')).toBeVisible();
    await page.getByTestId('share-done').click();
    await expect(page.getByTestId('share-modal')).toHaveCount(0);
    const invited = await (await page.request.get(`/api/projects/${proj.id}/invitations`)).json();
    expect(invited.map((i: { to: string }) => i.to)).toContain(late);
    const after = await (await page.request.get(`/api/projects/${proj.id}`)).json();
    expect(after.share.mode).toBe('link');

    // a link visitor opens the same project: Share says who can share it
    const carol = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    await carol.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    const carolPage = await carol.newPage();
    await carolPage.goto(`/p/${proj.id}#link=${after.share.links[0].token}`);
    await expect(carolPage.getByTestId('editor-shell')).toBeVisible();
    await carolPage.getByTestId('share-project').click();
    await expect(carolPage.getByTestId('share-not-owner')).toContainText('can invite people and create share links');
    await expect(carolPage.getByTestId('share-links')).toHaveCount(0);
    await expect(carolPage.getByTestId('share-invite')).toHaveCount(0);
    await carolPage.getByTestId('share-copy-address').click();
    await expect(carolPage.locator('.toast', { hasText: 'Address copied' })).toBeVisible();
    expect(await carolPage.evaluate(() => navigator.clipboard.readText())).toMatch(new RegExp(`/p/${proj.id}$`));
    await carolPage.getByTestId('share-done').click();
    await carolPage.getByTestId('branch-menu').click();
    await expect(carolPage.getByTestId('branch-list')).toBeVisible();
    await expect(carolPage.getByTestId('remote-publish-open')).toHaveCount(0);
    await carol.close();
  });

  test('share links: one per role, each opens for another account with its role, and revoking one shuts its people out at once', async ({ browser }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    const headers = { 'x-forwarded-for': '203.0.113.62' };
    const owner = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], extraHTTPHeaders: headers });
    const page = await owner.newPage();
    await register(page, uniq(), 'password123', 'Lina Link');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Links For Everyone' } })).json();
    await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'LINK-TEXT stays.\n' } });
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toContainText('LINK-TEXT');

    // one link per role, each with a name; the one for reviewers expires
    const urls: Record<string, string> = {};
    await page.getByTestId('share-project').click();
    for (const [role, label] of [['edit', 'Co-authors'], ['review', 'Reviewers'], ['view', 'Readers']] as const) {
      await makeLink(page, { role, label, expires: role === 'review' });
      // the toast of the link before may still be up: wait for this link in the clipboard
      await expect.poll(async () => { const got = await page.evaluate(() => navigator.clipboard.readText()); return got.includes(`/p/${proj.id}#link=`) && !Object.values(urls).includes(got); }).toBe(true);
      urls[role] = await page.evaluate(() => navigator.clipboard.readText());
      expect(urls[role]).toMatch(new RegExp(`/p/${proj.id}#link=[A-Za-z0-9_-]{43}$`));
    }
    const rows = page.getByTestId('share-link-row');
    await expect(rows).toHaveCount(3);
    const reviewersRow = rows.filter({ hasText: 'Reviewers' });
    await expect(reviewersRow.getByTestId('share-link-role')).toHaveText('Can review');
    await expect(reviewersRow.getByTestId('share-link-expiry')).toContainText(/Expires \w+ \d+, \d{4}/);
    await expect(rows.filter({ hasText: 'Readers' }).getByTestId('share-link-expiry')).toHaveText('No expiry');
    // the copy button copies again, and shows that it did
    await rows.filter({ hasText: 'Readers' }).getByTestId('share-link-copy').click();
    await expect(page.locator('.toast', { hasText: 'Link copied' })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(urls.view);
    await page.getByTestId('share-done').click();

    const visitor = async (name: string) => {
      const ctx = await browser.newContext({ extraHTTPHeaders: headers });
      await ctx.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name } });
      return { ctx, page: await ctx.newPage() };
    };
    // the address alone opens nothing
    const stranger = await visitor('Stan Stranger');
    await stranger.page.goto(`/p/${proj.id}`);
    await expect(stranger.page.getByTestId('project-denied')).toBeVisible();

    // Can edit: types, and the owner sees it
    const ed = await visitor('Ed Editor');
    await ed.page.goto(urls.edit);
    await expect(ed.page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await expect(ed.page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    await expect(ed.page.getByTestId('view-only-note')).toHaveCount(0);
    await ed.page.locator('.cm-content').click();
    await ed.page.keyboard.press('End');
    await ed.page.keyboard.type(' EDITOR-EDIT');
    await expect(page.locator('.cm-content')).toContainText('EDITOR-EDIT', { timeout: 15_000 });

    // Can review: cannot type, comments and suggests
    const rita = await visitor('Rita Reviewer');
    await choseSource(rita.page);
    await rita.page.goto(urls.review);
    await expect(rita.page.getByTestId('view-only-note')).toContainText('You can review this project: comment on it and suggest changes.');
    await expect(rita.page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await rita.page.locator('.cm-content').click();
    await rita.page.keyboard.type('TYPED-BY-RITA');
    await expect(rita.page.locator('.cm-content')).not.toContainText('TYPED-BY-RITA');
    const line = await rita.page.locator('.cm-line').first().boundingBox();
    await rita.page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
    await rita.page.getByTestId('add-comment').click();
    await rita.page.getByTestId('comment-body').fill('A REVIEWER NOTE');
    await rita.page.getByTestId('comment-submit').click();
    await expect(rita.page.getByTestId('review-panel')).toContainText('A REVIEWER NOTE');
    await page.getByTestId('tab-review').click();
    await expect(page.getByTestId('review-panel')).toContainText('A REVIEWER NOTE', { timeout: 15_000 });

    // Can view: reads only, no comments
    const vic = await visitor('Vic Viewer');
    await choseSource(vic.page);
    await vic.page.goto(urls.view);
    await expect(vic.page.getByTestId('view-only-note')).toContainText('You can view this project.');
    await expect(vic.page.locator('.cm-content')).toContainText('LINK-TEXT');
    await expect(vic.page.getByTestId('add-comment')).toHaveCount(0);
    expect((await vic.ctx.request.post(`/api/projects/${proj.id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 4, quote: 'LINK' }, body: 'x' } })).status()).toBe(403);

    // each is on their list, through a link
    await rita.page.goto('/');
    await expect(rita.page.getByTestId(`project-menu-${proj.id}`)).toBeVisible();
    await rita.page.goto(`/p/${proj.id}`);
    await expect(rita.page.getByTestId('view-only-note')).toBeVisible();

    // revoking the review link asks first, then shuts Rita out at once
    await page.getByTestId('share-project').click();
    await linkMenu(page, reviewersRow, 'share-link-revoke');
    await expect(page.getByTestId('dialog-title')).toHaveText('Revoke “Reviewers”?');
    await expect(page.getByRole('dialog').last()).toContainText('The person who came in through it loses access');
    await expect(page.getByRole('dialog').last()).toContainText('People you invited by email or ORCID iD keep their access.');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.locator('.toast', { hasText: 'Revoked “Reviewers”' })).toBeVisible();
    await expect(rows).toHaveCount(2);
    await page.getByTestId('share-done').click();
    // her open editor is cut off and sent home
    await expect(rita.page.locator('.toast', { hasText: 'You no longer have access' })).toBeVisible({ timeout: 15_000 });
    expect((await rita.ctx.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    await expect(rita.page.getByTestId(`project-menu-${proj.id}`)).toHaveCount(0);
    // and the link says so when opened again
    await rita.page.goto(urls.review);
    await expect(rita.page.getByTestId('project-denied-link')).toContainText('turned this share link off');
    // the others keep theirs
    expect((await ed.ctx.request.get(`/api/projects/${proj.id}`)).status()).toBe(200);
    expect((await vic.ctx.request.get(`/api/projects/${proj.id}`)).status()).toBe(200);

    for (const v of [stranger, ed, rita, vic]) await v.ctx.close();
    await owner.close();
  });

  test('guest links: someone without an account joins under a name, edits live under it, never typesets, and is cut off by a revoke', async ({ browser }) => {
    // its own client address keeps it off the sign-in and guest-join limits the suite shares
    const headers = { 'x-forwarded-for': '203.0.113.64' };
    const owner = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], extraHTTPHeaders: headers });
    const page = await owner.newPage();
    await register(page, uniq(), 'password123', 'Gina Owner');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Open To Guests' } })).json();
    await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'GUEST-TEXT stays.\n' } });
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toContainText('GUEST-TEXT');

    // an edit link and a view link, both for anyone with the link, no account needed
    const urls: Record<string, string> = {};
    await page.getByTestId('share-project').click();
    for (const [role, label] of [['edit', 'Workshop'], ['view', '']] as const) {
      await makeLink(page, { role, label, guests: true });
      await expect(page.locator('.toast', { hasText: 'Anyone with the link can join now, no account needed' }).last()).toBeVisible();
      // the toast of the link before may still be up: wait for this link in the clipboard
      await expect.poll(async () => { const got = await page.evaluate(() => navigator.clipboard.readText()); return got.includes(`/p/${proj.id}#link=`) && !Object.values(urls).includes(got); }).toBe(true);
      urls[role] = await page.evaluate(() => navigator.clipboard.readText());
    }
    const rows = page.getByTestId('share-link-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.first().getByTestId('share-link-guests')).toHaveText('No account needed');
    await page.getByTestId('share-done').click();

    // a fresh browser with no account: asked for a name, the link's name filled in
    const gwenCtx = await browser.newContext({ extraHTTPHeaders: headers });
    const gwen = await gwenCtx.newPage();
    await gwen.goto(urls.edit);
    await expect(gwen.getByTestId('guest-join')).toContainText('You’re invited to “Open To Guests”');
    await expect(gwen).toHaveURL(new RegExp(`/p/${proj.id}$`));
    await expect(gwen.getByTestId('guest-name')).toHaveValue('Workshop');
    await gwen.getByTestId('guest-name').fill('Gwen Guest');
    await gwen.getByTestId('guest-join-submit').click();
    await expect(gwen.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await expect(gwen.getByTestId('guest-note')).toContainText('You’re a guest here, as Gwen Guest (guest). You can edit the text with the others.');
    await expect(gwen.getByTestId('typeset-button')).toHaveCount(0);
    // she types, and the owner sees the text and her name
    await gwen.locator('.cm-content').click();
    await gwen.keyboard.press('End');
    await gwen.keyboard.type(' GUEST-EDIT');
    await expect(page.locator('.cm-content')).toContainText('GUEST-EDIT', { timeout: 15_000 });
    await expect(page.locator('[data-testid="presence-user"][data-name="Gwen Guest (guest)"]')).toHaveCount(1, { timeout: 15_000 });
    const asked = await page.request.post(`/api/projects/${proj.id}/comments`, { data: { branch: 'main', decision: { question: 'Which title?', options: [{ label: 'This' }, { label: 'That' }] } } });
    expect(asked.ok()).toBeTruthy();
    // a reload keeps her in, as the same guest
    await gwen.reload();
    await expect(gwen.getByTestId('guest-note')).toContainText('Gwen Guest (guest)');
    // the open decision is not hers to take: a dot, no number and no colour of something that waits
    await expect(gwen.getByTestId('tab-review-dot')).toBeAttached();
    await expect(gwen.locator('.sidebar__badge--waiting')).toHaveCount(0);
    await expect(gwen.getByTestId('tab-review-count')).toHaveCount(0);
    // nothing an account has: her guest cookie opens no project list
    expect((await gwenCtx.request.get('/api/projects')).status()).toBe(401);

    // a view guest reads, and cannot typeset
    const veraCtx = await browser.newContext({ extraHTTPHeaders: headers });
    const vera = await veraCtx.newPage();
    await choseSource(vera);
    await vera.goto(urls.view);
    await expect(vera.getByTestId('guest-name')).toHaveValue('');
    await vera.getByTestId('guest-name').fill('Vera');
    await vera.getByTestId('guest-join-submit').click();
    await expect(vera.getByTestId('guest-note')).toContainText('You can read the project.');
    await expect(vera.locator('.cm-content')).toContainText('GUEST-TEXT');
    await expect(vera.getByTestId('typeset-button')).toHaveCount(0);
    await expect(vera.getByTestId('add-comment')).toHaveCount(0);
    const typeset = await veraCtx.request.post(`/api/projects/${proj.id}/compile`, { data: { branch: 'main' } });
    expect(typeset.status()).toBe(403);
    expect((await typeset.json()).error).toContain('Guests see the PDF the others typeset');

    // revoking the edit link cuts Gwen off at once, and she is signed out everywhere
    await page.getByTestId('share-project').click();
    await linkMenu(page, rows.filter({ hasText: 'Workshop' }), 'share-link-revoke');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.locator('.toast', { hasText: 'Revoked “Workshop”' })).toBeVisible();
    await page.getByTestId('share-done').click();
    await expect(gwen.locator('.toast', { hasText: 'Your guest access to this project has ended' })).toBeVisible({ timeout: 15_000 });
    await expect(gwen.getByTestId('auth-email')).toBeVisible();
    expect((await gwenCtx.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    // Vera's link still works
    expect((await veraCtx.request.get(`/api/projects/${proj.id}`)).status()).toBe(200);
    // Vera leaves: the sign-in form, her place on the link free, no guest cookie left in her browser
    await vera.getByTestId('guest-leave').click();
    await vera.getByTestId('dialog-confirm').click();
    await expect(vera.getByTestId('auth-email')).toBeVisible();
    expect((await veraCtx.request.get(`/api/projects/${proj.id}`)).status()).toBe(401);
    expect((await veraCtx.cookies()).some((c) => c.name === 'aldine_guest')).toBe(false);
    const after = await (await page.request.get(`/api/projects/${proj.id}`)).json();
    expect(after.share.links.reduce((n: number, l: { joinedGuests?: number }) => n + (l.joinedGuests ?? 0), 0)).toBe(0);

    for (const c of [gwenCtx, veraCtx]) await c.close();
    await owner.close();
  });

  test('a project that will not open says why in place: the account, the invitation if one waits, or Try again', async ({ browser }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    const owner = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.63' } });
    const ownerPage = await owner.newPage();
    const ownerEmail = uniq();
    await register(ownerPage, ownerEmail, 'password123', 'Olive Owner');
    await confirmEmail(ownerPage.request, ownerEmail);
    const proj = await (await ownerPage.request.post('/api/projects', { data: { name: 'Not Yet Yours' } })).json();

    const b = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.63' } });
    const bPage = await b.newPage();
    const bEmail = uniq();
    await register(bPage, bEmail, 'password123', 'Bea');
    await confirmEmail(b.request, bEmail);
    await bPage.goto(`/p/${proj.id}`);
    await expect(bPage.getByTestId('project-denied')).toContainText('You don’t have access to this project');
    await expect(bPage.getByTestId('project-denied-account')).toHaveText(bEmail);
    await expect(bPage.getByTestId('project-denied-switch')).toBeVisible();
    await expect(bPage.getByTestId('project-denied-accept')).toHaveCount(0);
    await expect(bPage).toHaveURL(new RegExp(`/p/${proj.id}$`));

    // invited meanwhile: the same page accepts and opens the project
    expect((await ownerPage.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bEmail] } })).ok()).toBeTruthy();
    await bPage.reload();
    await expect(bPage.getByTestId('project-denied')).toContainText('You’re invited to “Not Yet Yours”');
    await bPage.getByTestId('project-denied-accept').click();
    await expect(bPage.getByTestId('editor-shell')).toBeVisible();

    // no answer from the server: stay, and try again in place
    await bPage.route(`**/api/projects/${proj.id}`, (route) => route.abort());
    await bPage.reload();
    await expect(bPage.getByTestId('project-unreachable')).toBeVisible();
    await expect(bPage).toHaveURL(new RegExp(`/p/${proj.id}$`));
    await bPage.unroute(`**/api/projects/${proj.id}`);
    await bPage.getByTestId('project-retry').click();
    await expect(bPage.getByTestId('editor-shell')).toBeVisible();
    await owner.close();
    await b.close();
  });

  test('a session that ended on the way to a project offers Sign in again, and signing in comes back to the project', async ({ page }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.64' });
    const email = uniq();
    await register(page, email);
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Session Ended' } })).json();
    await page.goto('/');
    await expect(page.getByTestId(`open-${proj.id}`)).toBeVisible();
    // the session ends while the page still holds the signed-in account
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await page.getByTestId(`open-${proj.id}`).click();
    await expect(page.getByTestId('project-signed-out')).toContainText('Your session has ended');
    await expect(page).toHaveURL(new RegExp(`/p/${proj.id}$`));

    // a password sign-in stays on the page
    await page.getByTestId('project-signin').click();
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    expect(await page.evaluate(() => sessionStorage.getItem('aldine.project.resume')), 'nothing left for Home to bring back').toBeNull();

    // an SSO provider's callback lands on Home, which brings the sign-in back here
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await page.reload();
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('not-the-password');
    await page.getByTestId('auth-submit').click(); // starts a sign-in on this page
    await expect(page.getByTestId('auth-error')).toBeVisible();
    expect((await page.request.post('/api/auth/login', { data: { email, password: 'password123' } })).ok()).toBeTruthy();
    await page.goto('/');
    await expect(page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    await expect(page.getByTestId('editor-shell')).toBeVisible();
  });

  test('a session that ends while a project is open signs in again over the editor, which keeps the edits made meanwhile and saves them', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.65' });
    const email = uniq();
    await register(page, email);
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Session Ends Mid-edit' } })).json();
    const file = `/api/projects/${proj.id}/file?branch=main&path=main.tex`;
    expect((await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'First paragraph.\n' } })).ok()).toBeTruthy();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    const status = page.getByTestId('sync-status');
    await expect(status).toHaveAttribute('data-state', 'saved');

    // an edit made offline waits in the tab, and meanwhile the session ends
    await context.setOffline(true);
    await page.locator('.cm-line', { hasText: 'First paragraph.' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Written offline.');
    await expect(status).toHaveAttribute('data-unsynced', 'true');
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await context.setOffline(false);

    // the reconnect is refused: the sign-in comes up over the editor, which still holds the edit
    await expect(page.getByTestId('session-ended')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('project-signed-out')).toContainText('Your session has ended');
    await expect(page.getByTestId('project-signed-out-hint')).toContainText('kept in this tab');
    await expect(page.locator('.cm-content')).toContainText('First paragraph. Written offline.');
    await expect(page.getByTestId('editor-shell')).toHaveAttribute('inert', '');
    await page.getByTestId('project-signin').click();
    await expect(page.getByRole('heading', { name: 'Sign in to keep editing.' })).toBeVisible();
    await expect(page.getByTestId('auth-info')).toContainText('The edits in this tab are saved once you are signed in');
    await expect(page.getByTestId('auth-email')).toHaveValue(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();

    // back in the same editor, and the edit reaches the server
    await expect(page.getByTestId('session-ended')).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    await expect(status).toHaveAttribute('data-state', 'saved', { timeout: 20_000 });
    await expect(status).toHaveAttribute('data-unsynced', 'false');
    await expect.poll(async () => (await page.request.get(file)).text()).toContain('First paragraph. Written offline.');
    expect((await (await page.request.get(file)).text()).split('Written offline.').length, 'merged once').toBe(2);
    expect(await page.evaluate(() => sessionStorage.getItem('aldine.project.resume')), 'nothing left for Home to bring back').toBeNull();
    await page.keyboard.type(' And after.');
    await expect.poll(async () => (await page.request.get(file)).text()).toContain('Written offline. And after.');
  });

  test('a request the server refuses for want of a session brings up the same sign-in, and Home asks to sign in instead of offering a retry', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.66' });
    const email = uniq();
    await register(page, email);
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Refused Request' } })).json();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    // the typeset a project opens with must be over, or the button is still busy
    await expect(page.getByTestId('typeset-button')).toBeEnabled({ timeout: 90_000 });

    // the next request is refused; signing out also closes the collab
    // socket, which can bring the same sign-in up first and cover the button
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await page.getByTestId('typeset-button').click({ force: true });
    await expect(page.getByTestId('session-ended')).toBeVisible();
    await page.getByTestId('project-signin').click();
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('session-ended')).toHaveCount(0);
    await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'saved');

    // Home, reached within the app after the session ended: the sign-in
    // form, not "Sign in required" with a Try again
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await page.evaluate(() => { history.pushState({}, '', '/'); dispatchEvent(new PopStateEvent('popstate')); });
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByTestId('projects-error')).toHaveCount(0);
  });

  test('an answer from before the sign-in does not bring the card of the ended session back', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.67' });
    await register(page, uniq());
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Late Refusal' } })).json();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');

    // the server refuses the comments, and its answer is long on the way
    let arrive = () => {};
    const late = new Promise<void>((r) => { arrive = r; });
    // asked for while signed in: signing out also closes the collab socket,
    // whose sign-in would cover the tab
    let signOut = () => {};
    const signedOut = new Promise<void>((r) => { signOut = r; });
    let asked = 0;
    let refused = 0;
    await page.route(/\/comments\?/, async (route) => {
      asked++;
      await signedOut;
      const answer = await route.fetch();
      if (answer.status() === 401) { refused++; await late; }
      await route.fulfill({ response: answer });
    });
    await page.getByTestId('tab-review').click();
    await expect.poll(() => asked).toBeGreaterThan(0);
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    signOut();
    await expect.poll(() => refused).toBeGreaterThan(0);
    await page.getByTestId('typeset-button').click({ force: true });
    await expect(page.getByTestId('session-ended')).toBeVisible();
    await page.getByTestId('project-signin').click();
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('session-ended')).toHaveCount(0);

    const got = page.waitForResponse((r) => /\/comments\?/.test(r.url()) && r.status() === 401);
    arrive();
    await got;
    await page.waitForTimeout(500);
    await expect(page.getByTestId('session-ended')).toHaveCount(0);
    await expect(page.getByTestId('editor-shell')).not.toHaveAttribute('inert', '');
  });

  test('the card of the ended session shows also when the server cannot say who is signed in', async ({ page, context }) => {
    await context.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.68' });
    await register(page, uniq());
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Nobody Says' } })).json();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    let asked = 0;
    await page.route('**/api/auth/me', (route) => { asked++; return route.fulfill({ status: 503, json: { error: 'not now' } }); });
    expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await page.getByTestId('tab-review').click({ force: true });
    await expect(page.getByTestId('session-ended')).toBeVisible();
    expect(asked).toBeGreaterThan(0);
  });

  test('collaborators see each other under their account names, not the anonymous writer', async ({ page, browser }) => {
    const email = uniq();
    await register(page, email, 'password123', 'Ada Presence');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Presence Names' } })).json();
    await page.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [] } });
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toBeVisible();

    const carol = await browser.newContext();
    await carol.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Carol Visitor' } });
    const carolPage = await carol.newPage();
    await carolPage.goto(`/p/${proj.id}`);
    await expect(carolPage.locator('.cm-content')).toBeVisible();

    // awareness carries the account, so History's author and the avatar agree
    await expect(carolPage.getByTestId('presence')).toHaveAttribute('aria-label', /Ada Presence/, { timeout: 15_000 });
    await expect(page.getByTestId('presence')).toHaveAttribute('aria-label', /Carol Visitor/, { timeout: 15_000 });
    await expect(page.getByTestId('presence')).not.toHaveAttribute('aria-label', /Writer \d+/);
    await carol.close();
  });

  test('percent-encoded project id cannot bypass the access guard (C1)', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Alice C1' } })).json();

    const bob = await browser.newContext();
    await bob.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    // encode the first character of the id — the old raw-URL regex would skip the guard
    const enc = '%' + proj.id.charCodeAt(0).toString(16) + proj.id.slice(1);
    const res = await bob.request.get(`/api/projects/${enc}`);
    expect(res.status()).toBe(403);
    await alice.close();
    await bob.close();
  });

  test('imported projects are owned (not world-accessible) (H1)', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    // minimal zip built inline
    const { execSync } = await import('node:child_process');
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-imp-'));
    fs.writeFileSync(path.join(tmp, 'main.tex'), '\\documentclass{article}\\begin{document}x\\end{document}');
    execSync(`cd ${tmp} && zip -q -r p.zip main.tex`);
    const b64 = fs.readFileSync(path.join(tmp, 'p.zip')).toString('base64');
    const proj = await (await alice.request.post('/api/projects/import', { data: { name: 'Imported', zipBase64: b64 } })).json();
    fs.rmSync(tmp, { recursive: true, force: true });

    const bob = await browser.newContext();
    await bob.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    expect((await bob.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    expect((await bob.request.delete(`/api/projects/${proj.id}`)).status()).toBe(403);
    await alice.close();
    await bob.close();
  });

  test('project id path traversal is rejected in comments (H2)', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    // traversal id targeting the users store — must not read/write outside the comments dir
    const res = await alice.request.get('/api/projects/..%2f..%2fusers/comments');
    expect([400, 403, 404].includes(res.status())).toBeTruthy();
    await alice.close();
  });
});

test.describe('abuse controls', () => {
  test('login is rate-limited after repeated failures', async ({ request }) => {
    const email = uniq();
    let got429 = false;
    // isolate this test's limiter bucket via a dedicated client IP (server runs with TRUST_PROXY=1)
    const headers = { 'x-forwarded-for': '203.0.113.7' };
    for (let i = 0; i < 15; i++) {
      const res = await request.post('/api/auth/login', { headers, data: { email, password: 'definitely-wrong' } });
      if (res.status() === 429) { got429 = true; break; }
    }
    expect(got429).toBeTruthy();
  });
});

test.describe('invitations', () => {
  test('an invitation works only for the address it names, waits on Home without email, and can be declined or withdrawn; the owner can remove whoever accepted', async ({ browser }) => {
    // The owner, on a server that sends no email (this suite configures none).
    const owner = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
    const ownerPage = await owner.newPage();
    const aEmail = uniq();
    await register(ownerPage, aEmail, 'password123', 'Olive Owner');
    await confirmEmail(ownerPage.request, aEmail);
    const name = `Invited paper ${Date.now()}`;
    const proj = await (await ownerPage.request.post('/api/projects', { data: { name } })).json();
    await ownerPage.goto(`/p/${proj.id}`);
    await expect(ownerPage.getByTestId('editor-shell')).toBeVisible();

    const bEmail = uniq();
    await ownerPage.getByTestId('share-project').click();
    await ownerPage.getByTestId('share-emails').fill(bEmail);
    await ownerPage.getByTestId('share-invite').click();
    await expect(ownerPage.getByTestId('share-invite-manual')).toContainText(`This server doesn’t send email, so copy the invite link for ${bEmail} and send it yourself. The invitation also waits on their Home once they sign in with that address.`);
    const bRow = ownerPage.locator(`[data-testid="invite-row"][data-to="${bEmail}"]`);
    await expect(bRow.getByTestId('invite-state')).toHaveText('Pending · not emailed');
    await bRow.getByTestId('invite-copy').click();
    await expect(ownerPage.locator('.toast', { hasText: `Invite link for ${bEmail} copied` })).toBeVisible();
    const link = await ownerPage.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/\/invite\/[0-9a-f]{32}$/);
    await ownerPage.getByTestId('share-done').click();
    expect((await (await ownerPage.request.get(`/api/projects/${proj.id}`)).json()).share.collaborators).toEqual([]);

    // B follows the link signed out: the address is filled in, and after
    // signing up the same page asks to confirm it first.
    const b = await browser.newContext();
    const bPage = await b.newPage();
    await bPage.goto(link);
    await expect(bPage.getByTestId('auth-email')).toHaveValue(bEmail);
    await expect(bPage.getByTestId('auth-info')).toContainText(`Olive Owner invited ${bEmail} to a project.`);
    // a new account confirms its address first, and the page says so before anyone signs up
    await expect(bPage.getByTestId('auth-info')).toContainText('New here? Create an account with it first.');
    await expect(bPage.locator('body')).not.toContainText(name);
    // signing in and creating an account are offered side by side, and the
    // notice of who invited them stays when they pick sign-up
    await expect(bPage.getByTestId('auth-submit')).toHaveText('Sign in');
    await expect(bPage.getByTestId('auth-switch')).toHaveText('Create an account');
    await bPage.getByTestId('auth-switch').click();
    await expect(bPage.getByTestId('auth-info')).toContainText(`Olive Owner invited ${bEmail} to a project.`);
    await bPage.getByTestId('auth-name').fill('Bob');
    await bPage.getByTestId('auth-password').fill('password123');
    await bPage.getByTestId('auth-submit').click();
    await expect(bPage.getByTestId('invite-unconfirmed')).toBeVisible();
    await expect(bPage.getByTestId('invite-unconfirmed')).not.toContainText(name);
    await expect(bPage.getByTestId('invite-unconfirmed-text')).toContainText('That is your address, but it isn’t confirmed yet.');
    expect((await b.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    // the confirmation link leads back to this invitation, which it then answers
    const confirmLink = await confirmationLink(b.request, bEmail);
    expect(new URL(confirmLink, 'http://x').pathname).toBe(new URL(link).pathname);
    await bPage.goto(confirmLink);
    await expect(bPage.getByTestId('invite-pending')).toContainText(`Olive Owner invited you to “${name}”`);
    expect((await b.request.get(`/api/projects/${proj.id}`)).status()).toBe(403); // confirmed, not accepted

    // C, signed in as someone else, opens B's link: no project, no access
    const c = await browser.newContext();
    const cPage = await c.newPage();
    const cEmail = uniq();
    await register(cPage, cEmail, 'password123', 'Carol');
    await confirmEmail(c.request, cEmail);
    await cPage.goto(link);
    const mismatch = cPage.getByTestId('invite-mismatch');
    await expect(mismatch).toContainText(`This invitation is for ${bEmail}. You’re signed in as ${cEmail}. Sign in with ${bEmail}, or ask Olive Owner to invite ${cEmail}.`);
    await expect(mismatch).not.toContainText(name);
    expect((await c.request.post(`${new URL(link).pathname.replace('/invite/', '/api/invitations/')}/accept`)).status()).toBe(403);
    expect((await c.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

    // B finds the invitation on Home and accepts it there
    await bPage.goto('/');
    const offer = bPage.locator(`[data-testid="home-invitation"][data-project="${proj.id}"]`);
    await expect(offer).toContainText(`Olive Owner invited you to ${name}`);
    await expect(bPage.getByTestId(`project-card-${proj.id}`)).toHaveCount(0);
    await offer.getByTestId('home-invitation-accept').click();
    await expect(bPage.locator('.toast', { hasText: `You joined “${name}”` })).toBeVisible();
    await expect(bPage.getByTestId(`project-card-${proj.id}`)).toBeVisible();
    await bPage.locator('.toast', { hasText: `You joined “${name}”` }).getByTestId('home-invitation-open').click();
    await expect(bPage.getByTestId('editor-shell')).toBeVisible();
    await bPage.goto(link);
    await expect(bPage.getByTestId('invite-accepted')).toBeVisible();
    await bPage.getByTestId('invite-open').click();
    await expect(bPage).toHaveURL(new RegExp(`/p/${proj.id}`));

    // C is invited too, and accepts from the invitation page
    const cInvite = await (await ownerPage.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: cEmail } })).json();
    const cLink = cInvite.invitations.find((i: { to: string }) => i.to === cEmail).link;
    await cPage.goto(cLink);
    await expect(cPage.getByTestId('invite-pending')).toContainText(`Olive Owner invited you to “${name}”`);
    await cPage.getByTestId('invite-accept').click();
    await expect(cPage.getByTestId('editor-shell')).toBeVisible();
    expect((await c.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();

    // D declines; the owner sees it and can invite again
    const dEmail = uniq();
    const d = await browser.newContext();
    const dPage = await d.newPage();
    await register(dPage, dEmail, 'password123', 'Dave');
    await confirmEmail(d.request, dEmail);
    const dInvite = await (await ownerPage.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: dEmail } })).json();
    await dPage.goto(dInvite.invitations.find((i: { to: string }) => i.to === dEmail).link);
    await dPage.getByTestId('invite-decline').click();
    await dPage.getByTestId('dialog-confirm').click();
    await expect(dPage.getByTestId('invite-declined-now')).toBeVisible();
    expect((await d.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

    // E is withdrawn before answering
    const eEmail = uniq();
    await ownerPage.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: eEmail } });
    await ownerPage.getByTestId('share-project').click();
    const dRow = ownerPage.locator(`[data-testid="invite-row"][data-to="${dEmail}"]`);
    await expect(dRow.getByTestId('invite-state')).toHaveText('Declined');
    await dRow.getByTestId('invite-role').click();
    await expect(ownerPage.getByTestId('invite-again')).toBeVisible();
    await ownerPage.keyboard.press('Escape');
    await expect(ownerPage.locator(`[data-testid="invite-row"][data-to="${bEmail}"]`)).toHaveCount(0); // accepted: on the list of people instead
    expect(await peopleOnList(ownerPage)).toEqual([bEmail, cEmail]);
    // the people are named after their accounts, the address under the name
    await expect(ownerPage.locator(`[data-testid="person-row"][data-to="${bEmail}"]`)).toContainText(bEmail);
    await expect(ownerPage.getByTestId('share-emails')).toHaveValue(''); // the field only invites
    const eRow = ownerPage.locator(`[data-testid="invite-row"][data-to="${eEmail}"]`);
    const eLink = (await (await ownerPage.request.get(`/api/projects/${proj.id}/invitations`)).json()).find((i: { to: string }) => i.to === eEmail).link;
    await roleMenu(ownerPage, eRow, 'invite-role', 'invite-withdraw');
    await expect(eRow).toHaveCount(0);
    await ownerPage.keyboard.press('Escape');
    const e = await browser.newContext();
    const ePage = await e.newPage();
    await register(ePage, eEmail, 'password123', 'Erin');
    await confirmEmail(e.request, eEmail);
    await ePage.goto('/');
    await expect(ePage.getByTestId('home-invitations')).toHaveCount(0);
    await ePage.goto(eLink);
    await expect(ePage.getByTestId('invite-withdrawn')).toContainText('Olive Owner withdrew this invitation.');
    expect((await e.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

    // The owner removes C, who has the project open; B keeps access
    await ownerPage.getByTestId('share-project').click();
    const cPerson = ownerPage.locator(`[data-testid="person-row"][data-to="${cEmail}"]`);
    await roleMenu(ownerPage, cPerson, 'person-role', 'person-remove');
    // the account's name over the address, and in the question
    await expect(cPerson.getByTestId('person-name')).toHaveText('Carol');
    await expect(ownerPage.getByTestId('dialog-title')).toHaveText('Remove Carol?');
    await ownerPage.getByTestId('dialog-cancel').click();
    await expect(cPerson).toBeVisible();
    // focus is back on the role button, inside the dialog
    await expect(cPerson.getByTestId('person-role')).toBeFocused();
    await roleMenu(ownerPage, cPerson, 'person-role', 'person-remove');
    await expect(ownerPage.getByTestId('dialog-message')).toContainText(`Carol loses access to “${name}” right away.`);
    await ownerPage.getByTestId('dialog-confirm').click();
    await expect(ownerPage.locator('.toast', { hasText: 'Removed Carol' })).toBeVisible();
    expect(await peopleOnList(ownerPage)).toEqual([bEmail]);
    // the row is gone: focus moves to a neighbour, not onto the page
    expect(await focusInShare(ownerPage)).toBe(true);
    expect((await c.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    expect((await b.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();
    // C's open editor learns it on reconnecting, and leaves
    await expect(cPage.locator('.toast', { hasText: `You no longer have access to “${name}”` })).toBeVisible();
    await expect(cPage.getByTestId('editor-shell')).toHaveCount(0);
    await ownerPage.keyboard.press('Escape');
    await expect(ownerPage.getByTestId('share-modal')).toHaveCount(0);
    expect((await (await ownerPage.request.get(`/api/projects/${proj.id}`)).json()).share.collaborators).toEqual([bEmail]);

    for (const ctx of [owner, b, c, d, e]) await ctx.close();
  });
});

test.describe('email confirmation', () => {
  test('an invitation by email waits until the invitee confirms the address', async ({ page, browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Shared Before Signup' } })).json();
    const bEmail = uniq();
    expect((await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bEmail] } })).ok()).toBeTruthy();

    // whoever signs up with the address first sees nothing yet
    await register(page, bEmail, 'password123', 'Bob');
    const banner = page.getByTestId('email-confirm-banner');
    await expect(banner).toContainText('Confirm your email address to see projects shared with you.');
    await expect(banner).toContainText('ask its administrator'); // the e2e server mails nothing
    await expect(page.getByTestId('projects-empty')).toBeVisible();
    expect((await page.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

    // without email, asking again keeps the link the operator may have sent
    const first = await confirmationLink(page.request, bEmail);
    await page.getByTestId('email-confirm-resend').click();
    await expect(page.locator('.toast').filter({ hasText: 'a link they already sent still works' })).toBeVisible();
    const second = await confirmationLink(page.request, bEmail);
    expect(second).not.toBe(first);
    await page.goto(first.replace(/confirm_email=[^&]+/, 'confirm_email=not-a-link'));
    await expect(page.getByTestId('email-confirm-notice')).toContainText('expired, was replaced by a newer one');
    await expect(page).not.toHaveURL(/confirm_email/);
    await page.getByTestId('email-confirm-notice-close').click();
    await expect(banner).toBeVisible();

    await expect(page.getByTestId('home-invitations')).toHaveCount(0); // not offered to an unconfirmed address

    await page.goto(first);
    await expect(page.getByTestId('email-confirm-notice')).toContainText('Your email address is confirmed.');
    await expect(page).not.toHaveURL(/confirm_email/);
    await expect(banner).toHaveCount(0);
    const offer = page.locator(`[data-testid="home-invitation"][data-project="${proj.id}"]`);
    await expect(offer).toContainText('Alice invited you to Shared Before Signup');
    expect((await page.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    await offer.getByTestId('home-invitation-accept').click();
    await expect(page.getByTestId('home-invitations')).toHaveCount(0);
    await expect(page.getByTestId('project-grid')).toContainText('Shared Before Signup');
    expect((await page.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();
    await alice.close();
  });

  test('a link opened while signed out asks to sign in, then confirms', async ({ browser }) => {
    const email = uniq();
    const signup = await browser.newContext();
    expect((await signup.request.post('/api/auth/register', { data: { email, password: 'password123' } })).ok()).toBeTruthy();
    const link = await confirmationLink(signup.request, email);
    await signup.close();

    const other = await browser.newContext();
    const page = await other.newPage();
    await page.goto(link);
    await expect(page.getByTestId('auth-info')).toHaveText('Sign in to confirm your email address.');
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password123');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('email-confirm-notice')).toContainText('Your email address is confirmed.');
    await expect(page.getByTestId('email-confirm-banner')).toHaveCount(0);
    const me = await (await page.request.get('/api/auth/me')).json();
    expect(me.user.emailPending).toBeUndefined();
    await other.close();
  });

  test('a confirmed account that opens the link for another account is told how to use it', async ({ page, browser }) => {
    const pendingEmail = uniq();
    const signup = await browser.newContext();
    expect((await signup.request.post('/api/auth/register', { data: { email: pendingEmail, password: 'password123' } })).ok()).toBeTruthy();
    const link = await confirmationLink(signup.request, pendingEmail);

    const confirmedEmail = uniq();
    await register(page, confirmedEmail, 'password123', 'Bea');
    await page.goto(await confirmationLink(page.request, confirmedEmail));
    await expect(page.getByTestId('email-confirm-notice')).toContainText('Your email address is confirmed.');

    await page.goto(link);
    const notice = page.getByTestId('email-confirm-notice');
    await expect(notice).toContainText(`(${confirmedEmail}) is already confirmed`);
    await expect(notice).toContainText('If the link is for another account, sign out, open the link again and sign in to that account.');

    // the link was not spent: the account it was for still confirms with it
    const confirm = await signup.newPage();
    await confirm.goto(link);
    await expect(confirm.getByTestId('email-confirm-notice')).toContainText('Your email address is confirmed.');
    await signup.close();
  });
});

test.describe('per-account sign-in limit', () => {
  test('after five failures from anywhere the form waits, but the owner\'s browser goes in', async ({ browser }) => {
    const email = uniq();
    const owner = await browser.newContext();
    expect((await owner.request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Owner' } })).ok()).toBeTruthy();
    expect((await owner.cookies()).some((c) => c.name === 'aldine_device')).toBe(false);
    // a sign-up proves nothing about the browser; a correct sign-in does
    await owner.request.post('/api/auth/logout');
    expect((await owner.request.post('/api/auth/login', { headers: { 'x-forwarded-for': '198.51.99.1' }, data: { email, password: 'password123' } })).ok()).toBeTruthy();
    await owner.request.post('/api/auth/logout');

    // five wrong passwords, each from its own address (TRUST_PROXY=1)
    const attacker = await browser.newContext();
    for (let i = 1; i <= 5; i++) {
      const r = await attacker.request.post('/api/auth/login', { headers: { 'x-forwarded-for': `198.51.100.${i}` }, data: { email, password: 'guess' } });
      expect(r.status()).toBe(401);
    }
    // The wait runs from the start of the previous try, so on a slow machine
    // the password check alone can outlast the first (1 s) wait; the doubled
    // ones cannot.
    const throttledTry = async (prefix: string, address: string) => {
      for (let i = 6; i <= 9; i++) {
        const r = await attacker.request.post('/api/auth/login', { headers: { 'x-forwarded-for': `${prefix}.${i}` }, data: { email: address, password: 'guess' } });
        if (r.status() !== 401) return r;
      }
      throw new Error(`no try at ${address} was throttled`);
    };
    const throttled = await throttledTry('198.51.100', email);
    expect(throttled.status()).toBe(429);
    expect(Number(throttled.headers()['retry-after'])).toBeGreaterThan(0);

    // an email nobody registered answers the same way
    const ghost = uniq();
    for (let i = 1; i <= 5; i++) await attacker.request.post('/api/auth/login', { headers: { 'x-forwarded-for': `198.51.101.${i}` }, data: { email: ghost, password: 'guess' } });
    const ghostThrottled = await throttledTry('198.51.101', ghost);
    expect(ghostThrottled.status()).toBe(429);
    expect((await ghostThrottled.json()).error).toMatch(/^Too many failed sign-ins to this account\. Try again in \d+ seconds?\.$/);

    // a new browser: the form says so and waits out Retry-After
    const fresh = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.10' } });
    const freshPage = await fresh.newPage();
    await freshPage.goto('/');
    await freshPage.getByTestId('auth-email').fill(email);
    await freshPage.getByTestId('auth-password').fill('guess');
    // A try after the wait ran out goes ahead (and doubles the next wait), so
    // the form may need a second one before it is throttled.
    const error = freshPage.getByTestId('auth-error');
    for (let i = 0; i < 4; i++) {
      await freshPage.getByTestId('auth-submit').click();
      await expect(error).toBeVisible();
      if ((await error.textContent())?.startsWith('Too many failed')) break;
    }
    await expect(error).toContainText('Too many failed sign-ins to this account. Try again in');
    await expect(freshPage.getByTestId('auth-submit')).toBeDisabled();
    await expect(freshPage.getByTestId('auth-submit')).toHaveText(/Try again in \d+ s/);
    await expect(freshPage.getByTestId('auth-submit')).toBeEnabled({ timeout: 10_000 });

    // the browser that signed in before goes straight in with the right password
    const ownerPage = await owner.newPage();
    await ownerPage.goto('/');
    await ownerPage.getByTestId('auth-email').fill(email);
    await ownerPage.getByTestId('auth-password').fill('password123');
    await ownerPage.getByTestId('auth-submit').click();
    await expect(ownerPage.getByTestId('new-project')).toBeVisible();

    await owner.close();
    await attacker.close();
    await fresh.close();
  });
});

test.describe('auth depth', () => {
  test('logout revokes the session server-side (stale cookie is invalid)', async ({ browser }) => {
    const ctx = await browser.newContext();
    const email = uniq();
    await ctx.request.post('/api/auth/register', { data: { email, password: 'password123' } });
    // capture the session cookie, then log out
    const cookies = await ctx.cookies();
    const session = cookies.find((c) => c.name === 'aldine_session');
    expect(session).toBeTruthy();
    await ctx.request.post('/api/auth/logout');
    // replay the stale cookie in a fresh context → must be rejected (revoked)
    const stale = await browser.newContext();
    await stale.addCookies([{ name: 'aldine_session', value: session!.value, url: `http://localhost:${process.env.E2E_AUTH_PORT || 3200}` }]);
    const me = await (await stale.request.get('/api/auth/me')).json();
    expect(me.user).toBeNull();
    await ctx.close(); await stale.close();
  });

  test('changing password revokes other sessions', async ({ browser }) => {
    const email = uniq();
    const s1 = await browser.newContext();
    await s1.request.post('/api/auth/register', { data: { email, password: 'password123' } });
    const s2 = await browser.newContext();
    await s2.request.post('/api/auth/login', { data: { email, password: 'password123' } });
    // s2 changes the password → s1's session should be revoked
    await s2.request.post('/api/auth/password', { data: { currentPassword: 'password123', newPassword: 'newpassword456' } });
    const s1me = await (await s1.request.get('/api/auth/me')).json();
    expect(s1me.user).toBeNull();
    // and the new password works
    const relog = await s1.request.post('/api/auth/login', { data: { email, password: 'newpassword456' } });
    expect(relog.ok()).toBeTruthy();
    await s1.close(); await s2.close();
  });

  test('a session used again after a day lasts 30 days from then, and its cookie with it', async ({ browser }) => {
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.91' } });
    expect((await ctx.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } })).ok()).toBeTruthy();
    const daysLeft = async () => {
      const session = (await ctx.cookies()).find((c) => c.name === 'aldine_session');
      return (session!.expires - Date.now() / 1000) / 86400;
    };
    expect(await daysLeft()).toBeGreaterThan(29.9);
    // The session and its cookie as if signed in ten days ago.
    expect((await ctx.request.post('/api/test/age-session', { data: { days: 10 } })).ok()).toBeTruthy();
    expect(await daysLeft()).toBeLessThan(20.1);
    const used = await ctx.request.get('/api/auth/me');
    expect((await used.json()).user).toBeTruthy();
    expect(used.headers()['set-cookie']).toContain('aldine_session=');
    expect(await daysLeft()).toBeGreaterThan(29.9);
    // Renewed once a day: the next request leaves the cookie as it is.
    const again = await ctx.request.get('/api/auth/me');
    expect(again.headers()['set-cookie']).toBeUndefined();
    await ctx.close();
  });

  test('forgot-password → reset flow works from the login screen and revokes agent access', async ({ page, request }) => {
    const email = uniq();
    // register, mint an agent token, then sign out
    await register(page, email);
    const { token } = await (await page.request.post('/api/tokens', { data: { name: 'Script' } })).json();
    const bearer = { authorization: `Bearer ${token}` };
    expect((await request.get('/api/projects', { headers: bearer })).status()).toBe(200);
    await page.goto('/');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    // forgot flow (self-host echo returns the token → reset mode)
    await page.getByTestId('auth-forgot').click();
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-token')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('auth-token')).not.toHaveValue('', { timeout: 10_000 });
    await page.getByTestId('auth-password').fill('brandnewpass1');
    await page.getByTestId('auth-submit').click();
    // back to login, told the token went with the old password
    await expect(page.getByTestId('auth-info')).toContainText('Password updated, and agent access was revoked', { timeout: 10_000 });
    expect((await request.get('/api/projects', { headers: bearer })).status()).toBe(401);
    // sign in with the new password
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('brandnewpass1');
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('account-menu')).toBeVisible({ timeout: 15_000 });
  });

  test('Forgot password says where the reset link goes: the inbox, or on a server without email the administrator', async ({ page }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.65' });
    // The suite's server echoes the token instead; this is the answer of one that only logs it.
    await page.route('**/api/auth/reset-request', (route) => route.fulfill({ json: { ok: true } }));
    await page.goto('/');
    await page.getByTestId('auth-forgot').click();
    await page.getByTestId('auth-email').fill(uniq());
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-info')).toHaveText('This server doesn’t send email. Ask the administrator for a reset link.');

    // a server that mails reset links says so
    await page.route('**/api/auth/me', async (route) => route.fulfill({ json: { ...(await (await route.fetch()).json()), sendsEmail: true } }));
    await page.reload();
    await page.getByTestId('auth-forgot').click();
    await page.getByTestId('auth-email').fill(uniq());
    await page.getByTestId('auth-submit').click();
    await expect(page.getByTestId('auth-info')).toHaveText('If an account exists for that email, a reset link has been sent.');
  });

  test('change password is a form a password manager can fill, and says in place what went wrong', async ({ page }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    await page.context().setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.66' });
    const email = uniq();
    await register(page, email);
    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    const settings = page.getByTestId('account-settings');
    await expect(settings).toBeVisible();
    // no footer: the password is changed in its own row, under Sign-in and security
    await expect(settings.locator('.modal__row')).toHaveCount(0);
    await settings.getByTestId('account-tab-security').click();
    await settings.getByTestId('account-password-change').click();
    await expect(settings.getByLabel('Current password')).toBeFocused();
    // the account the new password belongs to, for the manager to update
    await expect(settings.getByTestId('change-password-form').locator('input[autocomplete="username"]')).toHaveValue(email);
    const current = settings.getByLabel('Current password');
    const next = settings.getByLabel('New password');
    await expect(current).toHaveAttribute('autocomplete', 'current-password');
    await expect(current).toHaveAttribute('type', 'password');
    await expect(next).toHaveAttribute('autocomplete', 'new-password');
    await expect(next).toHaveAttribute('type', 'password');
    await expect(next).toHaveAccessibleDescription('At least 8 characters.');

    // too short: said under the fields, nothing sent
    let sent = 0;
    page.on('request', (r) => { if (r.url().endsWith('/api/auth/password')) sent += 1; });
    await current.fill('password123');
    await next.fill('short');
    await next.press('Enter');
    await expect(settings.getByRole('alert')).toHaveText('New password must be at least 8 characters');
    expect(sent).toBe(0);
    // a wrong current password: the server's answer, and the dialog stays
    await current.fill('not-my-password');
    await next.fill('changed-pw-42');
    await current.press('Enter');
    await expect(settings.getByTestId('password-error')).toHaveText('Current password is incorrect');
    expect(sent).toBe(1);
    // Enter in either field sends the form
    await current.fill('password123');
    await expect(settings.getByTestId('password-error')).toHaveCount(0);
    await next.press('Enter');
    await expect(page.locator('.toast', { hasText: 'Password updated' })).toBeVisible();
    await expect(settings).toHaveCount(0);
    expect((await page.request.post('/api/auth/login', { headers: { 'x-forwarded-for': '203.0.113.22' }, data: { email, password: 'changed-pw-42' } })).ok()).toBeTruthy();
  });

  test('SSO endpoints 404 for unconfigured providers, and only configured ones show a button', async ({ page, request }) => {
    for (const p of ['github', 'google']) {
      expect((await request.get(`/api/auth/oauth/${p}`, { maxRedirects: 0 })).status()).toBe(404);
    }
    expect((await request.get('/api/auth/oauth/orcid', { maxRedirects: 0 })).status()).toBe(302);
    await page.goto('/');
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await expect(page.getByTestId('oauth-github')).toHaveCount(0);
    await expect(page.getByTestId('oauth-google')).toHaveCount(0);
    await expect(page.getByTestId('oauth-orcid')).toBeVisible();
  });

  test('change password from account settings revokes other sessions and agent access', async ({ page, browser, request }) => {
    const email = uniq();
    await register(page, email);
    // a second session for the same account (should be revoked by the change);
    // its own client address keeps it off the per-address sign-in limit the
    // rest of the suite shares (TRUST_PROXY=1)
    const own = { 'x-forwarded-for': '203.0.113.21' };
    const other = await browser.newContext();
    await other.request.post('/api/auth/login', { headers: own, data: { email, password: 'password123' } });
    // and an agent token (should be revoked too)
    const { token } = await (await page.request.post('/api/tokens', { data: { name: 'Script' } })).json();
    const bearer = { authorization: `Bearer ${token}` };
    expect((await request.get('/api/projects', { headers: bearer })).status()).toBe(200);

    // open account settings and change the password
    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    await expect(page.getByTestId('account-settings')).toBeVisible();
    await page.getByTestId('account-tab-security').click();
    await page.getByTestId('account-password-change').click();
    await page.getByTestId('current-password').fill('password123');
    await page.getByTestId('new-password').fill('changed-pw-99');
    await page.getByTestId('save-password').click();
    await expect(page.locator('.toast', { hasText: 'Password updated' })).toContainText('Agent access was revoked');

    // the other session and the token are now revoked
    await expect.poll(async () => (await (await other.request.get('/api/auth/me')).json()).user).toBeNull();
    expect((await request.get('/api/projects', { headers: bearer })).status()).toBe(401);
    // and the new password works
    expect((await request.post('/api/auth/login', { headers: own, data: { email, password: 'changed-pw-99' } })).ok()).toBeTruthy();
    await other.close();
  });
});

test.describe('plan metering', () => {
  test('/api/usage requires sign-in and reports compile usage', async ({ browser }) => {
    const anon = await browser.newContext();
    expect((await anon.request.get('/api/usage')).status()).toBe(401);
    const ctx = await browser.newContext();
    await ctx.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    const u = await (await ctx.request.get('/api/usage')).json();
    expect(typeof u.seconds).toBe('number');
    expect(typeof u.quotaSeconds).toBe('number');
    expect(typeof u.metering).toBe('boolean');
    expect(u.month).toMatch(/^\d{4}-\d{2}$/);
    await anon.close(); await ctx.close();
  });
});

test.describe('collab under auth', () => {
  test('opening a file loads its content (collab socket authenticates)', async ({ page, request }) => {
    const email = uniq();
    await register(page, email);
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Collab Auth' } })).json();
    await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'paper/chapters/five.tex', content: 'LOADED-UNDER-AUTH-42\n' } });
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('dir-paper').click();
    await page.getByTestId('dir-paper/chapters').click();
    await page.getByTestId('file-paper/chapters/five.tex').click();
    // before the token fix this stayed blank (collab never authenticated)
    await expect(page.locator('.cm-content')).toContainText('LOADED-UNDER-AUTH-42', { timeout: 15_000 });
  });

});

test.describe('cookies', () => {
  // #26: the browser sends every cookie on the host, so a neighbouring app's
  // `x=100%` used to throw URIError in the onRequest hook and 500 every request.
  test('a malformed cookie on the host does not break the session', async ({ page, context, baseURL }) => {
    const email = uniq();
    await register(page, email);
    const url = new URL(baseURL!);
    await context.addCookies([
      { name: 'foreign', value: '100%', domain: url.hostname, path: '/' },
      { name: 'truncated', value: '%E0%A4%A', domain: url.hostname, path: '/' },
    ]);
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    // still signed in: the session cookie next to the malformed ones resolves
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('body')).not.toContainText('Internal server error');

    // signed out with only the malformed cookies left: the login screen, not a 500
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();
    const again = await page.goto('/');
    expect(again?.status()).toBe(200);
    await expect(page.getByTestId('auth-email')).toBeVisible();
    const me = await page.request.get('/api/auth/me');
    expect(me.status()).toBe(200);
    expect((await me.json()).user).toBeNull();
  });
});

test.describe('ownerless legacy projects', () => {
  // Fabricate the pre-auth state: a real project whose meta has no ownerId
  // (ALDINE_TEST_HOOKS=1 exposes the disown route on the test server only).
  const seedOwnerless = async (ctx: import('@playwright/test').APIRequestContext, name: string) => {
    const proj = await (await ctx.post('/api/projects', { data: { name } })).json();
    const r = await ctx.post(`/api/projects/${proj.id}/disown`);
    if (!r.ok()) throw new Error('disown hook failed — is ALDINE_TEST_HOOKS set?');
    return proj.id as string;
  };

  test('everyone sees it, nobody can manage it until claimed; first claim wins', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const id = await seedOwnerless(alice.request, 'Legacy Doc');

    const bob = await browser.newContext();
    await bob.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Bob' } });

    // listed for a stranger, readable, but not manageable
    const bobList = await (await bob.request.get('/api/projects')).json();
    const seen = bobList.find((p: { id: string }) => p.id === id);
    expect(seen).toBeTruthy();
    expect(seen.ownerId).toBeFalsy();
    expect(seen.isOwner).toBeFalsy();
    expect((await bob.request.delete(`/api/projects/${id}`)).status()).toBe(403);
    expect((await bob.request.post(`/api/projects/${id}/share`, { data: { mode: 'link' } })).status()).toBe(403);

    // simultaneous claims resolve to exactly one winner (in-process mutex)
    const [r1, r2] = await Promise.all([
      bob.request.post(`/api/projects/${id}/claim`),
      alice.request.post(`/api/projects/${id}/claim`),
    ]);
    const statuses = [r1.status(), r2.status()].sort();
    // Exactly one winner. The loser sees 409 (lost inside the claim mutex) or
    // 403 (the winner's writeMeta already landed, so the global access guard
    // rejects before the route) — both are correct denials, timing decides.
    expect(statuses[0]).toBe(200);
    expect([403, 409]).toContain(statuses[1]);

    const winner = r1.status() === 200 ? bob : alice;
    const loser = r1.status() === 200 ? alice : bob;
    expect((await (await winner.request.get(`/api/projects/${id}`)).json()).isOwner).toBe(true);
    // loser lost access entirely (project is private to the winner now)
    expect((await loser.request.get(`/api/projects/${id}`)).status()).toBe(403);
    const loserList = await (await loser.request.get('/api/projects')).json();
    expect(loserList.some((p: { id: string }) => p.id === id)).toBeFalsy();

    await alice.close();
    await bob.close();
  });

  test('claim from the project menu unlocks owner controls', async ({ browser }) => {
    const seeder = await browser.newContext();
    await seeder.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123' } });
    const id = await seedOwnerless(seeder.request, 'Claim Me');
    await seeder.close();

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await register(page, uniq());
    const card = page.getByTestId(`project-card-${id}`);
    await expect(card).toBeVisible();
    await expect(page.getByTestId(`unclaimed-${id}`)).toHaveText('Unclaimed');
    await page.getByTestId(`project-menu-${id}`).click();
    await expect(page.getByTestId(`claim-${id}`)).toBeVisible();
    await expect(page.getByTestId(`share-${id}`)).toHaveCount(0); // no owner controls pre-claim
    await page.getByTestId(`claim-${id}`).click();
    await expect(page.getByTestId('dialog-message')).toContainText('You become its owner');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.getByTestId(`unclaimed-${id}`)).toHaveCount(0);
    await page.getByTestId(`project-menu-${id}`).click();
    await expect(page.getByTestId(`share-${id}`)).toBeVisible(); // owner controls appear
    await expect(page.getByTestId(`claim-${id}`)).toHaveCount(0);
    await ctx.close();
  });

  test('a project opened through a share link is listed under Shared with me until removed', async ({ browser }) => {
    const owner = await browser.newContext();
    const ownerPage = await owner.newPage();
    await register(ownerPage, uniq(), 'password123', 'Grace Owner');
    const { id } = await (await ownerPage.request.post('/api/projects', { data: { name: 'Link Shared Paper' } })).json();
    expect((await ownerPage.request.post(`/api/projects/${id}/share`, { data: { mode: 'link', collaborators: ['invited-reader@example.com'] } })).ok()).toBeTruthy();
    await ownerPage.goto('/');
    await expect(ownerPage.getByTestId(`shared-link-${id}`)).toHaveText('Link');
    // the list the tab keeps holds no invite addresses, and a refused list takes it away
    const ownerCache = () => ownerPage.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('aldine.home.list:')).map((k) => sessionStorage.getItem(k)));
    await expect.poll(async () => (await ownerCache()).length).toBe(1);
    expect((await ownerCache())[0]).not.toContain('invited-reader');
    await ownerPage.route(/\/api\/projects$/, (route) => route.fulfill({ status: 401, json: { error: 'sign in' } }));
    await ownerPage.reload();
    await expect.poll(async () => (await ownerCache()).length).toBe(0);
    await ownerPage.unroute(/\/api\/projects$/);

    const visitor = await browser.newContext();
    const page = await visitor.newPage();
    await register(page, uniq(), 'password123', 'Ada Visitor');
    await expect(page.getByTestId(`project-card-${id}`)).toHaveCount(0);
    await page.goto(`/p/${id}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await page.goto('/?show=shared');
    await expect(page.getByTestId('filter-shared')).toHaveAttribute('aria-current', 'page');
    const card = page.getByTestId(`project-card-${id}`);
    await expect(card).toBeVisible();
    // a recipient's sheet names the owner on a chip, with the link it came through
    await expect(page.getByTestId(`owner-${id}`).locator('.chip__text')).toHaveText('Grace');
    await expect(page.getByTestId(`owner-${id}`)).toHaveAttribute('title', 'Opened through a link from Grace Owner');
    await expect(page.getByTestId(`owner-${id}`)).toHaveText('Grace'); // the first name alone, no initials
    await expect(page.getByTestId(`open-${id}`)).toHaveAccessibleDescription(/Opened through a link from Grace Owner/);
    // a recipient's menu: no rename, share or trash, but a way off the list
    await page.getByTestId(`project-menu-${id}`).click();
    await expect(page.getByTestId('menu-trash')).toHaveCount(0);
    await expect(page.getByTestId('menu-rename')).toHaveCount(0);
    const openedBefore = ((await (await page.request.get('/api/projects')).json()) as { id: string; opened: unknown }[]).find((p) => p.id === id)!.opened;
    await page.getByTestId('menu-remove').click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('.toast', { hasText: 'Removed Link Shared Paper from your list' })).toBeVisible();
    // Undo puts it back as it was (not as a new open) and focus on it
    await page.getByTestId('undo-remove').click();
    await expect(card).toBeVisible();
    await expect(page.getByTestId(`open-${id}`)).toBeFocused();
    const back = ((await (await page.request.get('/api/projects')).json()) as { id: string; opened: unknown }[]).find((p) => p.id === id);
    expect(back?.opened).toEqual(openedBefore);

    // axe with a shared project and the account menu open
    await page.getByTestId('account-menu').click();
    await expect(page.getByTestId('account-menu-list')).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    // An open menu is drawn over the page, outside its landmarks, as a popup belongs to its button.
    const axe = await new AxeBuilder({ page }).exclude('[data-testid="account-menu-list"]').analyze();
    expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`)).toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByTestId(`project-menu-${id}`).click();
    await page.getByTestId('menu-remove').click();
    await expect(card).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId('shared-empty')).toBeVisible();
    const mine = (await (await page.request.get('/api/projects')).json()) as { id: string }[];
    expect(mine.some((p) => p.id === id)).toBe(false);

    // the list kept for the tab: no addresses, and gone with the session
    const cacheKeys = () => page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('aldine.home.list:')));
    expect(await cacheKeys()).toHaveLength(1);
    expect(await page.evaluate((k) => sessionStorage.getItem(k), (await cacheKeys())[0])).not.toContain('@');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect.poll(cacheKeys).toEqual([]);

    await owner.close();
    await visitor.close();
  });
});

/**
 * ORCID sign-in against the stub in mock-orcid.mjs. Most researchers keep
 * their ORCID email private, so the account has no email at all: it is keyed
 * by the iD, and collaborators invite it by the iD.
 */
const ORCID_PRIVATE = '0000-0002-1825-0097';

async function signInWithOrcid(page: import('@playwright/test').Page, persona: 'private' | 'public') {
  await page.goto('/');
  await page.getByTestId('oauth-orcid').click();
  await expect(page.getByTestId(`persona-${persona}`)).toBeVisible();
  await page.getByTestId(`persona-${persona}`).click();
}

test.describe('ORCID sign-in', () => {
  test('an ORCID account without a public email lands in the project list and keeps its projects', async ({ page }) => {
    await signInWithOrcid(page, 'private');
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });

    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    const settings = page.getByTestId('account-settings');
    await expect(settings.getByTestId('account-orcid')).toHaveText(ORCID_PRIVATE);
    await expect(settings.getByTestId('account-email')).toHaveText('No email address on this account');
    await settings.getByTestId('account-tab-security').click();
    await expect(settings).toContainText('Single sign-on (ORCID)');
    await page.keyboard.press('Escape');

    const name = `ORCID paper ${Date.now()}`;
    await page.getByTestId('new-project').click();
    await page.getByTestId('new-project-name').fill(name);
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();

    await page.goto('/');
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await signInWithOrcid(page, 'private');
    await expect(page.getByTestId('project-grid')).toContainText(name, { timeout: 15_000 });
  });

  test('an owner invites an ORCID iD and the email-less account gets in', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: 'Invite by iD' } })).json();

    const orcid = await browser.newContext();
    const page = await orcid.newPage();
    await signInWithOrcid(page, 'private');
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    expect((await orcid.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

    const shared = await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [ORCID_PRIVATE.toLowerCase()] } });
    expect(shared.ok()).toBeTruthy();
    expect((await orcid.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);
    await page.reload();
    const offer = page.locator(`[data-testid="home-invitation"][data-project="${proj.id}"]`);
    await expect(offer).toContainText('Alice invited you to Invite by iD');
    await offer.getByTestId('home-invitation-accept').click();
    await expect(offer).toHaveCount(0);
    await expect(page.getByTestId('project-grid')).toContainText('Invite by iD');
    expect((await orcid.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();
    const list = await (await orcid.request.get('/api/projects')).json();
    expect(list.some((p: { id: string }) => p.id === proj.id)).toBeTruthy();

    await alice.close();
    await orcid.close();
  });

  test('an invitation page brings back only a sign-in started there', async ({ browser }) => {
    const alice = await browser.newContext();
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: `Come back ${Date.now()}` } })).json();
    const sent = await (await alice.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: ORCID_PRIVATE } })).json();
    const link: string = sent.invitations.find((i: { to: string }) => i.to === ORCID_PRIVATE).link;
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const pending = () => page.evaluate(() => sessionStorage.getItem('aldine.invite.resume'));

    // A sign-in started on the invitation page and abandoned at the provider…
    await page.goto(link);
    await page.getByTestId('oauth-orcid').click();
    await expect(page.getByTestId('persona-private')).toBeVisible();
    // …does not take over a later one in the same tab, started from the projects page.
    await signInWithOrcid(page, 'private');
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/$/);
    expect(await pending()).toBeNull();

    // One started there comes back to it.
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await page.goto(link);
    await page.getByTestId('oauth-orcid').click();
    await page.getByTestId('persona-private').click();
    await expect(page.getByTestId('invite-pending')).toContainText('Alice invited you to');
    await expect(page).toHaveURL(link);
    expect(await pending()).toBeNull();

    await alice.close();
    await ctx.close();
  });

  test('a project link brings back a sign-in started on it; a password sign-in there leaves nothing behind', async ({ browser }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    const alice = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.67' } });
    await alice.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Alice' } });
    const proj = await (await alice.request.post('/api/projects', { data: { name: `Open after sign-in ${Date.now()}` } })).json();
    expect((await alice.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'link', collaborators: [] } })).ok()).toBeTruthy();
    const pendingIn = (p: import('@playwright/test').Page) => p.evaluate(() => sessionStorage.getItem('aldine.project.resume'));

    // ORCID from the project's link: back on the project, not on an empty list
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.67' } });
    const page = await ctx.newPage();
    await page.goto(`/p/${proj.id}`);
    await page.getByTestId('oauth-orcid').click();
    await page.getByTestId('persona-private').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(new RegExp(`/p/${proj.id}$`));
    expect(await pendingIn(page)).toBeNull();

    // A password sign-in on the link stays there, and the projects page later stays the projects page.
    const email = uniq();
    const other = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.67' } });
    await other.request.post('/api/auth/register', { data: { email, password: 'password123' } });
    await other.clearCookies();
    const second = await other.newPage();
    await second.goto(`/p/${proj.id}`);
    await second.getByTestId('auth-email').fill(email);
    await second.getByTestId('auth-password').fill('password123');
    await second.getByTestId('auth-submit').click();
    await expect(second.getByTestId('editor-shell')).toBeVisible({ timeout: 15_000 });
    expect(await pendingIn(second)).toBeNull();
    await second.getByRole('button', { name: 'Back to projects' }).click();
    await expect(second.getByTestId('new-project')).toBeVisible();
    await expect(second).toHaveURL(/\/$/);

    await alice.close();
    await ctx.close();
    await other.close();
  });

  test('the consent page brings back only a sign-in started there', async ({ page, request, baseURL }) => {
    const reg = await request.post('/oauth/register', { data: { client_name: 'Come back e2e', redirect_uris: ['http://127.0.0.1:9/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'] } });
    expect(reg.status()).toBe(201);
    const { client_id } = await reg.json();
    const consent = `/oauth/authorize?${new URLSearchParams({
      response_type: 'code', client_id, redirect_uri: 'http://127.0.0.1:9/callback', state: 'come-back',
      code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', code_challenge_method: 'S256', scope: 'projects', resource: `${baseURL}/mcp`,
    })}`;
    const pending = () => page.evaluate(() => sessionStorage.getItem('aldine.oauth.resume'));

    // A sign-in started on the consent page and abandoned at the provider…
    await page.goto(consent);
    await page.getByTestId('oauth-orcid').click();
    await expect(page.getByTestId('persona-private')).toBeVisible();
    // …does not take over a later one in the same tab, started from the projects page.
    await signInWithOrcid(page, 'private');
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/$/);
    expect(await pending()).toBeNull();

    // One started there comes back to it, with the same request.
    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('auth-email')).toBeVisible();
    await page.goto(consent);
    await page.getByTestId('oauth-orcid').click();
    await page.getByTestId('persona-private').click();
    await expect(page.getByTestId('oauth-consent')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('oauth-client-name')).toContainText('Come back e2e');
    expect(page.url()).toContain('state=come-back');
    expect(await pending()).toBeNull();
  });

  test('a public ORCID email never signs into a password account with that address', async ({ page, request }) => {
    // The address the public persona exposes; registered as a password account
    // first (a re-run finds it already there, which is the same situation).
    await request.post('/api/auth/register', { data: { email: 'sofia.garcia@example.org', password: 'password123', name: 'Sofia' } });
    await signInWithOrcid(page, 'public');
    await expect(page.locator('body')).toContainText('sign in with your password');
    await page.goto('/');
    await expect(page.getByTestId('auth-email')).toBeVisible();
  });
});

test.describe('git hosts in account settings', () => {
  test('lists the connected hosts, and Disconnect unbinds one', async ({ page }) => {
    // No git host mock runs in this suite: the list and the unbind are
    // answered here, the dialog's own behavior is what is under test.
    let rows = [
      { provider: 'github', login: 'octo' },
      { provider: 'gitea', login: 'robin', baseUrl: 'https://codeberg.org' },
    ];
    const unbound: string[] = [];
    await page.route('**/api/remotes/connections', (route) => route.fulfill({ json: rows }));
    await page.route('**/api/remotes/*/disconnect', (route) => {
      const provider = new URL(route.request().url()).pathname.split('/').at(-2)!;
      unbound.push(provider);
      rows = rows.filter((r) => r.provider !== provider);
      return route.fulfill({ json: { ok: true } });
    });

    await page.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Robin' } });
    await page.goto('/');
    await expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    await page.getByTestId('account-tab-connections').click();
    const hosts = page.getByTestId('account-settings').getByTestId('account-git-hosts');
    await expect(hosts.getByTestId('account-git-github')).toContainText('GitHub');
    await expect(hosts.getByTestId('account-git-github')).toContainText('octo');
    await expect(hosts.getByTestId('account-git-gitea')).toContainText('robin on codeberg.org');

    await hosts.getByTestId('account-git-github-disconnect').click();
    await expect(page.locator('.toast', { hasText: 'Disconnected GitHub' })).toBeVisible();
    await expect(hosts.getByTestId('account-git-github')).toHaveCount(0);
    expect(unbound).toEqual(['github']);

    await hosts.getByTestId('account-git-gitea-disconnect').click();
    await expect(hosts.getByTestId('account-git-none')).toContainText('None connected');
  });

  test('the connections list needs a signed-in user', async ({ request }) => {
    expect((await request.get('/api/remotes/connections')).status()).toBe(401);
  });
});

test.describe('names and the trash', () => {
  test('the account name is changed in Account settings, and others see the new one (acct-2)', async ({ browser }) => {
    // its own client address keeps it off the sign-in limit the suite shares
    const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.71' } });
    const page = await ctx.newPage();
    const email = uniq();
    await register(page, email, 'password123', 'jsmith42');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Named Paper' } })).json();
    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    const settings = page.getByTestId('account-settings');
    await expect(settings.getByTestId('account-name')).toHaveText('jsmith42');
    await settings.getByTestId('account-name-edit').click();
    await settings.getByTestId('account-name-input').fill('   ');
    await settings.getByTestId('account-name-input').press('Enter');
    await expect(settings.getByTestId('account-name-error')).toHaveText('Enter a name');
    // Escape puts the name back and keeps the dialog
    await settings.getByTestId('account-name-input').press('Escape');
    await expect(settings.getByTestId('account-name')).toHaveText('jsmith42');
    await expect(settings.getByTestId('account-name-edit')).toBeFocused();
    await expect(settings).toBeVisible();
    await settings.getByTestId('account-name-edit').click();
    await settings.getByTestId('account-name-input').fill('Jane Smith');
    await settings.getByTestId('account-name-input').press('Enter');
    await expect(page.locator('.toast', { hasText: 'Co-authors now see you as Jane Smith' })).toBeVisible();
    await expect(settings.getByTestId('account-name')).toHaveText('Jane Smith');
    await page.keyboard.press('Escape');
    // two-letter initials on the avatar
    await expect(page.locator('.home-avatar__face')).toHaveText('JS');
    expect((await (await page.request.get('/api/auth/me')).json()).user.name).toBe('Jane Smith');
    expect((await (await page.request.get(`/api/projects/${proj.id}`)).json()).ownerName).toBe('Jane Smith');
    // an access token is the agent's, not the person: it cannot rename the account
    const { token } = await (await page.request.post('/api/tokens', { data: { name: 'agent' } })).json();
    const renamed = await page.request.fetch('/api/auth/me', { method: 'PATCH', headers: { authorization: `Bearer ${token}`, cookie: '' }, data: { name: 'Mallory' } });
    expect(renamed.status()).toBe(403);
    expect((await (await page.request.get('/api/auth/me')).json()).user.name).toBe('Jane Smith');
    await page.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await ctx.close();
  });

  test('trashing a shared project asks first, and its co-author is told why it went (home-1)', async ({ browser }) => {
    const owner = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.72' } });
    const ownerPage = await owner.newPage();
    const ownerEmail = uniq();
    await register(ownerPage, ownerEmail, 'password123', 'Olive Owner');
    await confirmEmail(ownerPage.request, ownerEmail);
    const proj = await (await ownerPage.request.post('/api/projects', { data: { name: 'Shared Then Trashed' } })).json();
    const b = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.72' } });
    const bPage = await b.newPage();
    const bEmail = uniq();
    await register(bPage, bEmail, 'password123', 'Bea');
    await confirmEmail(b.request, bEmail);
    expect((await ownerPage.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [bEmail] } })).ok()).toBeTruthy();
    await acceptInvitation(b.request, proj.id);
    await bPage.goto(`/p/${proj.id}`);
    await expect(bPage.getByTestId('editor-shell')).toBeVisible();
    await expect(bPage.locator('.cm-content')).toContainText('documentclass', { timeout: 15_000 });

    await ownerPage.goto('/');
    const card = ownerPage.getByTestId(`project-card-${proj.id}`);
    await ownerPage.getByTestId(`project-menu-${proj.id}`).click();
    await ownerPage.getByTestId('menu-trash').click();
    await expect(ownerPage.getByTestId('dialog-title')).toHaveText('Move “Shared Then Trashed” to the trash?');
    await expect(ownerPage.getByTestId('dialog-message')).toHaveText('Its co-author loses access until you restore it.');
    await ownerPage.getByTestId('dialog-cancel').click();
    await expect(card).toBeVisible();
    expect((await bPage.request.get(`/api/projects/${proj.id}`)).ok()).toBeTruthy();
    // the Delete key asks the same
    await ownerPage.getByTestId(`open-${proj.id}`).focus();
    await ownerPage.keyboard.press('Delete');
    await expect(ownerPage.getByTestId('dialog-message')).toHaveText('Its co-author loses access until you restore it.');
    await ownerPage.getByTestId('dialog-confirm').click();
    await expect(card).toHaveCount(0);

    // the co-author, editing it, learns why it went and lands on their list
    await expect(bPage.locator('.toast', { hasText: 'The owner moved this project to the trash' })).toBeVisible({ timeout: 20_000 });
    await expect(bPage.getByTestId('editor-shell')).toHaveCount(0);
    expect(await (await ownerPage.request.get(`/api/projects/${proj.id}`)).json()).toMatchObject({ code: 'trashed', error: 'This project is in the trash' });
    // someone it was never open to learns nothing about it
    const c = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.72' } });
    const cPage = await c.newPage();
    await register(cPage, uniq(), 'password123', 'Carl');
    expect(await (await cPage.request.get(`/api/projects/${proj.id}`)).json()).toEqual({ error: 'project not found' });

    await ownerPage.request.delete(`/api/projects/${proj.id}?permanent=1`);
    await owner.close();
    await b.close();
    await c.close();
  });
});

test.describe('view-only sharing', () => {
  test('someone invited as Can review reads and comments, cannot change the files, and edits as soon as the owner lets them', async ({ browser }) => {
    const headers = { 'x-forwarded-for': '203.0.113.81' };
    const owner = await browser.newContext({ extraHTTPHeaders: headers });
    const page = await owner.newPage();
    await register(page, uniq(), 'password123', 'Olive Owner');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Draft For Readers' } })).json();
    await page.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'READER-TEXT stays as it is.\n' } });

    const reader = await browser.newContext({ extraHTTPHeaders: headers });
    const rEmail = uniq();
    await reader.request.post('/api/auth/register', { data: { email: rEmail, password: 'password123', name: 'Rhea Reader' } });
    await confirmEmail(reader.request, rEmail);

    // the owner invites her as Can review
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toContainText('READER-TEXT');
    await page.getByTestId('share-project').click();
    // #318: the address field takes the row, the role menu stays compact and inside the dialog
    const field = (await page.getByTestId('share-emails').boundingBox())!;
    const role = (await page.getByTestId('share-invite-role').boundingBox())!;
    const dialog = (await page.getByRole('dialog').boundingBox())!;
    expect(field.width).toBeGreaterThan(role.width * 2);
    expect(role.x + role.width).toBeLessThanOrEqual(dialog.x + dialog.width);
    await page.getByTestId('share-emails').fill(rEmail);
    await page.getByTestId('share-invite-role').click();
    // each role says what it allows
    await expect(page.getByTestId('role-review')).toContainText('Comment, suggest changes and typeset');
    await expect(page.getByTestId('role-view')).toContainText('Read and typeset');
    await page.getByTestId('role-review').click();
    await expect(page.getByTestId('share-invite-role')).toHaveText('Can review');
    await page.getByTestId('share-invite').click();
    await expect(page.getByTestId('share-invite-result')).toBeVisible();
    await expect(page.locator(`[data-testid="invite-row"][data-to="${rEmail}"]`).getByTestId('invite-role')).toHaveText('Can review');
    await page.getByTestId('share-done').click();
    await acceptInvitation(reader.request, proj.id);

    const rp = await reader.newPage();
    await choseSource(rp);
    await rp.goto(`/p/${proj.id}`);
    await expect(rp.getByTestId('view-only-note')).toContainText('You can review this project: comment on it and suggest changes. Select words in the text or in the PDF, then choose Comment. To edit the text, ask Olive Owner for edit access.');
    await expect(rp.locator('.cm-content')).toContainText('READER-TEXT');
    await expect(rp.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await rp.locator('.cm-content').click();
    await rp.keyboard.type('TYPED-BY-READER');
    await expect(rp.locator('.cm-content')).not.toContainText('TYPED-BY-READER');
    await expect(rp.getByTestId('project-name')).not.toHaveAttribute('contenteditable', 'true');
    await expect(rp.getByTestId('agent-revert')).toHaveCount(0);
    // she comments like anyone else
    const line = await rp.locator('.cm-line').first().boundingBox();
    await rp.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
    await rp.getByTestId('add-comment').click();
    await rp.getByTestId('comment-body').fill('A READER NOTE');
    await rp.getByTestId('comment-submit').click();
    await expect(rp.getByTestId('review-panel')).toContainText('A READER NOTE');
    // her socket is read-only, so the server tells the others: the owner sees it live
    await page.getByTestId('tab-review').click();
    await expect(page.getByTestId('review-panel')).toContainText('A READER NOTE', { timeout: 15_000 });
    // and the server holds the line on its own
    expect((await reader.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'x.tex', content: 'x' } })).status()).toBe(403);

    // Can edit, from the owner's list of people
    await page.getByTestId('share-project').click();
    const row = page.locator(`[data-testid="person-row"][data-to="${rEmail}"]`);
    await expect(row.getByTestId('person-role')).toHaveText('Can review');
    await roleMenu(page, row, 'person-role', 'role-edit');
    await expect(page.locator('.toast', { hasText: 'Rhea Reader can edit now' })).toBeVisible();
    await expect(row.getByTestId('person-role')).toHaveText('Can edit');
    await page.getByTestId('share-done').click();

    // her open editor follows without a reload
    await expect(rp.getByTestId('view-only-note')).toHaveCount(0, { timeout: 15_000 });
    await rp.locator('.cm-content').click();
    await rp.keyboard.press('End');
    await rp.keyboard.type(' NOW-EDITING');
    await expect(page.locator('.cm-content')).toContainText('NOW-EDITING', { timeout: 15_000 });
    await owner.close();
    await reader.close();
  });

  test("a viewer's agent reads through the Agent API and is refused every write", async ({ browser, baseURL }) => {
    const headers = { 'x-forwarded-for': '203.0.113.83' };
    const owner = await browser.newContext({ extraHTTPHeaders: headers });
    await owner.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Ori Owner' } });
    const proj = await (await owner.request.post('/api/projects', { data: { name: 'Agent Reads Only' } })).json();
    await owner.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'AGENT-READABLE\n' } });
    const viewer = await browser.newContext({ extraHTTPHeaders: headers });
    const vEmail = uniq();
    await viewer.request.post('/api/auth/register', { data: { email: vEmail, password: 'password123', name: 'Val Viewer' } });
    await confirmEmail(viewer.request, vEmail);
    expect((await owner.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: vEmail, role: 'view' } })).ok()).toBeTruthy();
    await acceptInvitation(viewer.request, proj.id);
    const minted = await (await viewer.request.post('/api/tokens', { data: { name: 'Viewer agent' } })).json();

    const client = new Client({ name: 'aldine-e2e-viewer', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), { requestInit: { headers: { authorization: `Bearer ${minted.token}`, ...headers } } }));
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = await client.callTool({ name, arguments: args });
      const text = (res.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
      return { isError: res.isError === true, text, body: res.isError ? null : JSON.parse(text) };
    };
    try {
      const listed = (await call('list_projects', {})).body.find((p: { id: string }) => p.id === proj.id);
      expect(listed.canEdit).toBe(false);
      expect((await call('read_file', { project: proj.id, path: 'main.tex' })).body.content).toBe('AGENT-READABLE\n');
      const write = await call('write_file', { project: proj.id, path: 'main.tex', content: 'overwritten\n' });
      expect(write.isError).toBeTruthy();
      expect(write.text).toMatch(/can view this project, not change it/);
      expect((await owner.request.get(`/api/projects/${proj.id}/file?path=main.tex`)).ok()).toBeTruthy();
      expect(await (await owner.request.get(`/api/projects/${proj.id}/file?path=main.tex`)).text()).toBe('AGENT-READABLE\n');
    } finally {
      await client.close().catch(() => {});
      await owner.close();
      await viewer.close();
    }
  });
});

test.describe('Claude review for people who join', () => {
  test("a co-author's first open puts none of Claude's earlier work to them", async ({ browser, baseURL }) => {
    const headers = { 'x-forwarded-for': '203.0.113.84' };
    const owner = await browser.newContext({ extraHTTPHeaders: headers });
    await owner.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Pia PI' } });
    const proj = await (await owner.request.post('/api/projects', { data: { name: 'Months Of Claude' } })).json();
    await owner.request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'main.tex', content: 'Opening line.\n' } });
    const minted = await (await owner.request.post('/api/tokens', { data: { name: 'PI agent' } })).json();
    const client = new Client({ name: 'aldine-e2e-pi', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), { requestInit: { headers: { authorization: `Bearer ${minted.token}`, ...headers } } }));
    try {
      const res = await client.callTool({ name: 'edit_file', arguments: { project: proj.id, path: 'main.tex', edits: [{ quote: 'Opening line.', replacement: 'Opening line, as Claude wrote it.' }] } });
      expect(res.isError).toBeFalsy();
    } finally {
      await client.close().catch(() => {});
    }
    const url = `/api/projects/${proj.id}/agent-activity?branch=main`;
    expect((await (await owner.request.get(url)).json()).commitCount).toBeGreaterThan(0);

    const coauthor = await browser.newContext({ extraHTTPHeaders: headers });
    const cEmail = uniq();
    await coauthor.request.post('/api/auth/register', { data: { email: cEmail, password: 'password123', name: 'Cal Coauthor' } });
    await confirmEmail(coauthor.request, cEmail);
    await owner.request.post(`/api/projects/${proj.id}/invitations`, { data: { to: cEmail } });
    await acceptInvitation(coauthor.request, proj.id);
    const cp = await coauthor.newPage();
    await cp.goto(`/p/${proj.id}`);
    await expect(cp.locator('.cm-content')).toContainText('as Claude wrote it');
    await expect.poll(async () => (await (await coauthor.request.get(url)).json()).commitCount).toBe(0);
    await expect(cp.getByTestId('agent-away-review')).toHaveCount(0);
    await owner.close();
    await coauthor.close();
  });
});

test.describe('share dialog', () => {
  test('what you change in the dialog stays when its first answers arrive late', async ({ browser }) => {
    const owner = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.85' } });
    const page = await owner.newPage();
    await register(page, uniq(), 'password123', 'Sam Slow');
    const proj = await (await page.request.post('/api/projects', { data: { name: 'Slow Answers' } })).json();
    await page.goto(`/p/${proj.id}`);
    await expect(page.locator('.cm-content')).toBeVisible();

    // The dialog's two reads are answered as of the moment it opened, but late.
    const late = (ms: number) => async (route: import('@playwright/test').Route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      await new Promise((r) => setTimeout(r, ms));
      await route.fulfill({ response: res });
    };
    await page.route(`**/api/projects/${proj.id}`, late(3000));
    await page.route(`**/api/projects/${proj.id}/invitations`, late(6000));
    await page.getByTestId('share-project').click();
    await page.getByTestId('share-link-create').click();
    await expect(page.getByTestId('share-link-row')).toHaveCount(1);
    await page.waitForTimeout(3500);
    await expect(page.getByTestId('share-link-row'), 'the old, empty list of links did not come back').toHaveCount(1);

    const invitee = uniq();
    await page.getByTestId('share-emails').fill(invitee);
    await page.getByTestId('share-invite').click();
    const row = page.locator(`[data-testid="invite-row"][data-to="${invitee}"]`);
    await expect(row).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(row, 'the old, empty list did not replace it').toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect((await (await page.request.get(`/api/projects/${proj.id}`)).json()).share.mode, 'the save kept the link').toBe('link');
    await owner.close();
  });
});
