import { devices, type Locator, type Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createPaperProject, createProject, openProject, cleanup, phoneMore, expectTypesetOk } from './helpers';

/**
 * The editor between a phone and a desktop (design audit 2026-12, batch 11):
 * a compact window up to 900px, the sidebar folded up to 1100px, a phone on
 * its side laid out as a phone, the phone's toolbar and its Editor/PDF
 * switch, and 36px controls that answer a 44px finger above phone width.
 * Real devices are emulated by their descriptors (the browser stays Chromium).
 */

const device = (name: string) => {
  const { defaultBrowserType: _, ...d } = devices[name];
  return d;
};

async function box(l: Locator) { return (await l.boundingBox())!; }

/** Does a tap `dy` px beyond the top (dy < 0) or bottom edge (dy > 0) still reach the element? */
async function reaches(page: Page, l: Locator, dy: number) {
  const b = await box(l);
  const handle = await l.elementHandle();
  return page.evaluate(({ x, y, el }) => {
    const hit = document.elementFromPoint(x, y);
    return !!hit && (hit === el || el!.contains(hit));
  }, { x: b.x + b.width / 2, y: dy < 0 ? b.y + dy : b.y + b.height + dy, el: handle });
}

/** Every control drawn in the toolbar sits inside its one row. */
async function oneRow(page: Page) {
  const bar = await box(page.locator('header.toolbar'));
  const rows = await page.locator('header.toolbar').evaluate((el) => [...el.querySelectorAll('button, [role="textbox"], .toolbar__name')]
    .map((c) => c.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ top: r.top, bottom: r.bottom })));
  for (const r of rows) {
    expect(r.top).toBeGreaterThanOrEqual(bar.y - 0.5);
    expect(r.bottom).toBeLessThanOrEqual(bar.y + bar.height + 0.5);
  }
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('a compact window, 700 px', () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test('the toolbar is one row with Typeset at its end; the rest is in the … sheet', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Compact Toolbar');
    try {
      await openProject(page, id);
      await oneRow(page);
      expect(Math.round((await box(page.locator('header.toolbar'))).height)).toBe(46);
      for (const t of ['back-to-projects', 'sidebar-expand', 'project-name', 'branch-menu', 'mode-toggle', 'typeset-button', 'typeset-options', 'toolbar-more']) await expect(page.getByTestId(t)).toBeVisible();
      for (const t of ['palette-open', 'share-project', 'project-settings-open', 'add-comment', 'pane-layout']) await expect(page.getByTestId(t)).toBeHidden();
      // Typeset ends the bar, just before …
      const typeset = await box(page.locator('.toolbar .split'));
      const more = await box(page.getByTestId('toolbar-more'));
      expect(typeset.x + typeset.width).toBeLessThanOrEqual(more.x);
      expect(more.x + more.width).toBeGreaterThan(700 - 24);
      expect(await noSideways(page)).toBe(true);
      // up to 1100px the sidebar starts folded
      await expect(page.getByTestId('sidebar')).toBeHidden();

      await page.getByTestId('toolbar-more').click();
      const sheet = page.getByTestId('toolbar-more-sheet');
      for (const t of ['more-palette', 'more-comments', 'more-layout-editor', 'more-layout-both', 'more-layout-pdf', 'more-comment', 'more-share', 'more-presubmission', 'more-settings']) await expect(sheet.getByTestId(t)).toBeVisible();
      // what the bar still has is not repeated
      for (const t of ['sidebar-toggle', 'more-branches', 'more-mode', 'more-auto']) await expect(sheet.getByTestId(t)).toHaveCount(0);
      // narrower than 840px it opens on the editor alone
      await expect(sheet.getByTestId('more-layout-editor')).toHaveAttribute('aria-pressed', 'true');
      await sheet.getByTestId('more-layout-both').click();
      await expect(page.getByTestId('preview')).toBeVisible();
      await expect(page.locator('.pane--editor')).toBeVisible();
      await expectTypesetOk(page);
      await oneRow(page);
    } finally {
      await page.evaluate(() => localStorage.removeItem('aldine.layout')).catch(() => {});
      await cleanup(request, id);
    }
  });

  test('open comment threads put a dot on …, and Comments opens them', async ({ page, request }) => {
    const id = await createProject(request, 'Compact Threads');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n' } });
      await openProject(page, id);
      await expect(page.getByTestId('toolbar-more-dot')).toHaveCount(0);
      await expect(page.getByTestId('toolbar-more')).toHaveAccessibleName('More');
      expect((await request.post(`/api/projects/${id}/comments`, {
        data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 5, quote: '\\docu' }, body: 'Check this' },
      })).ok()).toBeTruthy();
      await page.reload();
      await openProject(page, id);
      await expect(page.getByTestId('toolbar-more-dot')).toBeVisible();
      await expect(page.getByTestId('toolbar-more')).toHaveAccessibleName('More, 1 open comment thread');
      // the dot sits in the button's corner, clear of the glyph
      const dot = await box(page.getByTestId('toolbar-more-dot'));
      const btn = await box(page.getByTestId('toolbar-more'));
      expect(dot.y + dot.height).toBeLessThanOrEqual(btn.y + btn.height / 2 - 2);
      expect(dot.x).toBeGreaterThanOrEqual(btn.x + btn.width / 2 + 4);
      // the caret starts in the comment: its card is drawn, but never over the sheet
      await page.locator('.cm-content').focus();
      await expect(page.locator('.cm-comment-tip')).toBeVisible();
      await page.getByTestId('toolbar-more').click();
      await expect(page.getByTestId('toolbar-more-sheet')).toBeVisible();
      await expect(page.locator('.cm-comment-tip')).toBeHidden();
      await page.keyboard.press('Escape');
      await phoneMore(page, 'more-comments');
      await expect(page.getByTestId('review-panel')).toBeVisible();
      await expect(page.getByTestId('tab-review')).toHaveAttribute('aria-selected', 'true');
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('the sidebar up to 1100 px', () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test('follows the window across 1100px until someone chooses', async ({ page, request }) => {
    const id = await createProject(request, 'Folded Sidebar Resize');
    try {
      await openProject(page, id);
      await expect(page.getByTestId('sidebar')).toBeHidden();
      await page.setViewportSize({ width: 1280, height: 768 });
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await page.setViewportSize({ width: 1024, height: 768 });
      await expect(page.getByTestId('sidebar')).toBeHidden();
      // chosen, it stays
      await page.getByTestId('sidebar-expand').click();
      await page.setViewportSize({ width: 1280, height: 768 });
      await page.setViewportSize({ width: 1024, height: 768 });
      await expect(page.getByTestId('sidebar')).toBeVisible();
    } finally {
      await page.evaluate(() => localStorage.removeItem('aldine.sidebarHidden')).catch(() => {});
      await cleanup(request, id);
    }
  });

  test('starts folded, and a choice made with the toggle is kept', async ({ page, request }) => {
    const id = await createProject(request, 'Folded Sidebar');
    try {
      await openProject(page, id);
      await expect(page.getByTestId('sidebar')).toBeHidden();
      // the search field is its magnifier, a square
      const search = await box(page.getByTestId('palette-open'));
      expect(Math.abs(search.width - search.height)).toBeLessThanOrEqual(1);
      await page.getByTestId('sidebar-expand').click();
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await page.reload();
      await openProject(page, id);
      await expect(page.getByTestId('sidebar')).toBeVisible();
      // and folded by choice it stays folded in a wide window too
      await page.getByTestId('sidebar-collapse').click();
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.reload();
      await openProject(page, id);
      await expect(page.getByTestId('sidebar')).toBeHidden();
    } finally {
      await page.evaluate(() => localStorage.removeItem('aldine.sidebarHidden')).catch(() => {});
      await cleanup(request, id);
    }
  });
});

