import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';

/**
 * Sign-in with the name and password of a directory, against OpenLDAP. The
 * directory's own people sign in with their login name as password. The first
 * server searches with a service account over StartTLS, the second binds as
 * the person over LDAPS and has no other passwords.
 */
const SECOND = `http://localhost:${Number(process.env.E2E_SIGNON_SECOND_PORT || 3221)}`;

/** The container answers its port before the directory is loaded. */
const ready = async (request: APIRequestContext, origin: string, username: string) => {
  await expect.poll(async () => (await request.post(`${origin}/api/auth/ldap`, { data: { username, password: 'not-it' } })).status(), { timeout: 90_000, intervals: [1000] }).toBe(401);
};
test.beforeAll(async ({ request, baseURL }) => {
  await ready(request, baseURL!, 'nobody');
  await ready(request, SECOND, 'Nobody');
});

async function signIn(page: Page, username: string, password: string) {
  await page.getByTestId('directory-username').fill(username);
  await page.getByTestId('directory-password').fill(password);
  await page.getByTestId('directory-submit').click();
}
const signedIn = (page: Page) => expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
const me = async (page: Page, origin = '') => (await page.request.get(`${origin}/api/auth/me`)).json();
async function signOut(page: Page) {
  await page.getByTestId('account-menu').click();
  await page.getByTestId('logout').click();
}

test.describe('LDAP sign-in', () => {
  test('a wrong password is refused, the right one makes the account, the next sign-in finds it', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('directory-form')).toContainText('your Planet Express account');
    await expect(page.getByLabel('Crew name')).toBeFocused();
    await expect(page.getByTestId('auth-password')).toHaveCount(0);
    await signIn(page, 'fry', 'wrong');
    await expect(page.getByTestId('directory-error')).toHaveText('Incorrect username or password');
    await expect(page.getByTestId('directory-password')).toBeFocused();
    await signIn(page, 'fry', 'fry');
    await signedIn(page);
    const first = await me(page);
    expect([first.user.email, first.user.name, first.user.provider, first.admin]).toEqual(['fry@planetexpress.com', 'Fry', 'ldap', false]);

    await page.getByTestId('account-menu').click();
    await page.getByTestId('user-name').click();
    const settings = page.getByTestId('account-settings');
    await settings.getByTestId('account-tab-security').click();
    await expect(settings.getByTestId('account-sign-in')).toHaveText('Planet Express');
    await expect(settings).toContainText('Your password is managed by Planet Express');
    await page.keyboard.press('Escape');

    await signOut(page);
    await expect(page.getByTestId('directory-form')).toBeVisible();
    await signIn(page, 'FRY', 'fry');
    await signedIn(page);
    expect((await me(page)).user.id).toBe(first.user.id);
  });

  test('a member of the administrators\' group reaches the admin page', async ({ page }) => {
    await page.goto('/');
    await signIn(page, 'hermes', 'hermes');
    await signedIn(page);
    expect((await me(page)).admin).toBe(true);
    await page.goto('/admin');
    await expect(page.getByText('hermes@planetexpress.com').first()).toBeVisible();
  });

  test('names that mean something in a filter or a DN are only names', async ({ page }) => {
    await page.goto('/');
    for (const name of ['*', 'fr*', 'fry)(uid=*', '*)(|(uid=*', 'zoe\\28o\\29\\2a']) {
      const r = await page.request.post('/api/auth/ldap', { data: { username: name, password: 'fry' } });
      expect(r.status(), name).toBe(401);
    }
    expect((await page.request.post('/api/auth/ldap', { data: { username: 'fry', password: '' } })).status(), 'an empty password').toBe(401);
    await signIn(page, 'zoe(o)*', 'zoe');
    await signedIn(page);
    expect((await me(page)).user.name).toBe('Zoë O’Neil'.replace('’', '\''));
  });

  test('someone with an Aldine password connects the directory account, and both sign in', async ({ page }) => {
    const email = `amy${Date.now()}@example.org`;
    await page.goto('/');
    await page.getByTestId('auth-own-password').click();
    await page.getByTestId('auth-switch').click();
    await page.getByTestId('auth-email').fill(email);
    await page.getByTestId('auth-password').fill('password-123');
    await page.getByTestId('auth-submit').click();
    await signedIn(page);
    await page.goto('/?account=sign-in');
    const settings = page.getByTestId('account-settings');
    await settings.getByTestId('sign-in-method-ldap-connect').click();
    await settings.getByTestId('connect-directory-username').fill('amy');
    await settings.getByTestId('connect-directory-password').fill('wrong');
    await settings.getByTestId('connect-directory-submit').click();
    await expect(settings.getByTestId('connect-directory-error')).toHaveText('Incorrect username or password');
    await settings.getByTestId('connect-directory-password').fill('amy');
    await settings.getByTestId('connect-directory-submit').click();
    await expect(settings.getByTestId('sign-in-method-ldap-disconnect')).toBeVisible();
    await page.keyboard.press('Escape');
    await signOut(page);
    await signIn(page, 'amy', 'amy');
    await signedIn(page);
    expect((await me(page)).user.email).toBe(email);
    // A re-run starts from the same directory: the connection must not outlive the test.
    expect((await page.request.delete('/api/auth/sign-in-methods/ldap')).ok()).toBeTruthy();
  });

  test('binding as the person over LDAPS, for one group, without Aldine passwords', async ({ page }) => {
    await page.goto(`${SECOND}/`);
    await expect(page.getByTestId('directory-form')).toBeVisible();
    await expect(page.getByTestId('auth-own-password')).toHaveCount(0);
    await signIn(page, 'Hermes Conrad', 'hermes');
    await expect(page.getByTestId('directory-error')).toContainText('not in a group that may use this Aldine');
    await signIn(page, 'Turanga Leela,ou=people', 'leela');
    await expect(page.getByTestId('directory-error')).toHaveText('Incorrect username or password');
    await signIn(page, 'Turanga Leela', 'leela');
    await signedIn(page);
    expect((await me(page, SECOND)).user.email).toBe('leela@planetexpress.com');
    await signOut(page);
    // The DN needs every escape there is, and so does the group's.
    await signIn(page, 'Zoë (O\'Neil), Dr.+*', 'zoe');
    await signedIn(page);
    expect((await me(page, SECOND)).user.email).toBe('zoe@planetexpress.com');
  });
});
