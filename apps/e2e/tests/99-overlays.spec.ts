import { test, expect } from '../fixtures';
import { createPaperProject, createProject, openProject, cleanup, projectAction } from './helpers';

/**
 * The overlay system: three dialog sizes (alerts centred, everything else
 * hung from the top), a fixed header on the settings dialogs, menus that mark
 * what they act on and keep their leading columns honest, and one toast shape.
 */

const box = async (page: import('@playwright/test').Page, selector: string) =>
  // layout boxes: the entrance animation scales the panel while it runs
  page.locator(selector).first().evaluate((el: HTMLElement) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));

test.describe('dialog sizes', () => {
  test('a confirmation is a small alert at the optical centre, with two equal answers', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Overlay Alert');
    try {
      // a folder's delete asks (a file's has Undo instead)
      await page.setViewportSize({ width: 1440, height: 900 });
      await openProject(page, id);
      await page.getByTestId('tree-add').click();
      await page.getByTestId('new-folder').click();
      await page.keyboard.type('drafts');
      await page.keyboard.press('Enter');
      await page.getByTestId('dir-drafts').hover();
      await page.getByTestId('row-menu-drafts').click();
      await page.getByTestId('folder-menu-delete').click();
      const dialog = page.getByTestId('app-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('role', 'dialog');
      await expect(dialog).toHaveAccessibleName(/drafts/);
      const d = await box(page, '[data-testid="app-dialog"]');
      expect(Math.round(d.w)).toBe(360);
      // centred, a little above the middle
      const mid = d.y + d.h / 2;
      expect(mid).toBeLessThan(450);
      expect(mid).toBeGreaterThan(300);
      const cancel = await box(page, '[data-testid="dialog-cancel"]');
      const confirm = await box(page, '[data-testid="dialog-confirm"]');
      expect(Math.abs(cancel.w - confirm.w)).toBeLessThanOrEqual(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(page.getByTestId('dir-drafts')).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  test('an everyday dialog is 480px and hangs from the top, so it does not jump as it grows', async ({ page, request }) => {
    const id = await createProject(request, 'Overlay Medium');
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openProject(page, id);
      await expect(page.locator('.cm-content')).toContainText('documentclass', { timeout: 10_000 });
      const line = await page.locator('.cm-line').first().boundingBox();
      await page.mouse.dblclick(line!.x + 30, line!.y + line!.height / 2);
      await page.getByTestId('add-comment').click();
      const composer = page.getByTestId('comment-composer');
      await expect(composer).toBeVisible();
      const d = await box(page, '[data-testid="comment-composer"]');
      expect(Math.round(d.w)).toBe(480);
      expect(Math.round(d.y)).toBe(Math.round(900 * 0.14));
      await page.keyboard.press('Escape');
    } finally { await cleanup(request, id); }
  });
});

test.describe('settings header', () => {
  test('the title and close stay put while the body scrolls, and the hairline shows only once it has', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Overlay Settings');
    try {
      // short enough that the Project pane scrolls inside its fixed frame
      await page.setViewportSize({ width: 1280, height: 640 });
      await openProject(page, id);
      const opener = page.getByTestId('project-settings-open');
      await opener.click();
      const dialog = page.getByTestId('project-settings');
      await expect(dialog).toBeFocused();
      // named by its visible title
      await expect(dialog).toHaveAccessibleName('Settings');
      await expect(dialog.locator('.modal__row')).toHaveCount(0);
      const head = dialog.locator('.modal__head');
      const close = page.getByTestId('settings-close');
      await expect(close).toHaveAccessibleName('Close');
      await expect(dialog).not.toHaveClass(/is-scrolled/);
      // more below: the bottom edge fades
      await expect(dialog).toHaveClass(/has-more/);
      await expect.poll(() => dialog.locator('.modal__body').evaluate((b) => getComputedStyle(b, '::after').opacity)).toBe('1');
      await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const before = (await head.boundingBox())!;
      const closeBefore = (await close.boundingBox())!;
      await dialog.locator('.modal__body').evaluate((b) => { b.scrollTop = 300; });
      await expect(dialog).toHaveClass(/is-scrolled/);
      expect((await head.boundingBox())!.y).toBe(before.y);
      expect((await close.boundingBox())!.y).toBe(closeBefore.y);
      // with panes picked under the title, the hairline is drawn under them
      const tabs = dialog.locator('.modal__tabs');
      await expect.poll(() => tabs.evaluate((h) => getComputedStyle(h).borderBottomColor)).not.toBe('rgba(0, 0, 0, 0)');
      await expect.poll(() => head.evaluate((h) => getComputedStyle(h).borderBottomColor)).toBe('rgba(0, 0, 0, 0)');
      // centred in the window
      const d = (await dialog.boundingBox())!;
      expect(Math.abs((d.y + d.height / 2) - 320)).toBeLessThanOrEqual(2);
      // the close hands focus back
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(opener).toBeFocused();
    } finally { await cleanup(request, id); }
  });
});

test.describe('settings panes', () => {
  test('Project, Editor and Shortcuts are tabs in the header; the frame keeps its size and the hints never change', async ({ page, request }) => {
    const id = await createProject(request, 'Overlay Panes');
    try {
      await page.setViewportSize({ width: 1280, height: 800 });
      await openProject(page, id);
      await page.getByTestId('project-settings-open').click();
      const dialog = page.getByTestId('project-settings');
      await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const tabs = dialog.getByRole('tablist', { name: 'Settings' });
      await expect(tabs.getByRole('tab')).toHaveText(['Project', 'Editor', 'Shortcuts']);
      const panel = dialog.getByRole('tabpanel');
      await expect(panel).toHaveAccessibleName('Project');
      await expect(page.getByTestId('settings-scope')).toHaveText('Shared with everyone on this project.');
      // settings sit in grouped cards, not loose hairline rows
      await expect(dialog.locator('.settings-group__card').first()).toBeVisible();
      const frame = (await dialog.boundingBox())!;

      // the arrow keys move between panes, and the frame does not resize
      await page.getByTestId('settings-tab-project').focus();
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('settings-tab-editor')).toBeFocused();
      await expect(panel).toHaveAccessibleName('Editor');
      await expect(page.getByTestId('settings-scope')).toHaveText('Only in this browser.');
      expect((await dialog.boundingBox())!.height).toBe(frame.height);
      await page.keyboard.press('End');
      await expect(panel).toHaveAccessibleName('Shortcuts');
      expect((await dialog.boundingBox())!.height).toBe(frame.height);

      // a switch's hint says what it does, whatever its state
      await page.getByTestId('settings-tab-editor').click();
      const hint = dialog.locator('.settings-row', { has: page.getByTestId('settings-vim') }).locator('.settings-row__hint');
      const before = await hint.textContent();
      await page.getByTestId('settings-vim').click();
      await expect(page.getByTestId('settings-vim')).toHaveAttribute('aria-checked', 'true');
      await expect(hint).toHaveText(before!);
      await page.getByTestId('settings-vim').click();
      // without accounts there is no Account settings to point to
      await expect(page.getByTestId('settings-open-account')).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});

test.describe('settings focus', () => {
  test('Tab from the panel skips the header close to the first setting, and the trap wraps through the close', async ({ page, request }) => {
    const id = await createProject(request, 'Overlay Trap');
    try {
      await openProject(page, id);
      await page.getByTestId('project-settings-open').click();
      const dialog = page.getByTestId('project-settings');
      await expect(dialog).toBeFocused();
      const close = page.getByTestId('settings-close');
      // the close comes first in the header, but the first Tab goes to the name
      await page.keyboard.press('Tab');
      await expect(page.locator('#settings-name')).toBeFocused();
      // Shift+Tab from the name reaches the chosen segment, then the close, and Shift+Tab again wraps to the end of the body
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByTestId('settings-tab-project')).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      const last = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="project-settings"] .modal__body'));
      expect(last).toBe(true);
      // and Tab from the end wraps back to the close
      await page.keyboard.press('Tab');
      await expect(close).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('Typeset from scratch keeps its description in the … sheet', async ({ page, request }) => {
    const id = await createProject(request, 'Overlay Sheet Detail');
    try {
      await openProject(page, id);
      // on a phone the Typeset options are rows of the toolbar's … sheet
      await expect(page.getByTestId('typeset-options')).toBeHidden();
      await page.getByTestId('toolbar-more').tap();
      const sheet = page.getByTestId('toolbar-more-sheet');
      await expect(sheet).toBeVisible();
      await expect(sheet.getByTestId('more-typeset-clean')).toHaveAccessibleDescription('Clears build files, keeps your sources.');
      await expect(sheet.getByTestId('more-typeset-clean')).toContainText('Clears build files, keeps your sources.');
    } finally { await cleanup(request, id); }
  });
});

test.describe('menus', () => {
  test('the row a menu acts on stays marked while it is open', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Overlay Menu Row');
    try {
      await openProject(page, id);
      const row = page.getByTestId('file-references.bib');
      const rest = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
      await row.click({ button: 'right' });
      await expect(page.getByTestId('file-menu')).toBeVisible();
      await expect(row).toHaveAttribute('data-menu-open', '');
      expect(await row.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(rest);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('file-menu')).toHaveCount(0);
      await expect(row).not.toHaveAttribute('data-menu-open', '');
    } finally { await cleanup(request, id); }
  });

  test('a project card shows a ring while its menu is open, and the long menu has icons', async ({ page, request }) => {
    const id = await createProject(request, `Overlay Card ${Date.now()}`);
    try {
      await page.goto('/');
      const card = page.getByTestId(`project-card-${id}`);
      await card.getByTestId(`open-${id}`).click({ button: 'right' });
      const menu = page.getByTestId('project-menu');
      await expect(menu).toBeVisible();
      await expect(card.locator('[data-menu-open]')).toHaveCount(1);
      expect(await card.locator('.sheet__paper').evaluate((el) => getComputedStyle(el).boxShadow)).toMatch(/0px 0px 0px 4px/);
      // every action row starts at the same x, behind its icon
      const lefts = await menu.locator('[role="menuitem"] .menu__text').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
      expect(new Set(lefts).size).toBe(1);
      await expect(menu.getByTestId('menu-rename').locator('.menu__icon svg')).toHaveCount(1);
      await expect(menu.locator('.menu__check')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(card.locator('[data-menu-open]')).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('overflowed panels show their own icons, with no empty check column', async ({ page, request }) => {
    const id = await createProject(request, 'Overlay More Panels');
    try {
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarWidth', '180'));
      await openProject(page, id);
      await page.getByTestId('tab-more').click();
      const menu = page.getByTestId('tab-more-menu');
      await expect(menu).toBeVisible();
      await expect(menu.getByRole('menuitemradio').first()).toBeVisible();
      await expect(menu.locator('.menu__check')).toHaveCount(0);
      expect(await menu.locator('.menu__icon svg').count()).toBeGreaterThan(0);
      // once one of them is the panel on show, the check column comes back for its check
      await menu.getByRole('menuitemradio').first().click();
      await page.getByTestId('tab-more').click();
      await expect(menu.locator('.menu__check svg')).toHaveCount(1);
      await page.keyboard.press('Escape');
    } finally { await cleanup(request, id); }
  });
});

test.describe('toasts', () => {
  test('a notice that stays covers neither Problems nor the line being typed', async ({ page, request }) => {
    const id = await createProject(request, 'Toast Typing');
    try {
      const body = Array.from({ length: 80 }, (_, i) => `Line ${i}.\n`).join('\n');
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: `\\documentclass{article}\n\\begin{document}\nSee \\ref{nowhere}.\n\n${body}\n\\end{document}\n` } });
      await page.setViewportSize({ width: 1024, height: 700 });
      await openProject(page, id);
      const notice = page.locator('.toast', { hasText: 'only on this server' });
      await expect(notice).toBeVisible();
      await notice.dispatchEvent('pointerover'); // held, so it outlasts a slow run
      const problems = page.getByTestId('errors-panel');
      await expect(problems).toBeVisible({ timeout: 60_000 });
      const box = async (l: import('@playwright/test').Locator) => (await l.boundingBox())!;
      const clear = async () => { const n = await box(notice); return n.y + n.height <= (await box(problems)).y; };
      await expect.poll(clear).toBe(true);
      await page.getByTestId('problems-toggle').click();
      await expect(problems).toHaveAttribute('data-open', 'true');
      await expect.poll(clear).toBe(true);
      await page.getByTestId('problems-toggle').click();
      await expect.poll(clear).toBe(true);

      // the caret on the last line above Problems, under the notice
      const scroller = page.locator('.cm-scroller').first();
      const n = await box(notice);
      const s = await box(scroller);
      const at = await page.evaluate(([x, top, bottom]) => [...document.querySelectorAll('.cm-line')].map((l) => l.getBoundingClientRect()).filter((r) => r.top >= top && r.bottom <= bottom).map((r) => ({ x, y: r.top + r.height / 2 })).pop(), [s.x + 90, n.y - 4, s.y + s.height]);
      await page.mouse.click(at!.x, at!.y);
      await page.keyboard.type('typed');
      await expect.poll(async () => {
        const c = await box(page.locator('.cm-activeLine').first());
        return c.y + c.height <= (await box(notice)).y;
      }).toBe(true);
      await expect(notice).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  for (const size of [{ width: 1280, height: 720 }, { width: 1280, height: 510 }]) {
    test(`a notice and an open dialog never cover each other, at ${size.width} x ${size.height}`, async ({ page, request }) => {
      const id = await createProject(request, 'Toast Beside');
      try {
        await page.setViewportSize(size);
        await openProject(page, id);
        const notice = page.locator('.toast', { hasText: 'only on this server' });
        await expect(notice).toBeVisible();
        await notice.dispatchEvent('pointerover'); // held, so it outlasts a slow run
        const settled = (l: import('@playwright/test').Locator) => l.evaluate(async (el) => {
          await Promise.all(el.getAnimations().map((a) => a.finished));
          const { top, bottom } = el.getBoundingClientRect();
          return { top, bottom };
        });
        const apart = async (dialog: import('@playwright/test').Locator) => {
          await expect(dialog).toBeVisible();
          await expect(async () => {
            const t = await settled(page.getByTestId('toasts'));
            const d = await settled(dialog);
            expect(t.top).toBeGreaterThanOrEqual(0);
            expect(d.top).toBeGreaterThanOrEqual(t.bottom);
            expect(d.bottom).toBeLessThanOrEqual(size.height);
          }).toPass({ timeout: 3000 });
        };

        await page.getByTestId('typeset-options').click();
        await page.getByTestId('typeset-presubmission').click();
        await apart(page.locator('.modal'));
        await page.keyboard.press('Escape');
        await expect(page.locator('.modal')).toHaveCount(0);
        // nothing to make room for: back at the bottom edge
        await expect(async () => expect((await settled(notice)).top).toBeGreaterThan(size.height / 2)).toPass({ timeout: 3000 });

        await page.getByTestId('project-settings-open').click();
        await apart(page.locator('.modal--settings'));
        // confirmations take each other's place, so the dialog does not move with each
        for (const on of [true, false]) {
          await page.getByTestId('settings-stop-on-error').click();
          await expect(page.getByTestId('settings-stop-on-error')).toBeChecked({ checked: on });
        }
        await expect.poll(() => page.locator('.toast[data-kind="ok"]').count()).toBeLessThanOrEqual(1);
        await apart(page.locator('.modal--settings'));
        // an error from the dialog is there at once, said by a screen reader, and covers nothing either
        await page.route(`**/api/projects/${id}`, (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 500, json: { error: 'not now' } }) : route.fallback()));
        await page.getByTestId('settings-stop-on-error').click();
        const error = page.getByRole('alert').filter({ hasText: 'Could not change the setting' });
        await expect(error).toBeVisible();
        await expect(notice).toBeVisible();
        await apart(page.locator('.modal--settings'));
      } finally { await cleanup(request, id); }
    });
  }

  test('a passing notice is cut at two lines and shown whole while held; an error is never cut', async ({ page, request }) => {
    const long = `Overlay Clamp ${'with a very long project name that keeps going '.repeat(4)}${Date.now()}`;
    const id = await createProject(request, long);
    try {
      await page.goto('/');
      await projectAction(page, id, 'menu-trash');
      const toast = page.locator('.toast', { hasText: 'to the trash' });
      await expect(toast).toBeVisible();
      await toast.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const text = toast.locator('.toast__text');
      const clamped = (await text.boundingBox())!.height;
      expect(clamped).toBeLessThanOrEqual(40);
      const undo = toast.getByTestId('undo-trash');
      const at = (await undo.boundingBox())!.y;
      await text.hover();
      await expect.poll(async () => (await text.boundingBox())!.height).toBeGreaterThan(40);
      // the action does not move when the sentence opens up
      expect((await undo.boundingBox())!.y).toBe(at);
      await undo.click();

      await page.goto(`/p/${id}?file=${'a-folder-with-a-long-name/'.repeat(8)}missing.tex`);
      const error = page.locator('.toast', { hasText: 'is not in this project' });
      await expect(error).toBeVisible();
      await page.mouse.move(0, 0);
      expect((await error.locator('.toast__text').boundingBox())!.height).toBeGreaterThan(40);
    } finally { await cleanup(request, id); }
  });

  test('one shape: the action sits on the sentence\'s line as text, and a waiting toast has a drawn dismiss', async ({ page, request }) => {
    const id = await createProject(request, `Overlay Toast ${Date.now()}`);
    try {
      await page.goto('/');
      await projectAction(page, id, 'menu-trash');
      const toast = page.locator('.toast', { hasText: 'to the trash' });
      await expect(toast).toBeVisible();
      await toast.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
      const t = (await toast.boundingBox())!;
      // at most two lines of 20px in 8px padding, never wider than 480px
      expect(t.height).toBeLessThanOrEqual(56);
      expect(t.width).toBeLessThanOrEqual(480);
      const undo = toast.getByTestId('undo-trash');
      const u = (await undo.boundingBox())!;
      const text = (await toast.locator('.toast__text').boundingBox())!;
      // the action stays beside the sentence, on its last line, never on a line of its own
      expect(u.x).toBeGreaterThanOrEqual(text.x + text.width);
      expect(Math.abs((u.y + u.height / 2) - (text.y + text.height - 10))).toBeLessThanOrEqual(1);
      expect(await undo.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe('rgba(0, 0, 0, 0)');
      await undo.click();
      await expect(page.getByTestId(`project-card-${id}`)).toBeVisible();

      await page.goto(`/p/${id}?file=missing.tex`);
      const error = page.locator('.toast', { hasText: 'is not in this project' });
      await expect(error).toBeVisible();
      const dismiss = error.getByTestId('toast-dismiss');
      await expect(dismiss.locator('svg')).toHaveCount(1);
      const d = (await dismiss.boundingBox())!;
      expect(Math.round(d.width)).toBe(24);
      await dismiss.click();
      await expect(error).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});