/** A phone on its side: one pane, the switch in the bar's middle, the files in a drawer. */
async function sideways(page: Page, width: number, height: number) {
  await expect(page.getByTestId('editor-shell')).toHaveClass(/editor-shell--phone/);
  const bar = await box(page.locator('header.toolbar'));
  expect(Math.round(bar.height)).toBe(44);
  await oneRow(page);
  // toolbar and the pane's header together take well under a third of the height
  const head = await box(page.locator('.pane--editor > .pane__header'));
  expect((bar.height + head.height) / height).toBeLessThan(0.3);
  const sw = page.getByTestId('phone-switch');
  await expect(page.locator('header.toolbar').getByTestId('phone-switch')).toBeVisible();
  await expect(page.getByTestId('phone-bar')).toHaveCount(0);
  const before = await box(sw);
  expect(Math.abs(before.x + before.width / 2 - width / 2)).toBeLessThanOrEqual(2);
  await expect(page.getByTestId('preview')).toBeHidden();
  await expect(page.getByTestId('file-tabs')).toHaveCount(0);
  for (const t of ['branch-menu', 'typeset-options', 'mode-toggle', 'share-project']) await expect(page.getByTestId(t)).toBeHidden();
  // drawn at 36px, 44px to a finger
  for (const t of ['back-to-projects', 'toolbar-more', 'typeset-button']) {
    const l = page.getByTestId(t);
    expect(Math.round((await box(l)).height), t).toBe(36);
    expect(await reaches(page, l, -3), t).toBe(true);
    expect(await reaches(page, l, 3), t).toBe(true);
  }

  await page.getByTestId('phone-show-pdf').tap();
  await expect(page.getByTestId('preview')).toBeVisible();
  await expect(page.locator('.pane--editor')).toBeHidden();
  expect(await box(sw)).toEqual(before);
  expect((await box(page.getByTestId('preview'))).width).toBeGreaterThanOrEqual(width - 2);
  await page.getByTestId('phone-show-editor').tap();
  await expect(page.locator('.pane--editor')).toBeVisible();

  await page.getByTestId('phone-files').tap();
  const drawer = page.getByTestId('sidebar');
  await expect(drawer).toBeVisible();
  expect(Math.round((await box(drawer)).width)).toBe(Math.min(320, width - 56));
  await expect(page.getByTestId('sidebar-resizer')).toBeHidden();
  await page.touchscreen.tap(width - 20, height - 60);
  await expect(drawer).toBeHidden();
  expect(await noSideways(page)).toBe(true);
}

