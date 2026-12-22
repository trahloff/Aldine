import { test, expect } from '../fixtures';

/**
 * Account settings has a fixed header with a close button. The close is
 * always there, even while a new token is shown (Escape and a click outside
 * are what that guards). On a phone toasts go above the sheet, which leaves
 * them the room, so neither covers the other.
 */
const uniq = () => `u${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;

test('Account settings on a phone: a list of panes, toasts above the sheet, and the close works with a token on show', async ({ browser }) => {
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
  await expect(settings.locator('.modal__row')).toHaveCount(0);
  // the first screen lists the panes as rows a finger can hit
  const row = (await page.getByTestId('account-tab-agents').boundingBox())!;
  expect(row.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('account-tab-agents').tap();
  // the pushed pane starts at its way back, and the way back returns to its row
  const back = page.getByTestId('account-back');
  await expect(back).toBeFocused();
  await expect(back).toHaveAccessibleName('Back to Account');
  await back.tap();
  await expect(page.getByTestId('account-tab-agents')).toBeFocused();
  await page.getByTestId('account-tab-agents').tap();

  await page.getByTestId('agent-token-create').click();
  await page.getByTestId('agent-token-name').fill('Phone token');
  await page.getByTestId('agent-token-submit').click();
  await expect(page.getByTestId('agent-token-value')).toBeVisible();

  // the toast is above the sheet and covers none of it
  await page.getByTestId('agent-token-copy').click();
  const toast = page.locator('.toast').first();
  await expect(toast).toBeVisible();
  await expect(async () => {
    const t = (await toast.boundingBox())!;
    expect(t.y).toBeGreaterThanOrEqual(0);
    expect(t.y + t.height).toBeLessThanOrEqual((await settings.boundingBox())!.y);
  }).toPass({ timeout: 10_000 });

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

test('Account settings is a window: a sidebar of panes that the arrow keys move through, and confirmations in place', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.127' } });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByTestId('auth-switch').click();
  await page.getByTestId('auth-name').fill('Wim Window');
  await page.getByTestId('auth-email').fill(uniq());
  await page.getByTestId('auth-password').fill('password123');
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('account-menu')).toBeVisible({ timeout: 15_000 });
  await page.request.post('/api/tokens', { data: { name: 'Old script' } });

  await page.getByTestId('account-menu').click();
  await page.getByTestId('user-name').click();
  const settings = page.getByTestId('account-settings');
  await expect(settings).toBeFocused();
  await settings.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = (await settings.boundingBox())!;
  expect(box.width).toBe(760);
  const nav = settings.getByRole('tablist', { name: 'Account settings' });
  await expect(nav).toHaveAttribute('aria-orientation', 'vertical');
  await expect(nav.getByRole('tab')).toHaveText(['Profile', 'Sign-in and security', 'Connections', 'Assistants and tokens', 'Data']);
  await expect(settings.locator('.modal__head h2')).toHaveText('Profile');

  // the first Tab lands on the chosen pane; the arrow keys move through the panes
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('account-tab-profile')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('account-tab-security')).toBeFocused();
  await expect(page.getByTestId('account-tab-security')).toHaveAttribute('aria-selected', 'true');
  await expect(settings.locator('.modal__head h2')).toHaveText('Sign-in and security');
  await expect(settings.getByRole('tabpanel')).toHaveAccessibleName('Sign-in and security');
  await page.keyboard.press('End');
  await expect(page.getByTestId('account-tab-data')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('account-tab-profile')).toHaveAttribute('aria-selected', 'true');

  // a revoke asks in place of the pane, inside the one dialog, with a way back
  await page.getByTestId('account-tab-agents').click();
  await page.getByTestId('agent-token-revoke').click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(settings.locator('.modal__head h2')).toHaveText('Revoke “Old script”?');
  // the question starts at its way back
  await expect(page.getByTestId('account-confirm-back')).toBeFocused();
  await page.getByTestId('account-confirm-back').click();
  await expect(settings.locator('.modal__head h2')).toHaveText('Assistants and tokens');
  await expect(page.getByTestId('agent-token-revoke')).toBeFocused();
  // an inline form's Cancel hands focus back to what opened it
  await page.getByTestId('agent-token-create').click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('agent-token-create')).toBeFocused();
  await page.getByTestId('account-tab-security').click();
  await page.getByTestId('account-password-change').click();
  await expect(page.getByTestId('current-password')).toBeFocused();
  await page.getByTestId('change-password-cancel').click();
  await expect(page.getByTestId('account-password-change')).toBeFocused();

  // Tab never leaves the dialog for a pane visited before and hidden now
  await page.getByTestId('account-tab-data').click();
  await page.getByTestId('account-tab-profile').click();
  await page.getByTestId('account-name-edit').focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="account-settings"]'))).toBe(true);
  }
  await page.getByTestId('account-tab-profile').focus();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="account-settings"]'))).toBe(true);
  }

  // Delete account is quiet until its confirmation
  await page.getByTestId('account-tab-data').click();
  const del = page.getByTestId('account-delete');
  await expect(del).toHaveClass(/btn--danger-quiet/);
  await ctx.close();
});
