import crypto from 'node:crypto';
import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';

/** The onboarding tour (tests/104-onboarding-tour.spec.ts) where it needs accounts: a session that ends, and guests. */

const uniq = () => `tour-${crypto.randomBytes(5).toString('hex')}@test.com`;

async function projectOf(page: Page, name: string): Promise<string> {
  expect((await page.request.post('/api/auth/register', { data: { email: uniq(), password: 'password123', name: 'Tess Owner' } })).ok()).toBeTruthy();
  const { id } = await (await page.request.post('/api/projects', { data: { name } })).json();
  return id;
}

async function startFromMenu(page: Page) {
  await page.getByTestId('toolbar-more').click();
  await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
}

test('a session that ends pauses the tour, also when the window is resized meanwhile', async ({ page, context }) => {
  await context.setExtraHTTPHeaders({ 'x-forwarded-for': '203.0.113.171' });
  await page.setViewportSize({ width: 820, height: 1180 });
  await page.goto(`/p/${await projectOf(page, 'Tour Session')}`);
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await startFromMenu(page);
  const card = page.getByTestId('tour-card');
  await page.getByTestId('tour-next').click();
  await expect(card).toHaveAttribute('data-stop', 'mode');

  expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy();
  await expect(page.getByTestId('session-ended')).toBeVisible({ timeout: 20_000 });
  await expect(card).toBeHidden();
  await page.setViewportSize({ width: 900, height: 1000 });
  // longer than a missing target is waited for
  await page.waitForTimeout(1500);
  await page.getByTestId('project-signin').click();
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('session-ended')).toHaveCount(0);
  // signing in puts the caret back in the text, which the card keeps clear of until focus leaves it
  await expect(page.locator('.cm-content')).toBeFocused();
  await page.getByTestId('toolbar-more').focus();
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute('data-stop', 'mode');
});

test('a guest at 820 is told how to leave and where the tour is', async ({ page, context, browser }) => {
  const headers = { 'x-forwarded-for': '203.0.113.172' };
  await context.setExtraHTTPHeaders(headers);
  const id = await projectOf(page, 'Tour Guest');
  const made = await page.request.post(`/api/projects/${id}/links`, { data: { role: 'view', guests: true } });
  expect(made.ok(), await made.text()).toBeTruthy();
  const link = (await (await page.request.get(`/api/projects/${id}`)).json()).share.links[0];

  const guestCtx = await browser.newContext({ extraHTTPHeaders: headers, viewport: { width: 820, height: 1180 } });
  const guest = await guestCtx.newPage();
  await guest.goto(`/p/${id}#link=${link.token}`);
  await guest.getByTestId('guest-name').fill('Gus');
  await guest.getByTestId('guest-join-submit').click();
  await expect(guest.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await startFromMenu(guest);
  const card = guest.getByTestId('tour-card');
  for (const stop of ['files', 'pdf']) {
    await expect(card).toHaveAttribute('data-stop', stop);
    await guest.getByTestId('tour-next').click();
  }
  await expect(card).toHaveAttribute('data-stop', 'leave');
  await expect(guest.getByTestId('tour-text')).toContainText('Show the tour again from here');
  await guestCtx.close();
});
