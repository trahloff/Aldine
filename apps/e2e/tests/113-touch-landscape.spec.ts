import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { cleanup, createProject, openProject, phoneMore } from './helpers';

/**
 * Fingers and phones held sideways (UX audit 2026-12b: ACC-5 to ACC-8, DES-4,
 * DES-7, FLO-8): controls stay out of a notch, the text keeps its room when a
 * typeset fails, toasts and dialogs share a phone's screen, and small
 * controls answer a 44px finger without reaching into their neighbours.
 */

const NOTCH = 47;
const PHONE = { width: 390, height: 844 };
const SIDEWAYS = { width: 844, height: 390 };
const TABLETS = [{ width: 1180, height: 820 }, { width: 820, height: 1180 }];

const LINES = Array.from({ length: 40 }, (_, i) => `Line ${i} is long enough to reach the right edge of a phone that is held on its side, and then goes on for some more words.`);
const doc = (extra: string[] = []) => ['\\documentclass{article}', '\\begin{document}', '\\section{Introduction}', ...extra, ...LINES, '\\end{document}', ''].join('\n');
const BROKEN = doc(['\\undefinedone', 'A reference \\ref{nowhere} here.', '\\undefinedtwo']);

type Box = { left: number; top: number; right: number; bottom: number };
const box = (l: Locator): Promise<Box> => l.evaluate((el) => { const { left, top, right, bottom } = el.getBoundingClientRect(); return { left, top, right, bottom }; });
const meet = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;

/** What a tap reaches: how far from its centre the element still answers, each way. */
const target = (l: Locator): Promise<{ w: number; h: number }> => l.evaluate((el) => {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const mine = (px: number, py: number) => { const at = document.elementFromPoint(px, py); return !!at && el.contains(at); };
  const reach = (dx: number, dy: number) => { let n = 0; while (n < 400 && mine(x + dx * (n + 0.5), y + dy * (n + 0.5))) n += 0.5; return n; };
  return { w: reach(-1, 0) + reach(1, 0), h: reach(0, -1) + reach(0, 1) };
});
/** 44px, less the half pixel at each end that rounding may take. */
const FINGER = 43;

async function project(request: APIRequestContext, name: string, main: string): Promise<string> {
  const id = await createProject(request, name);
  for (const [path, content] of [['main.tex', main], ['chapters/results.tex', 'Results.\n']]) {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBe(true);
  }
  return id;
}

/** Without the offer to publish the project, which is a toast. */
async function quiet(page: Page, id: string) {
  await page.addInitScript((i) => localStorage.setItem(`aldine.remoteNudged.${i}`, '1'), id);
}

async function notch(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: NOTCH, right: NOTCH, bottom: 21 } });
}

/** Every one of these that is drawn lies between the two insets. */
async function clear(page: Page, selector: string, slack = 0) {
  const drawn = page.locator(selector).filter({ visible: true });
  await expect(drawn.first(), selector).toBeVisible();
  for (const el of await drawn.all()) {
    const b = await box(el);
    expect(b.left, `${selector}: left`).toBeGreaterThanOrEqual(NOTCH - slack);
    expect(b.right, `${selector}: right`).toBeLessThanOrEqual(SIDEWAYS.width - NOTCH + slack);
  }
}

/** Holds every typeset the page asks for until the answer is let through. */
async function holdTypesets(page: Page): Promise<{ held: () => boolean; release: () => void }> {
  let open!: () => void, waiting = false;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  await page.route('**/api/projects/*/compile', async (route) => {
    if (route.request().method() === 'POST') { waiting = true; await gate; }
    await route.continue().catch(() => {});
  });
  return { held: () => waiting, release: open };
}

