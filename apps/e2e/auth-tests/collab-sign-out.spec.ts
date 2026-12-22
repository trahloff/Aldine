import { test, expect } from '../fixtures';

/**
 * Signing out ends the session's collab sockets too, not only its REST
 * requests: a browser that holds the same session cookie (a copied cookie, a
 * shared computer) loses its open editor socket at once, and what it types
 * afterwards never reaches the project.
 */
test('signing out closes the collab socket of that session', async ({ page, request, baseURL }) => {
  const email = `signout${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await request.post('/api/auth/register', { data: { email, password: 'password123', name: 'Signout' } })).ok()).toBeTruthy();
  const { id } = await (await request.post('/api/projects', { data: { name: 'Sign-out socket' } })).json();
  const session = (await request.storageState()).cookies.find((c) => c.name === 'aldine_session');
  expect(session).toBeTruthy();

  // A second browser with the same session cookie, editor open.
  await page.context().addCookies([{ ...session!, sameSite: 'Lax' }]);
  const sockets: import('@playwright/test').WebSocket[] = [];
  page.on('websocket', (ws) => { if (ws.url().includes('/collab')) sockets.push(ws); });
  await page.goto(`${baseURL}/p/${id}`);
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' BEFORE-SIGN-OUT');
  await expect.poll(async () => (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text(), { timeout: 15_000 }).toContain('BEFORE-SIGN-OUT');
  const first = sockets[0];
  expect(first.isClosed()).toBe(false);

  // Signed out elsewhere: the socket closes now, not when it next drops.
  const closed = first.waitForEvent('close', { timeout: 10_000 });
  expect((await request.post('/api/auth/logout')).ok()).toBeTruthy();
  await closed;

  await page.keyboard.type(' AFTER-SIGN-OUT');
  // Read it as the owner, signed in again.
  expect((await request.post('/api/auth/login', { data: { email, password: 'password123' } })).ok()).toBeTruthy();
  await page.waitForTimeout(3000);
  const text = await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
  expect(text).toContain('BEFORE-SIGN-OUT');
  expect(text).not.toContain('AFTER-SIGN-OUT');
});