test.describe('a phone on its side, 844 x 390', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('is laid out as a phone: one pane, the switch in the bar, the files in a drawer', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Landscape 844');
    try {
      await openProject(page, id);
      await sideways(page, 844, 390);
    } finally {
      await cleanup(request, id);
    }
  });
});

for (const name of ['iPhone 13 landscape', 'Pixel 7 landscape']) {
  test.describe(name, () => {
    test.use(device(name));

    test('is laid out as a phone', async ({ page, request }) => {
      const id = await createPaperProject(request, `Landscape ${name}`);
      try {
        await openProject(page, id);
        const { width, height } = devices[name].viewport;
        await sideways(page, width, height);
      } finally {
        await cleanup(request, id);
      }
    });
  });
}

test.describe('iPad (gen 7) upright', () => {
  test.use(device('iPad (gen 7)'));

  test('a compact window with 36px controls that answer a 44px finger, fields as tall as the buttons beside them', async ({ page, request }) => {
    const id = await createProject(request, 'iPad Compact');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n' } });
      await openProject(page, id);
      await expect(page.getByTestId('editor-shell')).not.toHaveClass(/editor-shell--phone/);
      const bar = await box(page.locator('header.toolbar'));
      expect(Math.round(bar.height)).toBe(52);
      await oneRow(page);
      // upright it opens on the editor alone: side by side the PDF's page would be cut
      await expect(page.getByTestId('preview')).toBeHidden();
      expect(Math.round((await box(page.getByTestId('typeset-options'))).width)).toBe(36);
      for (const t of ['back-to-projects', 'sidebar-expand', 'branch-menu', 'typeset-button', 'typeset-options', 'toolbar-more']) {
        const l = page.getByTestId(t);
        expect(Math.round((await box(l)).height), t).toBe(36);
        expect(await reaches(page, l, -3), t).toBe(true);
        expect(await reaches(page, l, 3), t).toBe(true);
      }
      // the row's … in the tree: 36px on the 40px row, centred, and reachable to the row's edges (the next row is its own target)
      await page.getByTestId('sidebar-expand').tap();
      const row = page.getByTestId('file-main.tex');
      await row.tap();
      const dots = page.locator('.tree__row--active > .tree__more');
      await expect(dots).toBeVisible();
      const d = await box(dots);
      const r = await box(row);
      expect(Math.round(d.height)).toBe(36);
      expect(Math.abs((d.y + d.height / 2) - (r.y + r.height / 2))).toBeLessThanOrEqual(1);
      expect(await reaches(page, dots, -1)).toBe(true);
      expect(await reaches(page, dots, 1)).toBe(true);
      // no drop hint on a touch screen
      await expect(page.getByTestId('tree-drop-hint')).toBeHidden();

      // a field is as tall as the button beside it (the share dialog's invite row needs sign-in, so: a new branch)
      await page.getByTestId('branch-menu').tap();
      await page.getByTestId('new-branch').tap();
      const field = page.getByTestId('new-branch-name');
      await expect(field).toBeVisible();
      // measured once the menu has finished growing in
      await field.evaluate((el) => Promise.all((el.closest('.menu') ?? el).getAnimations({ subtree: true }).map((a) => a.finished)));
      expect(Math.round((await box(field)).height)).toBe(36);
      expect(Math.round((await box(page.getByTestId('new-branch-create'))).height)).toBe(36);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('iPhone 13 upright', () => {
  test.use(device('iPhone 13'));

  test('the switch has a bar under the pane, and text fields are 44px like the buttons', async ({ page, request }) => {
    const id = await createPaperProject(request, 'iPhone Upright');
    try {
      await openProject(page, id);
      const bar = page.getByTestId('phone-bar');
      await expect(bar.getByTestId('phone-switch')).toBeVisible();
      const b = await box(bar);
      expect(b.y + b.height).toBeCloseTo(664, 0);
      const sw = page.getByTestId('phone-switch');
      expect(Math.round((await box(sw)).height)).toBe(36);
      expect(Math.round((await box(sw)).width)).toBe(160);
      // a toast (here: publish this project) sits above the bar, not on it
      await expect(page.locator('.toasts .toast').first()).toBeVisible();
      const t = await box(page.locator('.toasts'));
      expect(t.y + t.height).toBeLessThanOrEqual(b.y);
      expect(await reaches(page, page.getByTestId('phone-show-pdf'), -3)).toBe(true);
      // the thumb slides within the one switch
      await page.getByTestId('phone-show-pdf').tap();
      await expect(page.getByTestId('phone-show-pdf')).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('preview')).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      // the drawer leaves a dimmed strip
      await page.getByTestId('phone-show-editor').tap();
      await page.getByTestId('phone-files').tap();
      await expect(page.getByTestId('sidebar-scrim')).toBeVisible();
      expect(Math.round((await box(page.getByTestId('sidebar'))).width)).toBe(320);
      await page.getByTestId('sidebar-scrim').tap({ position: { x: 370, y: 200 } });
      await expect(page.getByTestId('sidebar')).toBeHidden();

      await phoneMore(page, 'more-branches', 'tap');
      await page.getByTestId('new-branch').tap();
      const field = page.getByTestId('new-branch-name');
      await expect(field).toBeVisible();
      expect(Math.round((await box(field)).height)).toBe(44);
      expect(Math.round((await box(page.getByTestId('new-branch-create'))).height)).toBe(44);
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('a phone-width window and a keyboard', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Branches… from the … sheet takes focus into the list; Escape closes it and returns to …', async ({ page, request }) => {
    const id = await createProject(request, 'Phone Keys Branches');
    try {
      await openProject(page, id);
      await page.getByTestId('toolbar-more').focus();
      await page.keyboard.press('Enter');
      const sheet = page.getByTestId('toolbar-more-sheet');
      await expect(sheet).toBeVisible();
      await sheet.getByTestId('more-branches').focus();
      await page.keyboard.press('Enter');
      const list = page.getByTestId('branch-list');
      await expect(list).toBeVisible();
      await expect(list.locator(':focus')).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(list).toHaveCount(0);
      await expect(page.getByTestId('toolbar-more')).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('the files drawer keeps Tab inside it, and Escape closes it back to the file name', async ({ page, request }) => {
    const id = await createProject(request, 'Phone Keys Drawer');
    try {
      await openProject(page, id);
      await page.getByTestId('phone-files').focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByTestId('sidebar');
      await expect(drawer).toBeVisible();
      await expect(drawer.locator(':focus')).toHaveCount(1);
      for (let i = 0; i < 30; i++) {
        await page.keyboard.press(i % 3 ? 'Tab' : 'Shift+Tab');
        expect(await drawer.evaluate((el) => el.contains(document.activeElement)), `step ${i}`).toBe(true);
      }
      // one Escape closes the drawer, even with a keyboard tooltip showing on the focused control
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(page.locator('#aldine-tooltip')).toBeHidden();
      await expect(page.getByTestId('phone-files')).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('the search field at 1024 on a touch screen', () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

  test('is drawn at 36px and answers a 44px finger', async ({ page, request }) => {
    const id = await createProject(request, 'Touch Search Square');
    try {
      await openProject(page, id);
      const l = page.getByTestId('palette-open');
      const b = await box(l);
      expect(Math.round(b.height)).toBe(36);
      expect(Math.round(b.width)).toBe(36);
      expect(await reaches(page, l, -3)).toBe(true);
      expect(await reaches(page, l, 3)).toBe(true);
    } finally {
      await cleanup(request, id);
    }
  });
});