test.describe('a phone held sideways, 844 x 390', () => {
  test.use({ viewport: SIDEWAYS, hasTouch: true, isMobile: true });

  test('the editor, the drawer, the PDF and a dialog keep clear of the notch', async ({ page, request }) => {
    const id = await project(request, 'Notch Editor', doc());
    try {
      await quiet(page, id);
      await notch(page);
      await openProject(page, id);
      expect((await box(page.locator('header.toolbar'))).left).toBe(0); // the bar itself reaches the edge
      await clear(page, 'header.toolbar button');
      await clear(page, '.phone-file > svg');
      await clear(page, '[data-testid="find-open"]');
      await clear(page, '.cm-lineNumbers .cm-gutterElement');
      const text = await page.locator('.cm-line', { hasText: 'Line 0 is' }).evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect().right; });
      expect(text).toBeLessThanOrEqual(SIDEWAYS.width - NOTCH);

      await page.getByTestId('find-open').tap();
      await clear(page, '.find-pill');
      await page.locator('.find-pill__close').tap();

      await page.getByTestId('phone-files').tap();
      const drawer = page.getByTestId('sidebar');
      await expect(drawer).toBeVisible();
      expect((await box(drawer)).left).toBe(0);
      await clear(page, '[data-testid="sidebar"] button:not([tabindex="-1"])');
      await page.touchscreen.tap(700, 300);
      await expect(drawer).toBeHidden();

      await expect(page.getByTestId('preview')).toHaveAttribute('data-pdf', /./, { timeout: 90_000 });
      await page.getByTestId('phone-show-pdf').tap();
      await clear(page, '.pdf-page');
      await clear(page, '.pdf-head button');

      await phoneMore(page, 'more-branches', 'tap');
      await clear(page, '.branch-menu');
      await page.keyboard.press('Escape');

      await phoneMore(page, 'more-settings', 'tap');
      await clear(page, '.modal');
    } finally {
      await cleanup(request, id);
    }
  });

  test("a linked project's branch menu keeps clear of the notch", async ({ page, request }) => {
    const id = await project(request, 'Notch Linked', doc());
    try {
      await quiet(page, id);
      await notch(page);
      await page.route(`**/api/projects/${id}`, async (route) => {
        if (route.request().method() !== 'GET') return route.continue();
        const res = await route.fetch();
        const remote = { provider: 'gitlab', fullName: 'grp/paper', owner: 'grp', repo: 'paper', remoteBranch: 'main', cloneUrl: 'https://gitlab.example/grp/paper.git' };
        await route.fulfill({ response: res, json: { ...(await res.json()), remote } });
      });
      await openProject(page, id);
      await phoneMore(page, 'more-branches', 'tap');
      await expect(page.getByTestId('branch-list')).toContainText('grp/paper');
      await clear(page, '[data-testid="branch-list"]');
    } finally {
      await cleanup(request, id);
    }
  });

  test('Home and its dialogs keep clear of the notch', async ({ page, request }) => {
    const id = await project(request, 'Notch Home', doc());
    try {
      await notch(page);
      await page.goto('/');
      await expect(page.locator('.sheet__link').first()).toBeVisible();
      await clear(page, '.home-bar__brand svg');
      await clear(page, '.home-bar__inner > button, .home-bar .split');
      await clear(page, '.sheet__stage');
      await page.locator('.home-bar .split__main').tap();
      await clear(page, '.modal--chooser');
    } finally {
      await cleanup(request, id);
    }
  });

  test.describe('on a first visit', () => {
    test.use({ storageState: { cookies: [], origins: [] } });

    test('the tour keeps clear of the notch: its offer, its cards on Home, its sheets in the editor', async ({ page, request }) => {
      const id = await project(request, 'Notch Tour', doc());
      try {
        await quiet(page, id);
        await notch(page);
        await page.goto('/');
        await clear(page, '.tour-offer');
        await page.getByTestId('tour-offer-start').tap();
        const card = page.getByTestId('tour-card');
        await clear(page, '.tour-card');
        await page.getByTestId('tour-next').tap();
        await expect(card).toHaveAttribute('data-stop', 'home-commands');
        await clear(page, '.tour-card');
        await page.getByTestId('tour-done').tap();
        await page.goto(`/p/${id}`);
        await expect(card).toHaveClass(/tour-card--sheet/);
        expect((await box(card)).left).toBe(0);
        await clear(page, '.tour-card__title, .tour-card__text');
        await clear(page, '.tour-card .btn', 9); // Skip tour hangs 9px left, so its label is on the text's edge
      } finally {
        await cleanup(request, id);
      }
    });
  });

  test('a failed typeset leaves the text its room, and the problems are one tap away', async ({ page, request }) => {
    const id = await project(request, 'Sideways Errors', BROKEN);
    try {
      await quiet(page, id);
      await openProject(page, id);
      const toggle = page.getByTestId('errors-toggle');
      await expect(toggle).toContainText('error', { timeout: 90_000 });
      const lines = () => page.evaluate(() => document.querySelector('.cm-scroller')!.getBoundingClientRect().height / parseFloat(getComputedStyle(document.querySelector('.cm-line')!).lineHeight));
      expect(await lines()).toBeGreaterThan(10);
      await expect(toggle).toBeInViewport({ ratio: 1 });
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');

      await toggle.tap();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.errors__row').first()).toBeInViewport();
      await toggle.tap();
      expect(await lines()).toBeGreaterThan(10);

      // upright there is room for both: the list a run opens is open
      await page.setViewportSize(PHONE);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('the problems on a phone held sideways', () => {
  test.use({ viewport: SIDEWAYS, hasTouch: true, isMobile: true });

  test('opened, the list stays open from run to run until the problems are gone', async ({ page, request }) => {
    const id = await project(request, 'Sideways Worklist', BROKEN);
    const put = async (content: string) => expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } })).ok()).toBe(true);
    const typeset = async () => {
      const done = page.waitForResponse((r) => r.request().method() === 'POST' && /\/compile(\?|$)/.test(r.url()), { timeout: 120_000 });
      await page.getByTestId('typeset-button').tap();
      await done;
    };
    try {
      await quiet(page, id);
      await openProject(page, id);
      const toggle = page.getByTestId('errors-toggle');
      await expect(toggle).toContainText('2 errors', { timeout: 90_000 });

      // opened while a typeset runs, it is still open when that one ends
      const run = await holdTypesets(page);
      await page.getByTestId('typeset-button').tap();
      await expect.poll(run.held).toBe(true);
      await toggle.tap();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const ended = page.waitForResponse((r) => r.request().method() === 'POST' && /\/compile(\?|$)/.test(r.url()), { timeout: 120_000 });
      run.release();
      await ended;
      await expect(page.getByTestId('typeset-stop')).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');

      // down the list: jump to an error, fix it, and the next one is on screen
      await page.locator('.errors__row').first().tap();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await put(doc(['\\undefinedtwo']));
      await expect(page.locator('.cm-content')).not.toContainText('undefinedone');
      await typeset();
      await expect(toggle).toContainText('1 error');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.locator('.errors__row').first()).toBeInViewport();

      // none left, and the next failure starts as its header again
      await put(doc());
      await expect(page.locator('.cm-content')).not.toContainText('undefinedtwo');
      await typeset();
      await expect(page.getByTestId('errors-panel')).toHaveCount(0);
      await put(BROKEN);
      await expect(page.locator('.cm-content')).toContainText('undefinedone');
      await typeset();
      await expect(toggle).toContainText('2 errors');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    } finally {
      await cleanup(request, id);
    }
  });

  test('Diagnose with AI opens its panel over the text', async ({ page, request }) => {
    const id = await project(request, 'Sideways Diagnosis', BROKEN);
    try {
      await page.route('**/api/projects/*/ai/fix', (route) => route.fulfill({ json: { explanation: 'Two commands are not defined.', fixes: [] } }));
      await quiet(page, id);
      await openProject(page, id);
      await expect(page.getByTestId('errors-toggle')).toContainText('error', { timeout: 90_000 });
      await page.getByTestId('problems-more').tap();
      await page.getByTestId('errors-action-aifix-diagnose').tap();
      await expect(page.getByTestId('sidebar')).toBeVisible();
      await expect(page.getByTestId('aifix-explanation')).toBeInViewport();
    } finally {
      await cleanup(request, id);
    }
  });
});

