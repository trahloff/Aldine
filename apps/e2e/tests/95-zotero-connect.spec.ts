import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, openPluginTab } from './helpers';

/**
 * Connect to Zotero: the panel's button runs Zotero's OAuth key exchange
 * against tests/mock-zotero-oauth.mjs (served by mock-zotero.mjs), comes back
 * to the project on the library picker, and Disconnect revokes the key at
 * Zotero. Without the OAuth client the panel offers a prefilled key link and
 * the paste field.
 */
const MOCK = `http://localhost:${process.env.E2E_MOCK_PORT || 4919}`;

test.describe('Connect to Zotero', () => {
  test.beforeEach(async ({ request }) => {
    expect((await request.delete('/api/zotero/key')).ok()).toBeTruthy();
  });

  test('one button connects, imports and disconnects', async ({ page, request }) => {
    const id = await createProject(request, 'Zotero connect');
    try {
      await openProject(page, id);
      await openPluginTab(page, 'zotero');
      await expect(page.getByTestId('zotero-oauth-connect')).toHaveText('Connect to Zotero');
      await expect(page.getByTestId('zotero-key')).toHaveCount(0);

      await page.getByTestId('zotero-oauth-connect').click();
      await page.waitForURL(`${MOCK}/oauth/authorize?**`);
      await expect(page.locator('h1')).toContainText('Allow Aldine (localhost:');
      const asked = await (await request.get(`${MOCK}/__zotero-oauth`)).json();
      expect(asked.authorize).toMatchObject({ library_access: '1', notes_access: '0', write_access: '0', all_groups: 'read' });

      await page.getByTestId('mock-zotero-approve').click();
      await page.waitForURL(new RegExp(`/p/${id}`));
      await expect(page.getByTestId('zotero-library')).toBeVisible({ timeout: 15_000 });
      await expect(page).not.toHaveURL(/zotero=connected/);
      await expect(page.getByText('Zotero is connected. Pick a library to import.')).toBeVisible();
      await expect(page.getByTestId('zotero-no-groups')).toHaveCount(0);
      const key = await (await request.get('/api/zotero/key')).json();
      expect(key).toMatchObject({ saved: true, viaOAuth: true, username: 'testuser' });
      expect(JSON.stringify(key)).not.toContain('oauth-key-456');

      await page.getByTestId('zotero-import').click();
      await expect(page.getByTestId('zotero-sync')).toBeVisible({ timeout: 15_000 });

      // unlinked, the panel is back on the picker of the saved key, with Disconnect
      await page.getByTestId('zotero-unlink').click();
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId('zotero-library')).toBeVisible({ timeout: 15_000 });
      await page.getByTestId('zotero-disconnect').click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Disconnect Zotero?');
      await expect(page.getByTestId('dialog-message')).toContainText('Aldine deletes the key it made at Zotero');
      await expect(page.getByTestId('dialog-confirm')).toHaveText('Disconnect and revoke');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByText('Zotero is disconnected and the key is deleted at Zotero.')).toBeVisible();
      await expect(page.getByTestId('zotero-oauth-connect')).toBeVisible();
      const after = await (await request.get(`${MOCK}/__zotero-oauth`)).json();
      expect(after.activeKeys).not.toContain(after.lastKey);
      expect((await (await request.get('/api/zotero/key')).json()).saved).toBe(false);
    } finally {
      await cleanup(request, id);
    }
  });

  test('cancelled at Zotero: nothing connected, a way back', async ({ page, request }) => {
    const id = await createProject(request, 'Zotero cancel');
    try {
      await openProject(page, id);
      await openPluginTab(page, 'zotero');
      await page.getByTestId('zotero-oauth-connect').click();
      await page.waitForURL(`${MOCK}/oauth/authorize?**`);
      await page.getByTestId('mock-zotero-cancel').click();
      await expect(page.getByTestId('sign-in-error')).toHaveText('Zotero did not approve the connection, so nothing was connected.');
      await page.getByTestId('sign-in-error-back').click();
      await page.waitForURL(new RegExp(`/p/${id}$`));
      await openPluginTab(page, 'zotero');
      await expect(page.getByTestId('zotero-oauth-connect')).toBeVisible();
      expect((await (await request.get('/api/zotero/key')).json()).saved).toBe(false);
    } finally {
      await cleanup(request, id);
    }
  });

  test('without the OAuth client: a prefilled key link and the paste field', async ({ page, request }) => {
    await page.route('**/api/zotero/key', async (route) => {
      if (route.request().method() !== 'GET') return route.continue();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), oauth: false } });
    });
    const id = await createProject(request, 'Zotero paste');
    try {
      await openProject(page, id);
      await openPluginTab(page, 'zotero');
      await expect(page.getByTestId('zotero-oauth-connect')).toHaveCount(0);
      const href = new URL(await page.getByTestId('zotero-create-key').getAttribute('href') as string);
      expect(`${href.origin}${href.pathname}`).toBe('https://www.zotero.org/settings/keys/new');
      expect(Object.fromEntries(href.searchParams)).toMatchObject({ library_access: '1', write_access: '0', all_groups: 'read' });
      await expect(page.getByTestId('zotero-panel')).toContainText('Default Group Permissions');

      await page.getByTestId('zotero-key').fill('test-key-123');
      await page.getByTestId('zotero-connect').click();
      await expect(page.getByTestId('zotero-library')).toBeVisible({ timeout: 10_000 });
      // the mock's pasted key reads no group: the panel says how to fix that
      await expect(page.getByTestId('zotero-no-groups')).toContainText('Read Only');
      await expect(page.getByTestId('zotero-disconnect')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('with the OAuth client, pasting a key stays possible', async ({ page, request }) => {
    const id = await createProject(request, 'Zotero paste instead');
    try {
      await openProject(page, id);
      await openPluginTab(page, 'zotero');
      await page.getByTestId('zotero-paste-instead').click();
      await page.getByTestId('zotero-key').fill('test-key-123');
      await page.getByTestId('zotero-connect').click();
      await expect(page.getByTestId('zotero-library')).toBeVisible({ timeout: 10_000 });
      expect((await (await request.get('/api/zotero/key')).json()).viaOAuth).toBe(false);
    } finally {
      await cleanup(request, id);
    }
  });
});
