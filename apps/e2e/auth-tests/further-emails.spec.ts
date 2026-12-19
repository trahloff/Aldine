import { test, expect } from '../fixtures';

/**
 * Further email addresses (#456): a person adds a second address in Account
 * settings, confirms it with the link sent to it (ALDINE_TEST_HOOKS hands the
 * link over), and from then on a project shared with that address is
 * theirs, and the address signs in with their password.
 */
const uniq = (tag: string) => `${tag}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

async function ownBrowser(browser: import('@playwright/test').Browser) {
  // its own client address keeps it off the sign-in limit the suite shares
  const addr = `198.18.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`;
  return (await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': addr } })).newPage();
}
async function confirmationToken(page: import('@playwright/test').Page, email: string) {
  const r = await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`);
  expect(r.ok()).toBeTruthy();
  return new URL((await r.json()).link, 'http://x').searchParams.get('confirm_email')!;
}
async function signUp(page: import('@playwright/test').Page, email: string, name: string) {
  expect((await page.request.post('/api/auth/register', { data: { email, password: 'password123', name } })).ok()).toBeTruthy();
  expect((await page.request.post('/api/auth/confirm-email', { data: { token: await confirmationToken(page, email) } })).ok()).toBeTruthy();
}

test('add an address, confirm it, see what is shared with it and sign in with it', async ({ browser }) => {
  const owner = await ownBrowser(browser);
  const ownerEmail = uniq('owner');
  await signUp(owner, ownerEmail, 'Olive Owner');
  const page = await ownBrowser(browser);
  const email = uniq('primary');
  const work = uniq('work');
  await signUp(page, email, 'Petra Person');

  // ---- add the address in Account settings ----
  await page.goto('/');
  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  const group = settings.getByTestId('account-emails');
  await expect(group.getByTestId('account-email-address')).toHaveText([email]);
  await group.getByTestId('account-email-add').click();
  await group.getByTestId('account-email-new').fill(work.toUpperCase());
  await group.getByTestId('account-email-add-submit').click();
  await expect(page.locator('.toast', { hasText: `ask its administrator for the link that confirms ${work}` })).toBeVisible();
  const row = group.getByTestId(`account-email-${work.replace(/[^a-z0-9]+/gi, '-')}`);
  await expect(row).toContainText('Waiting for confirmation');
  await expect(row.getByTestId('account-email-resend')).toBeVisible();
  await expect(row.getByTestId('account-email-make-primary')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // ---- shared with the address: nothing reaches the account until it is confirmed ----
  const proj = await (await owner.request.post('/api/projects', { data: { name: 'Second Address Paper' } })).json();
  expect((await owner.request.post(`/api/projects/${proj.id}/share`, { data: { mode: 'private', collaborators: [work] } })).ok()).toBeTruthy();
  const invite = (await (await owner.request.get(`/api/projects/${proj.id}/invitations`)).json()).find((i: { to: string }) => i.to === work);
  expect(invite).toBeTruthy();
  expect(await (await page.request.get('/api/invitations')).json()).toEqual([]);
  expect((await page.request.get(`/api/projects/${proj.id}`)).status()).toBe(403);

  // ---- the link confirms it ----
  await page.goto(`/?confirm_email=${encodeURIComponent(await confirmationToken(page, work))}`);
  await expect(page.getByTestId('email-confirm-notice')).toContainText(`${work} is confirmed`);
  await expect(page).not.toHaveURL(/confirm_email/);

  // ---- the invitation to it is the account's ----
  await page.goto(`/invite/${invite.id}`);
  await page.getByTestId('invite-accept').click();
  // accepting opens the project
  await expect(page).toHaveURL(new RegExp(`/p/${proj.id}`));
  await expect(page.getByTestId('editor-shell')).toBeVisible();
  await page.goto('/');
  await expect(page.getByTestId('project-grid')).toContainText('Second Address Paper', { timeout: 15_000 });

  // ---- Account settings shows it confirmed ----
  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  await expect(row).toContainText('Confirmed');
  await expect(row.getByTestId('account-email-make-primary')).toBeVisible();
  await page.keyboard.press('Escape');

  // ---- and it signs in ----
  await page.getByTestId('account-menu').click();
  await page.getByTestId('logout').click();
  await page.getByTestId('auth-email').fill(work);
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('project-grid')).toContainText('Second Address Paper', { timeout: 15_000 });
  expect((await (await page.request.get('/api/auth/me')).json()).user.email).toBe(email);
});