for (const [size, touch] of [[SIDEWAYS, true], [TABLETS[0], true], [{ width: 1440, height: 900 }, false]] as const) {
  test.describe(`many problems, ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size, hasTouch: touch, isMobile: touch });

    test('scroll in their list, never the page', async ({ page, request }) => {
      const many = Array.from({ length: 60 }, (_, i) => `Text \\undefined${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} here.`);
      const id = await project(request, `Many Problems ${size.width}`, doc(many));
      try {
        await quiet(page, id);
        await openProject(page, id);
        const toggle = page.getByTestId('errors-toggle');
        await expect(toggle).toContainText('error', { timeout: 90_000 });
        if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
        const list = page.getByTestId('errors-panel');
        await expect.poll(() => list.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(100);
        const pageScroll = () => page.evaluate(() => { window.scrollTo(0, 9999); return { over: document.documentElement.scrollHeight - document.documentElement.clientHeight, at: window.scrollY }; });
        expect(await pageScroll()).toEqual({ over: 0, at: 0 });
        await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
        expect(await pageScroll()).toEqual({ over: 0, at: 0 });
      } finally {
        await cleanup(request, id);
      }
    });
  });
}

for (const size of [PHONE, SIDEWAYS]) {
  test.describe(`a phone, ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('a sheet or dialog and a toast never cover each other', async ({ page, request }) => {
      const id = await project(request, `Toast Room ${size.width}`, doc());
      try {
        await openProject(page, id);
        const toast = page.locator('.toast').first(); // the offer to publish
        await expect(toast).toBeVisible({ timeout: 30_000 });
        await toast.dispatchEvent('pointerover'); // held, so it outlasts a slow run
        const apart = async (dialog: Locator) => {
          await expect(dialog).toBeVisible();
          await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
          await expect(async () => expect(meet(await box(toast), await box(dialog))).toBe(false)).toPass({ timeout: 3000 });
          expect((await box(dialog)).bottom).toBeLessThanOrEqual(size.height + 0.5);
          expect((await box(toast)).top).toBeGreaterThanOrEqual(0);
        };
        await page.getByTestId('toolbar-more').tap();
        await apart(page.locator('.modal:has([data-testid="toolbar-more-sheet"]), .modal[data-testid="toolbar-more-sheet"]').first());
        await page.getByTestId('more-settings').tap();
        const settings = page.locator('.modal--settings');
        await apart(settings);

        // the room stays while the dialog is open, so that nothing in it moves from under a finger
        const beside = await box(settings);
        await toast.dispatchEvent('pointerout');
        await expect(page.locator('.toast')).toHaveCount(0);
        await page.waitForTimeout(200);
        expect(await box(settings)).toEqual(beside);
        await page.keyboard.press('Escape');
        await expect(settings).toHaveCount(0);
        await page.waitForTimeout(400);
        await page.getByTestId('toolbar-more').tap();
        await page.getByTestId('more-settings').tap();
        await expect(settings).toBeVisible();
        await settings.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));
        const alone = await box(settings);
        expect(alone.bottom - alone.top).toBeGreaterThan(beside.bottom - beside.top);
      } finally {
        await cleanup(request, id);
      }
    });
  });
}

