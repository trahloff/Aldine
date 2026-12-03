import { test, expect } from '../fixtures';

/**
 * Account settings has a fixed header with a close button. The close is
 * always there, even while a new token is shown (Escape and a click outside
 * are what that guards). On a phone the sheet keeps its Update password row
 * at the bottom edge, so toasts move to the top, clear of it.
 */
const uniq = () => `u${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

test('Account settings on a phone: toasts stay off the password row, and the close works with a token on show', async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
    extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.126' },
  });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByTestId('auth-switch').click();
  await page.getByTestId('auth-name').fill('Ola Overlay');
  await page.getByTestId('auth-email').fill(uniq());
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('account-menu')).toBeVisible({ timeout: 15_000 });

  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  await expect(settings).toBeVisible();
  // the visible title is "Account"; the dialog keeps its fuller name
  await expect(settings).toHaveAccessibleName('Account settings');
  await expect(settings.locator('.modal__row')).toHaveCount(1);

  await page.getByTestId('agent-token-create').click();
  await page.getByTestId('agent-token-name').fill('Phone token');
  await page.getByTestId('agent-token-submit').click();
  await expect(page.getByTestId('agent-token-value')).toBeVisible();

  // a toast while the sheet is open shows at the top edge, not over Update password
  await page.getByTestId('agent-token-copy').click();
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  await expect.poll(async () => (await toast.boundingBox())!.y).toBeLessThan(844 / 3);

  // Escape leaves a token on show up; the header close is there and closes it
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('agent-token-value')).toBeVisible();
  const close = page.getByTestId('account-close');
  await expect(close).toBeVisible();
  const c = (await close.boundingBox())!;
  const head = (await settings.locator('.modal__head').boundingBox())!;
  // a 44px target, inside the 52px header
  expect(c.height).toBeGreaterThanOrEqual(44);
  expect(c.y).toBeGreaterThanOrEqual(head.y);
  expect(c.y + c.height).toBeLessThanOrEqual(head.y + head.height);
  await close.tap();
  await expect(settings).toHaveCount(0);
  await ctx.close();
});
