import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';

/**
 * Sign-in with SAML 2.0 against Keycloak. The first server signs its
 * requests, gets encrypted assertions and signs out at the identity
 * provider; the second is set up with an address and a certificate alone and
 * takes the person's ID from an attribute.
 */
const SECOND = `http://localhost:${Number(process.env.E2E_SIGNON_SECOND_PORT || 3221)}`;
const KEYCLOAK = `http://127.0.0.1:${Number(process.env.E2E_SIGNON_SAML_PORT || 8180)}`;

async function atKeycloak(page: Page, name: string) {
  await expect(page).toHaveURL(new RegExp(`^${KEYCLOAK}/realms/aldine/`));
  await page.locator('#username').fill(name);
  await page.locator('#password').fill(`${name}-pass`);
  await page.locator('#kc-login').click();
}
const signedIn = (page: Page) => expect(page.getByTestId('new-project')).toBeVisible({ timeout: 15_000 });
const me = async (page: Page, origin = '') => (await page.request.get(`${origin}/api/auth/me`)).json();

test.describe('SAML sign-in', () => {
  test('signed requests, encrypted assertions, and sign-out at the identity provider', async ({ page }) => {
    let posted = '';
    page.on('request', (r) => { if (r.url().endsWith('/saml/callback')) posted = r.postData() ?? ''; });
    await page.goto('/');
    await expect(page.getByTestId('oauth-saml')).toHaveText('Continue with Example University');
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'grace');
    await signedIn(page);
    const xml = Buffer.from(new URLSearchParams(posted).get('SAMLResponse')!, 'base64').toString();
    expect(xml).toContain('EncryptedAssertion');
    expect(xml).not.toContain('grace@uni.example');
    const first = await me(page);
    expect([first.user.email, first.user.name, first.user.provider, first.admin]).toEqual(['grace@uni.example', 'Grace Hopper', 'saml', false]);

    // The answer the browser just posted is worth nothing a second time.
    const again = await page.request.post('/saml/callback', { form: Object.fromEntries(new URLSearchParams(posted)), maxRedirects: 0 });
    expect(again.status()).toBe(400);

    await page.getByTestId('account-menu').click();
    await page.getByTestId('logout').click();
    await expect(page.getByTestId('oauth-saml')).toBeVisible();
    // Signed out there too: the next sign-in asks for the password.
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'grace');
    await signedIn(page);
    expect((await me(page)).user.id).toBe(first.user.id);
  });

  test('a group makes an administrator', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'alan');
    await signedIn(page);
    expect((await me(page)).admin).toBe(true);
  });

  test('an answer for another service is refused, and the page does not say why', async ({ page, browser }) => {
    // Mallory signs in to the second service and sends its answer to the first.
    await page.route('**/saml/callback', (route) => route.abort());
    const stolen = page.waitForRequest((r) => r.url().endsWith('/saml/callback'));
    await page.goto(`${SECOND}/`);
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'grace');
    const form = Object.fromEntries(new URLSearchParams((await stolen).postData()!));
    const victim = await (await browser.newContext()).newPage();
    await victim.goto('/');
    const r = await victim.request.post('/saml/callback', { form, maxRedirects: 0, headers: { accept: 'text/html' } });
    expect(r.status()).toBe(400);
    const text = await r.text();
    expect(text).toContain('was not accepted');
    expect(text).not.toMatch(/audience|destination/i);
    // Nor does the right service let another browser in with it.
    const right = await victim.request.post(`${SECOND}/saml/callback`, { form, maxRedirects: 0 });
    expect(right.status()).toBe(303);
    await victim.goto(new URL(right.headers().location, SECOND).href);
    expect((await me(victim, SECOND)).user).toBeNull();
    await victim.context().close();
  });

  test('set up with an address and a certificate, for some groups', async ({ page }) => {
    await page.goto(`${SECOND}/`);
    await expect(page.getByTestId('oauth-saml')).toHaveText('Continue with Example ID');
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'mallory');
    await expect(page.locator('body')).toContainText('not in a group that may use this Aldine');
    await page.context().clearCookies();
    await page.goto(`${SECOND}/`);
    await page.getByTestId('oauth-saml').click();
    await atKeycloak(page, 'grace');
    await signedIn(page);
    expect((await me(page, SECOND)).user.name).toBe('Grace Hopper');
  });

  test('the metadata names this server, its keys and its addresses', async ({ request, baseURL }) => {
    const r = await request.get('/saml/meta');
    expect(r.headers()['content-type']).toContain('application/samlmetadata+xml');
    const xml = await r.text();
    for (const s of [`entityID="${baseURL}/saml/meta"`, `${baseURL}/saml/callback`, 'use="signing"', 'use="encryption"']) expect(xml).toContain(s);
  });
});