test.describe('several notices over a dialog on a low window', () => {
  test.use({ viewport: SIDEWAYS, hasTouch: true, isMobile: true });

  test('the dialog has most of its height back once they are all gone', async ({ page, request }) => {
    const id = await project(request, 'Toast Stack', doc());
    try {
      await quiet(page, id);
      await openProject(page, id);
      await expect(page.locator('.toast')).toHaveCount(0);
      await page.getByTestId('toolbar-more').tap();
      await page.getByTestId('more-settings').tap();
      const settings = page.locator('.modal--settings');
      await expect(settings).toBeVisible();
      // each its own words: the same notice twice shows once
      let failed = 0;
      await page.route(`**/api/projects/${id}`, (route) => (route.request().method() === 'PATCH'
        ? route.fulfill({ status: 500, json: { error: `the server did not answer in time (try ${++failed}). Check your connection, then try the same thing once more` } })
        : route.fallback()));
      for (const n of [1, 2, 3]) {
        await page.getByTestId('settings-engine').selectOption('xelatex');
        await expect(page.locator('.toast')).toHaveCount(n);
      }
      const under = await page.locator('.toasts').evaluate((el) => el.offsetHeight);
      expect(under, 'the notices take more than a quarter of the window').toBeGreaterThan(SIDEWAYS.height / 4);
      await expect.poll(async () => (await box(settings)).top).toBeGreaterThan(under);
      const beside = await box(settings);
      await expect(page.locator('.toast')).toHaveCount(0);
      await expect.poll(async () => (await box(settings)).top).toBeLessThanOrEqual(SIDEWAYS.height / 4 + 24);
      const after = await box(settings);
      expect(after.bottom - after.top).toBeGreaterThan(beside.bottom - beside.top);
    } finally { await cleanup(request, id); }
  });
});

