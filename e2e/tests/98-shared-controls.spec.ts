import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/** The shared controls: one Switch, one Tooltip, menu hints that are not items. */
test.describe('shared controls', () => {
  test('on/off settings are switches, and a label click toggles one', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Switch');
    try {
      await openProject(page, id);
      await expect(page.getByTestId('auto-toggle')).toHaveAttribute('role', 'switch');
      await page.getByTestId('project-settings-open').click();
      const vim = page.getByTestId('settings-vim');
      await expect(vim).toHaveAttribute('role', 'switch');
      await expect(vim).toHaveAttribute('aria-checked', 'false');
      await expect(page.getByRole('switch', { name: 'Vim keybindings' })).toBeVisible();
      await page.locator('label[for="settings-vim"]').click();
      await expect(vim).toHaveAttribute('aria-checked', 'true');
      await vim.click();
      await expect(vim).not.toBeChecked();
      // the switch ends on the same edge as the selects above it
      const sw = (await vim.boundingBox())!;
      const sel = (await page.getByTestId('settings-engine').boundingBox())!;
      expect(Math.abs(sw.x + sw.width - (sel.x + sel.width))).toBeLessThanOrEqual(1);
    } finally {
      await cleanup(request, id);
    }
  });

  test('icon buttons show a tooltip on hover and on keyboard focus; Escape closes it', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Tooltip');
    try {
      await openProject(page, id);
      const tip = page.getByTestId('tooltip');
      const files = page.getByTestId('tab-files');
      await expect(files).not.toHaveAttribute('title', /.*/);

      await files.hover();
      await expect(tip).toBeVisible();
      await expect(tip).toHaveText('Files');
      await expect(tip).toHaveAttribute('role', 'tooltip');
      await page.keyboard.press('Escape');
      await expect(tip).toBeHidden();

      // moving on to a neighbour while it is warm shows the next one at once
      await page.mouse.move(700, 600);
      await files.hover();
      await expect(tip).toBeVisible();
      await expect(tip).toHaveText('Files');
      await page.getByTestId('tab-history').hover();
      await expect(tip).toHaveText('History: every change, and the way back', { timeout: 250 });
      await page.mouse.move(700, 600);
      await expect(tip).toBeHidden();

      // the keyboard: the shortcut is a trailing key cap, and the tip describes the tab
      await files.focus();
      await page.keyboard.press('Tab');
      const search = page.getByTestId('tab-search');
      await expect(search).toBeFocused();
      await expect(tip).toBeVisible();
      await expect(tip).toContainText('Search the project');
      await expect(tip.locator('kbd')).toBeVisible();
      await expect(tip.locator('kbd')).toHaveAttribute('aria-hidden', 'true');
      await expect(search).toHaveAttribute('aria-keyshortcuts', /^(Meta|Control)\+Shift\+F$/);
      await expect(search).toHaveAttribute('aria-describedby', 'aldine-tooltip');
      await expect(search).toHaveAccessibleName('Search');
      await expect(search).toHaveAccessibleDescription('Search the project');
      await page.keyboard.press('Escape');
      await expect(tip).toBeHidden();
      // focus elsewhere takes the description along
      await page.keyboard.press('Tab');
      await expect(search).not.toHaveAttribute('aria-describedby', /.+/);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a menu hint is not an item; it describes the item above it', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Hint');
    try {
      await openProject(page, id);
      await page.getByTestId('typeset-options').click();
      const menu = page.getByTestId('typeset-options-menu');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem')).toHaveCount(2);
      await expect(menu.getByRole('menuitem', { name: 'Typeset from scratch' })).toHaveAccessibleDescription(/Deletes the generated build files/);
      await page.keyboard.press('Escape');
    } finally {
      await cleanup(request, id);
    }
  });

  test('a tooltip goes with its control, and a disabled control says why where the keyboard reaches it', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Tip Unmount');
    try {
      await page.addInitScript(() => { try { localStorage.setItem('aldine.autoTypeset', '0'); } catch { /* none */ } });
      await openProject(page, id);
      const tip = page.getByTestId('tooltip');
      // the last control in the row: nothing slides in under the pointer
      const collapse = page.getByTestId('sidebar-collapse');
      await collapse.hover();
      await expect(tip).toHaveText('Hide the sidebar');
      await expect(tip).toHaveAttribute('data-state', 'open');
      await collapse.evaluate((el) => el.remove());
      await expect(tip).toBeHidden();

      // never typeset: Download stays focusable, and its reason shows on focus and on a click
      const download = page.getByTestId('pdf-download');
      await expect(download).toHaveAttribute('aria-disabled', 'true');
      await download.focus();
      await expect(download).toBeFocused();
      await expect(download).toHaveAccessibleDescription('Typeset the document first to download its PDF');
      // aria-disabled: Playwright waits on it like a disabled button, a person can still press it
      await page.keyboard.press('Enter');
      await expect(page.locator('.toast').filter({ hasText: 'Typeset the document first' })).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('Escape over a tooltip in a dialog closes the tooltip, not the dialog', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Tip Dialog');
    try {
      await page.addInitScript(() => {
        try { localStorage.setItem('aldine.shortcuts', JSON.stringify({ comment: { mod: true, shift: true, alt: false, key: 'y' } })); } catch { /* none */ }
      });
      await openProject(page, id);
      await page.getByTestId('project-settings-open').click();
      const reset = page.getByTestId('shortcut-reset-comment');
      await page.getByTestId('shortcut-comment').focus();
      await page.keyboard.press('Tab');
      await expect(reset).toBeFocused();
      const tip = page.getByTestId('tooltip');
      await expect(tip).toHaveText('Use the default keys');
      await expect(tip).toHaveAttribute('data-state', 'open');
      await page.keyboard.press('Escape');
      await expect(tip).toBeHidden();
      await expect(page.getByTestId('project-settings')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('project-settings')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('shared controls on a touch screen', () => {
  test.use({ hasTouch: true });
  test('a tap shows no tooltip', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Tip Touch');
    try {
      await openProject(page, id);
      await page.getByTestId('tab-history').tap();
      await page.waitForTimeout(800);
      await expect(page.getByTestId('tooltip')).toBeHidden();
    } finally {
      await cleanup(request, id);
    }
  });
});
