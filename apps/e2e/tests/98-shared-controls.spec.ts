import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, autoTypesetItem } from './helpers';

/** The shared controls: one Switch, one Tooltip, menu hints that are not items. */
test.describe('shared controls', () => {
  test('on/off settings are switches, and a label click toggles one', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Switch');
    try {
      await openProject(page, id);
      // Typeset as you type is a checked menu item, not a bare switch in the PDF bar
      await expect(await autoTypesetItem(page)).toHaveAttribute('role', 'menuitemcheckbox');
      await page.keyboard.press('Escape');
      await page.getByTestId('project-settings-open').click();
      await page.getByTestId('settings-tab-editor').click();
      const vim = page.getByTestId('settings-vim');
      await expect(vim).toHaveAttribute('role', 'switch');
      await expect(vim).toHaveAttribute('aria-checked', 'false');
      await expect(page.getByRole('switch', { name: 'Vim keybindings' })).toBeVisible();
      await page.locator('label[for="settings-vim"]').click();
      await expect(vim).toHaveAttribute('aria-checked', 'true');
      await vim.click();
      await expect(vim).not.toBeChecked();
      // the switch ends on the same edge as the select below it
      const sw = (await vim.boundingBox())!;
      const sel = (await page.getByTestId('settings-spell-lang').boundingBox())!;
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
      // (the tabs are one Tab stop: the arrow keys move between them)
      await files.focus();
      await page.keyboard.press('ArrowRight');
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

  test('an item\'s description is a second line inside it, not an item of its own', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Hint');
    try {
      await openProject(page, id);
      await page.getByTestId('typeset-options').click();
      const menu = page.getByTestId('typeset-options-menu');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitem')).toHaveCount(3);
      const item = menu.getByRole('menuitem', { name: 'Typeset from scratch', exact: true });
      await expect(item).toHaveAccessibleDescription('Clears build files, keeps your sources.');
      await expect(item.locator('.menu__detail')).toBeVisible();
      // the menu fits the sentence instead of stretching to it
      expect((await menu.boundingBox())!.width).toBeLessThanOrEqual(300);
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

      // never typeset: Jump to source stays focusable, and its reason shows on focus and on a click
      const jump = page.getByTestId('jump-to-source');
      await expect(jump).toHaveAttribute('aria-disabled', 'true');
      await jump.focus();
      await expect(jump).toBeFocused();
      await expect(jump).toHaveAccessibleDescription('There is no PDF yet: typeset first');
      // aria-disabled: Playwright waits on it like a disabled button, a person can still press it
      await page.keyboard.press('Enter');
      await expect(page.locator('.toast').filter({ hasText: 'There is no PDF yet: typeset first' })).toBeVisible();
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
      await page.getByTestId('settings-tab-shortcuts').click();
      const reset = page.getByTestId('shortcut-reset-comment');
      // the reset sits before the keys, which keep the row's trailing edge
      await page.getByTestId('shortcut-comment').focus();
      await page.keyboard.press('Shift+Tab');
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

/** One segmented control, split button and search field, the Home versions as the reference. */
test.describe('segmented controls, split buttons, search fields', () => {
  const thumbMatches = async (group: import('@playwright/test').Locator) => group.evaluate((el) => {
    const active = el.querySelector<HTMLElement>(':scope > .seg__btn--active')!;
    return el.hasAttribute('data-thumb')
      && el.style.getPropertyValue('--x') === `${active.offsetLeft}px`
      && el.style.getPropertyValue('--w') === `${active.offsetWidth}px`;
  });

  test('a segmented control is one Tab stop: the arrows, Home and End move the choice', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Segmented');
    try {
      await openProject(page, id);
      const layout = page.getByRole('radiogroup', { name: 'Layout' });
      await expect(layout.getByRole('radio')).toHaveCount(3);
      await page.getByTestId('layout-editor').click();
      await expect(page.getByTestId('layout-editor')).toHaveAttribute('aria-checked', 'true');
      // only the chosen segment takes Tab
      await expect(layout.locator('[tabindex="0"]')).toHaveCount(1);
      await expect(page.getByTestId('layout-editor')).toHaveAttribute('tabindex', '0');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('layout-both')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('layout-both')).toBeFocused();
      await page.keyboard.press('End');
      await expect(page.getByTestId('layout-pdf')).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('layout-editor')).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Home');
      await expect(page.getByTestId('layout-editor')).toBeFocused();
      expect(await thumbMatches(page.getByTestId('pane-layout'))).toBe(true);
      // icon segments are 32x28 targets
      const box = (await page.getByTestId('layout-editor').boundingBox())!;
      expect(Math.round(box.width)).toBe(32);
      expect(Math.round(box.height)).toBe(28);

      await page.getByTestId('layout-both').click();
      const mode = page.getByRole('radiogroup', { name: 'Editing mode' });
      await expect(mode).toHaveAttribute('data-thumb', '');
      await page.getByTestId('mode-source').focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('mode-visual')).toHaveAttribute('aria-checked', 'true');
      // the keys leave focus on the control, not in the text
      await expect(page.getByTestId('mode-visual')).toBeFocused();
      expect(await thumbMatches(page.getByTestId('mode-toggle'))).toBe(true);
      // Tab leaves the group instead of visiting the other segment
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('mode-source')).not.toBeFocused();
      await expect(page.getByTestId('palette-open')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByTestId('mode-visual')).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('mode-source')).toHaveAttribute('aria-checked', 'true');
    } finally {
      await cleanup(request, id);
    }
  });

  test('the editor and Home draw one segmented control, split button and search field', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Look');
    const trashed = await createProject(request, 'Shared Look Trashed');
    expect((await request.delete(`/api/projects/${trashed}`)).ok()).toBeTruthy();
    try {
      const look = (loc: import('@playwright/test').Locator) => loc.evaluate((el) => {
        const s = getComputedStyle(el);
        return { border: s.borderTopWidth, bg: s.backgroundColor, radius: parseFloat(s.borderTopLeftRadius), h: el.getBoundingClientRect().height };
      });
      await openProject(page, id);
      const seg = await look(page.getByTestId('pane-layout'));
      const typeset = await look(page.getByTestId('typeset-button'));
      const field = await look(page.getByTestId('palette-open'));
      const branch = await look(page.getByTestId('branch-menu'));
      await expect(page.getByTestId('typeset-button')).toHaveClass(/split__main/);
      expect([seg.border, field.border, branch.border]).toEqual(['0px', '0px', '0px']);
      expect([seg.h, typeset.h, field.h, branch.h]).toEqual([28, 28, 28, 28]);
      expect(branch.radius).toBe(8);

      await page.goto('/');
      await expect(page.getByTestId('home-bar')).toBeVisible();
      const filter = page.locator('.home-filter');
      const homeSeg = await look(filter);
      const homeNew = await look(page.getByTestId('new-project'));
      const homeField = await look(page.locator('.home-search'));
      await expect(page.getByTestId('new-project')).toHaveClass(/split__main/);
      expect([homeSeg.border, homeField.border]).toEqual(['0px', '0px']);
      expect([homeSeg.h, homeNew.h, homeField.h]).toEqual([32, 32, 32]);
      // the same fills: the track and the field are the same quiet fill on both screens
      expect(homeSeg.bg).toBe(seg.bg);
      expect(homeField.bg).toBe(field.bg);
      expect(homeNew.bg).toBe(typeset.bg);
      // the thumb follows a filter of any width
      expect(await thumbMatches(filter)).toBe(true);
      await page.getByTestId('open-trash').click();
      await expect(page.getByTestId('open-trash')).toHaveAttribute('aria-current', 'page');
      await expect.poll(() => thumbMatches(filter)).toBe(true);
      // the count reads apart from its label
      const count = page.getByTestId('open-trash').locator('.home-filter__count');
      await expect(count).toHaveCSS('font-size', '12px');
      await expect(count).toHaveCSS('font-variant-numeric', 'tabular-nums');
    } finally {
      await cleanup(request, id);
      await cleanup(request, trashed);
    }
  });
});