for (const size of TABLETS) {
  test.describe(`a tablet, ${size.width} x ${size.height}`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('tabs, problems and the PDF header answer a finger, each on its own ground', async ({ page, request }) => {
      const id = await project(request, `Tablet Targets ${size.width}`, BROKEN);
      try {
        await quiet(page, id);
        await openProject(page, id);
        await expect(page.getByTestId('errors-toggle')).toContainText('error', { timeout: 90_000 });
        if (size.width < 1100) await page.getByTestId('sidebar-expand').tap();
        await page.getByTestId('dir-chapters').tap().catch(() => {});
        await page.getByTestId('file-chapters/results.tex').tap();
        await expect(page.getByTestId('file-tab')).toHaveCount(2);
        if (size.width < 1100) await page.getByTestId('sidebar-collapse').tap();
        for (const close of await page.getByTestId('file-tab-close').all()) {
          const t = await target(close);
          expect(t.w).toBeGreaterThanOrEqual(FINGER);
          expect(t.h).toBeGreaterThanOrEqual(FINGER);
          // the × took none of the name's target: a tap at the name's end is the name's
          const name = close.locator('xpath=preceding-sibling::button');
          expect(await name.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.right - 1, r.top + r.height / 2)); })).toBe(true);
        }

        const tall = async (l: Locator, what: string, w = FINGER) => {
          const t = await target(l);
          expect(t.h, `${what}: height`).toBeGreaterThanOrEqual(FINGER);
          expect(t.w, `${what}: width`).toBeGreaterThanOrEqual(w);
        };
        await tall(page.getByTestId('errors-toggle'), 'Problems');
        await tall(page.locator('.errors__row').first(), 'a problem');

        const alone = size.width < 1100;
        if (alone) { await page.getByTestId('toolbar-more').tap(); await page.getByTestId('more-layout-pdf').tap(); }
        await expect(page.locator('button.pdf-pages__label')).toBeVisible();
        await tall(page.getByTestId('pdf-status-log'), 'the status');
        await tall(page.locator('button.pdf-pages__label'), 'the page');
        // beside the text the header has no width to give its icons, only height
        for (const t of ['jump-to-source', 'pdf-dark-toggle', 'pdf-download']) await tall(page.getByTestId(t), t, alone ? FINGER : 24);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        const head = page.locator('.pdf-head');
        expect(await head.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      } finally {
        await cleanup(request, id);
      }
    });

    test('the starting points and the account panes answer a finger', async ({ page }) => {
      await page.route('**/api/auth/me', (r) => r.fulfill({ json: { authEnabled: true, passwordAuth: true, user: { id: 'u1', name: 'Ada', email: 'ada@example.org' }, providers: [], admin: false } }));
      await page.goto('/');
      await page.locator('.home-bar .split__main').tap();
      await expect(page.locator('.chooser__rail-item').first()).toBeVisible();
      expect((await target(page.locator('.chooser__rail-item').nth(1))).h).toBeGreaterThanOrEqual(FINGER);
      await page.keyboard.press('Escape');
      await page.locator('.home-avatar').tap();
      await page.getByTestId('user-name').tap();
      await expect(page.locator('.account-nav__item').first()).toBeVisible();
      expect((await target(page.locator('.account-nav__item').nth(1))).h).toBeGreaterThanOrEqual(FINGER);
    });
  });
}

test.describe('a desktop and a mouse, 1440 x 900', () => {
  test('the PDF status shows its whole focus ring and never half a word; Problems is a target like Outline', async ({ page, request }) => {
    const id = await project(request, 'Desktop Status', BROKEN);
    try {
      await quiet(page, id);
      await openProject(page, id);
      const toggle = page.getByTestId('errors-toggle');
      await expect(toggle).toContainText('error', { timeout: 90_000 });
      const log = page.getByTestId('pdf-status-log');
      const status = page.getByTestId('pdf-status');

      await page.keyboard.press('Shift'); // the keyboard is in use, so focus draws its ring
      await log.focus();
      const ring = await log.evaluate((el) => { const s = getComputedStyle(el); return s.outlineStyle === 'none' ? 0 : parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset); });
      expect(ring).toBe(4);
      const clip = await box(status), b = await box(log);
      expect(b.left - ring).toBeGreaterThanOrEqual(clip.left);
      expect(b.top - ring).toBeGreaterThanOrEqual(clip.top);
      expect(b.right + ring).toBeLessThanOrEqual(clip.right);
      expect(b.bottom + ring).toBeLessThanOrEqual(clip.bottom);

      // a selection lengthens the word count beside it: Auto is there whole, or not at all
      const auto = page.getByTestId('pdf-auto-on');
      const cut = async () => { const c = await box(status), a = await box(auto); return meet(a, c) && (a.right > c.right + 0.5 || a.bottom > c.bottom + 0.5); };
      expect(await cut()).toBe(false);
      await page.locator('.cm-line', { hasText: 'Line 1 is' }).click();
      await page.keyboard.press('Shift+End');
      await expect(page.getByTestId('word-count')).toContainText(' of ');
      expect(await cut()).toBe(false);

      const t = await box(toggle);
      expect(t.bottom - t.top).toBeGreaterThanOrEqual(24);
      const outline = page.locator('.outline__head');
      const fill = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
      await outline.hover();
      const hovered = await fill(outline);
      expect(hovered).not.toBe('rgba(0, 0, 0, 0)');
      await toggle.hover();
      expect(await fill(toggle)).toBe(hovered);
    } finally {
      await cleanup(request, id);
    }
  });
});