test.describe('segmented controls under reduced motion', () => {
  test('the thumb moves without sliding', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Seg Still');
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openProject(page, id);
      const ms = await page.getByTestId('pane-layout').evaluate((el) => getComputedStyle(el, '::before').transitionDuration);
      // the app-wide reduced-motion rule settles transitions in 0.01ms
      expect(ms.split(',').every((d) => parseFloat(d) < 0.001)).toBe(true);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('segmented controls on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the Editor/PDF switch keeps the keyboard as it changes the pane', async ({ page, request }) => {
    const id = await createProject(request, 'Shared Seg Phone');
    try {
      await openProject(page, id);
      const sw = page.getByTestId('phone-switch');
      await expect(sw).toHaveAttribute('role', 'radiogroup');
      await page.getByTestId('phone-show-editor').focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('phone-show-pdf')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('phone-show-pdf')).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await expect(page.getByTestId('phone-show-editor')).toBeFocused();
      // in the bar under the panes: 36px drawn, 44px to a finger (102-compact-shell)
      expect(Math.round((await sw.boundingBox())!.height)).toBe(36);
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
      // focus the page sets itself, as after a link to a comment
      const review = page.getByTestId('tab-review');
      await review.evaluate((el) => (el as HTMLElement).focus());
      await expect(review).toBeFocused();
      expect(await review.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
      await page.waitForTimeout(200);
      await expect(page.getByTestId('tooltip').and(page.locator(':visible'))).toHaveCount(0);
      await page.getByTestId('tab-history').tap();
      await page.waitForTimeout(800);
      await expect(page.getByTestId('tooltip')).toBeHidden();
    } finally {
      await cleanup(request, id);
    }
  });
});
