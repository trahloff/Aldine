import crypto from 'node:crypto';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { cleanup, createPaperProject, createProject, openProject } from './helpers';

/**
 * The onboarding tour (onboarding-tour-ticket.md): offered on a first run,
 * never started on its own; skipped, dismissed for good or finished, it
 * stays away; it starts again from the palette, the … menu and Settings; it
 * works from the keyboard and on a phone; and its stops for the newer
 * project features show only where those are on.
 *
 * Every other spec starts with the tour answered (TOUR_SEEN in fixtures.ts);
 * the first-run tests here start from empty storage.
 */

const EMPTY = { cookies: [], origins: [] };
const HIDDEN = /^Tour hidden\. Press .+ and type “tour” to show it again\.$/;
const HIDDEN_PHONE = 'Tour hidden. Show it again from the … menu.';

/** Farther than this from its target, a card draws a line to it (place.ts FAR). */
const NEAR = 72;

/** What the card covers on a desktop (the ring, the open sidebar, the
 *  editor's text, the PDF's header, the toolbar or Home's bar, a toast), and how it
 *  reaches its target: within NEAR px, inside a large one, or by a line that
 *  starts on the ring and ends on the card. */
async function covers(page: Page): Promise<string[]> {
  return page.evaluate((near) => {
    const card = document.querySelector('[data-tour-card]')!.getBoundingClientRect();
    const ring = document.querySelector('[data-testid="tour-ring"]')!.getBoundingClientRect();
    const side = document.querySelector('[data-testid="sidebar"]')?.getBoundingClientRect();
    const ringInSidebar = !!side && side.width > 0 && ring.left < side.right && ring.right <= side.right + 12 && ring.top >= side.top - 12;
    const hit = (q: string) => {
      const el = document.querySelector(q);
      // a pane out of the layout keeps its width, unseen
      if (!el || el.closest('.pane--away')) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && card.left < r.right - 1 && r.left + 1 < card.right && card.top < r.bottom - 1 && r.top + 1 < card.bottom;
    };
    const big = ring.width * ring.height > innerWidth * innerHeight * 0.2;
    const gap = Math.hypot(Math.max(0, ring.left - card.right, card.left - ring.right), Math.max(0, ring.top - card.bottom, card.top - ring.bottom));
    const line = document.querySelector('[data-testid="tour-line"] polyline');
    const on = (x: number, y: number, b: DOMRect) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1;
    const pts = (line?.getAttribute('points') ?? '').split(' ').filter(Boolean).map((q) => q.split(',').map(Number));
    const joined = pts.length >= 2 && on(pts[0][0], pts[0][1], ring) && on(pts[pts.length - 1][0], pts[pts.length - 1][1], card);
    return [
      !big && hit('[data-testid="tour-ring"]') && 'target',
      // a stop that rings a sidebar tab is about what the sidebar shows
      ringInSidebar && hit('[data-testid="sidebar"]') && 'sidebar',
      !big && hit('.pane--editor .cm-scroller') && 'text',
      hit('[data-testid="preview"] > .pane__header') && 'PDF header',
      hit('header.toolbar') && 'toolbar',
      hit('[data-testid="home-bar"]') && 'Home bar',
      hit('.toasts .toast') && 'toast',
      !big && (line ? !joined && 'a line that misses' : gap > near && `${Math.round(gap)}px away without a line`),
    ].filter(Boolean) as string[];
  }, NEAR);
}

/** The id of stop `n`, once its card is on screen: until then the card before it stays. */
async function stopAt(page: Page, n: number): Promise<string> {
  await expect(page.getByTestId('tour-progress')).toHaveText(new RegExp(`^${n} of \\d+$`));
  await expect(page.getByTestId('tour-card')).toBeVisible();
  return (await page.getByTestId('tour-card').getAttribute('data-stop'))!;
}

/** Next until Done, collecting the stops shown from the current one (stop
 *  `from` + 1); checks the counter on each. */
async function walk(page: Page, from = 0, placed = false): Promise<string[]> {
  const card = page.getByTestId('tour-card');
  const ids: string[] = [];
  for (let k = 0; k < 20; k++) {
    const stop = await stopAt(page, from + k + 1);
    ids.push(stop);
    // the ring and card settle a frame after the stop changes
    if (placed) await expect.poll(async () => `${stop}: ${(await covers(page)).join(', ')}`).toBe(`${stop}: `);
    const done = page.getByTestId('tour-done');
    if (await done.isVisible()) { await done.click(); break; }
    await page.getByTestId('tour-next').click();
  }
  await expect(card).toHaveCount(0);
  return ids;
}

/** Every file of the project and a hash of its bytes. */
async function hashes(request: APIRequestContext, id: string): Promise<Record<string, string>> {
  const { files } = (await (await request.get(`/api/projects/${id}/files?branch=main`)).json()) as { files: { path: string; type: string }[] };
  const out: Record<string, string> = {};
  for (const f of files.filter((x) => x.type === 'file')) {
    const body = await (await request.get(`/api/projects/${id}/file?branch=main&path=${encodeURIComponent(f.path)}`)).body();
    out[f.path] = crypto.createHash('sha256').update(body).digest('hex');
  }
  return out;
}

async function paletteRun(page: Page, title: string) {
  await page.getByTestId('palette-open').click();
  // the palette keeps its last query: the title replaces it
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(title);
  await expect(page.getByRole('option', { name: new RegExp(title) }).first()).toBeVisible();
  await page.keyboard.press('Enter');
}

test.describe('first run', () => {
  test.use({ storageState: EMPTY });

  test('the offer on Home starts the Home part; the editor part follows in the next project; finished, it is not offered again and changed no file', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour first run');
    const before = await hashes(request, id);

    await page.goto('/');
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible();
    await expect(offer).toContainText('Take a 2-minute tour');
    // Home's offer says the tour has two parts, this page and the editor
    await expect(offer).toContainText('Two short parts: this page now, and the editor when you open a project');
    // an offer, not a dialog: nothing behind it is blocked and focus stays where it was
    await expect(offer).not.toHaveAttribute('role', 'dialog');
    await page.getByTestId('tour-offer-start').click();

    const card = page.getByTestId('tour-card');
    await expect(card).toHaveAttribute('data-stop', 'home-projects');
    await expect(card).toHaveAttribute('role', 'dialog');
    await expect(card).toHaveAttribute('aria-modal', 'false');
    await expect(page.getByTestId('tour-progress')).toHaveText('1 of 2');
    await expect(page.getByTestId('tour-title')).toBeFocused();
    await expect(page.getByTestId('tour-ring')).toBeVisible();
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    await expect(page.getByTestId('tour-text')).toContainText('The second part starts when you open a project.');
    await page.getByTestId('tour-done').click();
    await expect(card).toHaveCount(0);

    await openProject(page, id);
    // at 1440 the card covers neither what it explains nor the text, at any stop
    const ids = await walk(page, 0, true);
    expect(ids).toEqual(['files', 'mode', 'typeset', 'pdf', 'comments', 'references', 'share', 'history', 'settings']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aldine.tour') || 'null'))).toMatchObject({ version: 1, home: 'done', editor: 'done' });

    await page.reload();
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await page.goto('/');
    await expect(page.getByTestId('shelf')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await expect(page.getByTestId('tour-card')).toHaveCount(0);

    expect(await hashes(request, id)).toEqual(before);
  });

  test('Escape on a stop skips the tour; it is not offered again, and the palette starts it from the first stop', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('tour-offer-start').click();
    await page.getByTestId('tour-next').click();
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-stop', 'home-commands');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    await expect(page.getByText(HIDDEN)).toBeVisible();

    await page.reload();
    await expect(page.getByTestId('shelf')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);

    await paletteRun(page, 'Show the tour');
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-stop', 'home-projects');
    await expect(page.getByTestId('tour-progress')).toHaveText('1 of 2');
  });

  test('in a project the offer shows while the caret is in the text, steps aside for typing and never takes the focus', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour offer');
    await openProject(page, id);
    const text = page.locator('.cm-content');
    await expect(text).toBeFocused();
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible();
    await expect(text).toBeFocused();
    await page.keyboard.type('a');
    await expect(offer).toBeHidden();
    await expect(text).toBeFocused();
    // the editor handles these keys itself: they count as typing too
    for (const key of ['Backspace', 'Delete']) {
      await page.getByTestId('tab-search').click();
      // Search takes the focus a moment after its click: before that the key would go there
      await expect(page.getByTestId('search-input')).toBeFocused();
      await expect(offer).toBeVisible();
      await text.focus();
      await expect(offer).toBeVisible();
      await page.keyboard.press(key);
      await expect(offer, key).toBeHidden();
    }
  });

  test('at 820 the offer in a project is clear of the toast that offers to publish it', async ({ page, request }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const id = await createPaperProject(request, 'Tour offer toast');
    await openProject(page, id);
    await expect(page.getByTestId('tour-offer')).toBeVisible();
    await expect(page.getByTestId('remote-nudge-publish')).toBeVisible();
    await expect.poll(async () => {
      const offer = (await page.getByTestId('tour-offer').boundingBox())!;
      const toast = (await page.locator('.toasts .toast').first().boundingBox())!;
      return offer.y + offer.height <= toast.y;
    }).toBe(true);
    await page.getByTestId('tour-offer-dismiss').click();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
  });

  test('Not now dismisses the tour for good, on Home and in the editor', async ({ page, request }) => {
    const id = await createProject(request, 'Tour dismissed');
    await page.goto('/');
    await page.getByTestId('tour-offer-dismiss').click();
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await expect(page.getByText(HIDDEN)).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('aldine.tour') || 'null'))).toMatchObject({ home: 'skipped', editor: 'skipped' });

    await page.reload();
    await expect(page.getByTestId('shelf')).toBeVisible();
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await openProject(page, id);
    await page.waitForTimeout(800);
    await expect(page.getByTestId('tour-offer')).toHaveCount(0);
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
  });

  test('a phone at 390: the offer and the card are sheets, and the editor part has the phone stops', async ({ page, request }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const id = await createPaperProject(request, 'Tour phone');
    await page.goto('/');
    const offer = page.getByTestId('tour-offer');
    await expect(offer).toBeVisible();
    await expect(offer).toHaveClass(/tour-offer--sheet/);
    // the phone tour has no comments or History: the offer does not promise them
    await expect(offer).toContainText('your files, typesetting, the PDF');
    await expect(offer).not.toContainText('History');
    await page.getByTestId('tour-offer-start').click();
    const card = page.getByTestId('tour-card');
    await expect(card).toHaveClass(/tour-card--sheet/);
    // measured after the card's 4px rise-in has settled
    await expect.poll(async () => { const b = await card.boundingBox(); return b && [Math.round(b.width), Math.round(b.y + b.height)]; }).toEqual([390, 844]);
    for (const b of await card.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    await expect(page.getByTestId('tour-title')).toHaveText('The way back');
    await page.getByTestId('tour-done').click();

    await openProject(page, id);
    const ids: string[] = [];
    for (let k = 0; k < 8; k++) {
      const stop = await stopAt(page, k + 1);
      ids.push(stop);
      // the Editor/PDF switch is at the bottom: the sheet moves to the top
      // no keyboard shortcut on a touch screen
      if (stop === 'typeset') await expect(page.getByTestId('tour-text')).toContainText('Tap Typeset');
      if (stop === 'pdf') {
        await expect(card).toHaveClass(/tour-card--top/);
        await expect.poll(async () => Math.round((await card.boundingBox())?.y ?? -1)).toBe(0);
      }
      if (await page.getByTestId('tour-done').isVisible()) { await page.getByTestId('tour-done').click(); break; }
      await page.getByTestId('tour-next').click();
    }
    expect(ids).toEqual(['files', 'typeset', 'pdf', 'more']);
    expect(ids.length).toBeLessThanOrEqual(6);

    // hidden on a phone, it points at the … menu, not a palette the phone does not show
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
    await expect(card).toHaveAttribute('data-stop', 'files');
    await page.getByTestId('tour-skip').click();
    await expect(page.getByText(HIDDEN_PHONE)).toBeVisible();
  });
});

test.describe('started again', () => {
  test('from the … menu, Settings and the palette', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour restart');
    await openProject(page, id);
    await page.waitForTimeout(500);
    await expect(page.getByTestId('tour-card')).toHaveCount(0);

    // the … menu is in the toolbar of a compact window and a phone
    await page.setViewportSize({ width: 800, height: 900 });
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-stop', 'files');
    await page.getByTestId('tour-skip').click();
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.getByTestId('project-settings-open').click();
    await page.getByTestId('settings-tab-editor').click();
    await page.getByTestId('settings-tour').click();
    await expect(page.getByTestId('project-settings')).toHaveCount(0);
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-stop', 'files');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-card')).toHaveCount(0);

    await paletteRun(page, 'Show the tour');
    await expect(page.getByTestId('tour-card')).toHaveAttribute('data-stop', 'files');
    await expect(page.getByTestId('tour-progress')).toHaveText(/^1 of \d+$/);
  });

  test('keyboard only: focus on the title, Tab stays in the card, arrows step, F6 leaves and comes back, Escape ends and gives focus back', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour keyboard');
    await openProject(page, id);
    await page.keyboard.press('ControlOrMeta+k');
    await page.keyboard.type('Show the tour');
    await page.keyboard.press('Enter');

    const card = page.getByTestId('tour-card');
    const title = page.getByTestId('tour-title');
    await expect(card).toHaveAttribute('data-stop', 'files');
    await expect(title).toBeFocused();
    const total = Number((await page.getByTestId('tour-progress').textContent())!.split(' of ')[1]);
    await expect(page.getByTestId('tour-live')).toHaveText(`Step 1 of ${total}: Files`);
    // the target is described by the card's text while the stop is shown
    const textId = await page.getByTestId('tour-text').getAttribute('id');
    await expect(page.getByTestId('tab-files')).toHaveAttribute('aria-describedby', new RegExp(textId!.replace(/[:]/g, '\\:')));

    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tour-skip')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tour-next')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tour-skip')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('tour-next')).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await expect(card).toHaveAttribute('data-stop', 'mode');
    await expect(title).toBeFocused();
    await expect(page.getByTestId('tour-live')).toHaveText(`Step 2 of ${total}: Source and Visual`);
    await page.keyboard.press('ArrowLeft');
    await expect(card).toHaveAttribute('data-stop', 'files');
    await expect(page.getByTestId('tab-files')).toHaveAttribute('aria-describedby', /.+/);

    // Enter on Next
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('tour-next')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('data-stop', 'mode');
    await expect(title).toBeFocused();
    await expect(page.getByTestId('tab-files')).not.toHaveAttribute('aria-describedby', new RegExp(textId!.replace(/[:]/g, '\\:')));

    // F6 leaves the card for the panes, the card stays, and F6 comes back round to it
    await page.keyboard.press('F6');
    expect(await card.evaluate((el) => el.contains(document.activeElement))).toBe(false);
    await expect(card).toBeVisible();
    let back = false;
    for (let k = 0; k < 6 && !back; k++) {
      await page.keyboard.press('F6');
      back = await title.evaluate((el) => el === document.activeElement);
    }
    expect(back).toBe(true);

    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null)).toBe(true);
  });

  for (const [w, h] of [[1440, 900], [390, 844]]) {
    test(`at ${w}, a toast on screen when the tour starts waits for it to end, and never lands on the card`, async ({ page, request }) => {
      await page.setViewportSize({ width: w, height: h });
      const id = await createPaperProject(request, `Tour toast ${w}`);
      await openProject(page, id);
      // the first unlinked project opened in this browser nudges to publish it
      const nudge = page.getByTestId('remote-nudge-publish');
      await expect(nudge).toBeVisible();
      if (w > 640) await paletteRun(page, 'Show the tour');
      else {
        await page.getByTestId('toolbar-more').click();
        await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
      }
      const card = page.getByTestId('tour-card');
      for (let k = 0; k < 12; k++) {
        await stopAt(page, k + 1);
        const apart = await page.evaluate(() => {
          const c = document.querySelector('[data-tour-card]')!.getBoundingClientRect();
          return [...document.querySelectorAll('.toasts .toast')].every((t) => {
            const r = t.getBoundingClientRect();
            return c.right <= r.left || r.right <= c.left || c.bottom <= r.top || r.bottom <= c.top;
          });
        });
        expect(apart, `stop ${await card.getAttribute('data-stop')}`).toBe(true);
        await expect(nudge).toHaveCount(0);
        if (await page.getByTestId('tour-done').isVisible()) { await page.getByTestId('tour-done').click(); break; }
        await page.getByTestId('tour-next').click();
      }
      await expect(card).toHaveCount(0);
      // and it comes back once the tour is over
      await expect(nudge).toBeVisible();
    });
  }

  for (const [w, h] of [[1440, 900], [1024, 768]]) {
    test(`at ${w}, each card stays off its target, the text and the PDF's header, next to its target or joined to it by a line`, async ({ page, request }) => {
      await page.setViewportSize({ width: w, height: h });
      const id = await createPaperProject(request, `Tour placement ${w}`);
      await openProject(page, id);
      await paletteRun(page, 'Show the tour');
      const card = page.getByTestId('tour-card');
      const seen: string[] = [];
      for (let k = 0; k < 12; k++) {
        const stop = await stopAt(page, k + 1);
        seen.push(stop);
        await expect.poll(async () => `${stop}: ${(await covers(page)).join(', ')}`).toBe(`${stop}: `);
        // a toolbar button has room for its card right below the PDF's header: no line needed
        if (['typeset', 'share', 'settings'].includes(stop)) await expect(page.getByTestId('tour-line')).toHaveCount(0);
        // a sidebar tab's card is across the text from it: a line leads back
        if (stop === 'files') await expect(page.getByTestId('tour-line')).toBeVisible();
        // the title takes focus for a screen reader without drawing a box
        if (k === 0) expect(await page.getByTestId('tour-title').evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
        if (await page.getByTestId('tour-done').isVisible()) { await page.getByTestId('tour-done').click(); break; }
        await page.getByTestId('tour-next').click();
      }
      expect(seen).toEqual(expect.arrayContaining(['files', 'typeset', 'pdf', 'share', 'history', 'settings']));
      await expect(card).toHaveCount(0);
      await expect(page.getByTestId('tour-line')).toHaveCount(0);
    });
  }

  test('on Home with more projects than fit, the first card keeps off the bar and the edge of its ring, and stays put while the page scrolls', async ({ page, request }) => {
    const ids: string[] = [];
    for (let k = 0; k < 20; k++) ids.push(await createProject(request, `Tour shelf ${k + 1}`));
    try {
      for (const [w, h] of [[1440, 900], [1280, 720]]) {
        await page.setViewportSize({ width: w, height: h });
        await page.goto('/');
        await expect(page.getByTestId('shelf')).toBeVisible();
        await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(600);
        await paletteRun(page, 'Show the tour');
        const card = page.getByTestId('tour-card');
        await expect(card).toHaveAttribute('data-stop', 'home-projects');
        const at = () => card.evaluate((el) => { const m = new DOMMatrix(getComputedStyle(el).transform); return [m.e, m.f]; });
        /** On the ring's edge: neither inside the ring nor clear of it. */
        const straddles = () => page.evaluate(() => {
          const c = document.querySelector('[data-tour-card]')!.getBoundingClientRect();
          const r = document.querySelector('[data-testid="tour-ring"]')!.getBoundingClientRect();
          return c.left < r.right && r.left < c.right && c.top < r.bottom && r.top < c.bottom && !(c.left >= r.left && c.right <= r.right);
        });
        // the ring glides to its place
        await expect.poll(async () => [...await covers(page), await straddles() && 'ring edge'].filter(Boolean), `at ${w}`).toEqual([]);
        const spot = await at();
        await page.mouse.move(w - 20, h / 2);
        for (const dy of [120, 120, 200, 400, -300, -540]) {
          const y = await page.evaluate(() => scrollY);
          await page.mouse.wheel(0, dy);
          await expect.poll(() => page.evaluate(() => scrollY)).not.toBe(y);
          // two frames: one to measure, one to draw
          await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          expect(await at(), `at ${w}, scrolled by ${dy}`).toEqual(spot);
        }
        await page.getByTestId('tour-next').click();
        await expect(card).toHaveAttribute('data-stop', 'home-commands');
        await expect.poll(() => covers(page), `Commands at ${w}`).toEqual([]);
        await page.getByTestId('tour-done').click();
      }
    } finally {
      for (const id of ids) await cleanup(request, id);
    }
  });

  test('with a PDF pane narrower than the card, Typeset’s card is right under the button, not on the source', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour narrow PDF');
    await page.addInitScript(() => localStorage.setItem('aldine.pdfWidth', '280'));
    await openProject(page, id);
    await expect.poll(async () => Math.round((await page.getByTestId('preview').boundingBox())!.width)).toBe(280);
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await page.getByTestId('tour-next').click();
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'typeset');
    // as far right as the window lets it, under the PDF's header
    await expect.poll(async () => Math.round((await card.boundingBox())!.x)).toBe(1440 - 12 - 360);
    await expect.poll(async () => (await covers(page)).filter((c) => c !== 'text')).toEqual([]);
    // the PDF's own card is beside it: over the text, not the toolbar
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'pdf');
    await expect.poll(async () => (await covers(page)).filter((c) => c !== 'text')).toEqual([]);
  });

  test('dragging the divider between the text and the PDF moves the card with the PDF', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour divider');
    await openProject(page, id);
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await expect(card).toHaveAttribute('data-stop', 'files');
    const inset = async () => Math.round((await card.boundingBox())!.x - (await page.getByTestId('preview').boundingBox())!.x);
    await expect.poll(inset).toBe(12);
    const bar = (await page.getByTestId('pane-resizer').boundingBox())!;
    const x = bar.x + bar.width / 2;
    await page.mouse.move(x, 600);
    await page.mouse.down();
    for (const dx of [60, 110, -150]) {
      await page.mouse.move(x + dx, 600, { steps: 4 });
      await expect.poll(async () => Math.round((await page.getByTestId('preview').boundingBox())!.x - bar.x)).toBeGreaterThan(dx - 10);
      await expect.poll(inset, `dragged by ${dx}`).toBe(12);
    }
    await page.mouse.up();
    await expect.poll(() => covers(page)).toEqual([]);
  });

  test('at 820, where only the text shows, no card overlaps the toolbar or the sidebar it opened', async ({ page, request }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const id = await createPaperProject(request, 'Tour editor alone');
    await openProject(page, id);
    // the plugins' panels load after the text: without References there is a stop less
    await expect(page.getByTestId('tab-plugin:references')).toBeAttached();
    await expect(page.getByTestId('preview')).toBeHidden();
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
    const card = page.getByTestId('tour-card');
    const seen: string[] = [];
    for (let k = 0; k < 12; k++) {
      const stop = await stopAt(page, k + 1);
      seen.push(stop);
      // the menu's own words for what to choose
      if (stop === 'pdf') await expect(page.getByTestId('tour-text')).toContainText('“Editor and PDF” or “PDF only”');
      // the text is all there is beside the bars and the sidebar: the card goes on it
      await expect.poll(async () => `${stop}: ${(await covers(page)).filter((c) => c !== 'text').join(', ')}`).toBe(`${stop}: `);
      if (await page.getByTestId('tour-done').isVisible()) break;
      await page.getByTestId('tour-next').click();
    }
    // the PDF and Comments too: the offer promises them, and neither is on screen by itself here
    expect(seen).toEqual(['files', 'mode', 'typeset', 'pdf', 'comments', 'references', 'share', 'history', 'settings']);
  });

  test('a double-click on Next moves one stop and never reaches the page under the card', async ({ page, request }) => {
    const ids: string[] = [];
    for (let k = 0; k < 20; k++) ids.push(await createProject(request, `Tour double ${k + 1}`));
    try {
      await page.goto('/');
      await expect(page.getByTestId('shelf')).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeGreaterThan(600);
      const card = page.getByTestId('tour-card');
      const doubleClick = async (testId: string) => {
        // the card has glided to its place
        await page.waitForTimeout(400);
        const b = (await page.getByTestId(testId).boundingBox())!;
        // the presses that reach the page, wherever they land
        await page.evaluate(() => {
          const w = window as unknown as { pressed: string[] };
          w.pressed = [];
          for (const t of ['mousedown', 'click']) document.getElementById('root')!.addEventListener(t, () => w.pressed.push(t), true);
        });
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down({ clickCount: 1 });
        await page.mouse.up({ clickCount: 1 });
        await page.waitForTimeout(90);
        await page.mouse.down({ clickCount: 2 });
        await page.mouse.up({ clickCount: 2 });
        await page.waitForTimeout(600);
        expect(await page.evaluate(() => (window as unknown as { pressed?: string[] }).pressed), testId).toEqual([]);
        await expect(page).toHaveURL(/\/$/);
      };
      await paletteRun(page, 'Show the tour');
      await expect(card).toHaveAttribute('data-stop', 'home-projects');
      await doubleClick('tour-next');
      await expect(card).toHaveAttribute('data-stop', 'home-commands');
      await expect(card).toBeVisible();
      await doubleClick('tour-done');
      await expect(card).toHaveCount(0);
      // and a click there afterwards is the page's own again
      await page.getByTestId('palette-open').click();
      await expect(page.getByTestId('command-palette')).toBeVisible();
    } finally {
      for (const id of ids) await cleanup(request, id);
    }
  });

  test('a dialog hides the tour while it is open, and closing one and opening the next at once does not hide it for good', async ({ page, request }) => {
    const id = await createProject(request, 'Tour dialogs');
    await page.goto('/');
    await expect(page.getByTestId('shelf')).toBeVisible();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await expect(card).toBeVisible();
    await page.getByTestId('new-project').click();
    await expect(page.locator('.modal[role="dialog"]')).toBeVisible();
    await expect(card).toBeHidden();
    await expect(page.getByTestId('tour-ring')).toBeHidden();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await expect(card).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('command-palette')).toHaveCount(0);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-stop', 'home-projects');

    // the editor's dialogs are drawn inside the page too
    await openProject(page, id);
    await paletteRun(page, 'Show the tour');
    await expect(card).toHaveAttribute('data-stop', 'files');
    await page.getByTestId('share-project').click();
    await expect(page.getByTestId('share-done')).toBeVisible();
    await expect(card).toBeHidden();
    await page.getByTestId('share-done').click();
    await expect(card).toBeVisible();
    // opened from the keyboard on the card, the palette gives focus back to it
    await page.getByTestId('tour-title').focus();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(card).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('tour-title')).toBeFocused();
  });

  test('a window narrowed to a phone’s width keeps the tour on its stop, on Home and in a project', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour narrowed');
    await page.goto('/');
    await expect(page.getByTestId('shelf')).toBeVisible();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    const before = await page.evaluate(() => localStorage.getItem('aldine.tour'));
    await page.setViewportSize({ width: 600, height: 900 });
    await expect(page.getByTestId('tour-title')).toHaveText('The way back');
    // longer than a missing target is waited for
    await page.waitForTimeout(600);
    await expect(card).toBeVisible();
    await expect(card).toHaveClass(/tour-card--sheet/);
    expect(await page.evaluate(() => localStorage.getItem('aldine.tour'))).toBe(before);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByTestId('tour-title')).toHaveText('Commands');
    await page.waitForTimeout(600);
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    await page.getByTestId('tour-skip').click();

    await openProject(page, id);
    await paletteRun(page, 'Show the tour');
    for (const stop of ['files', 'mode', 'typeset']) {
      await expect(card).toHaveAttribute('data-stop', stop);
      if (stop !== 'typeset') await page.getByTestId('tour-next').click();
    }
    await page.setViewportSize({ width: 600, height: 900 });
    await expect(card).toHaveClass(/tour-card--sheet/);
    await expect(card).toHaveAttribute('data-stop', 'typeset');
    // the phone's own stops from here on
    await expect(page.getByTestId('tour-progress')).toHaveText('2 of 4');
    expect(await walk(page, 1)).toEqual(['typeset', 'pdf', 'more']);
  });

  test('a window narrowed from three panes to the text alone keeps the tour on its stop, and widened again too', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour narrowed to one pane');
    await openProject(page, id);
    await expect(page.getByTestId('tab-plugin:references')).toBeAttached();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    for (const [k, stop] of ['files', 'mode', 'typeset', 'pdf', 'comments', 'references', 'share', 'history', 'settings'].entries()) {
      expect(await stopAt(page, k + 1)).toBe(stop);
      for (const [width, height] of [[820, 1180], [1440, 900]]) {
        await page.setViewportSize({ width, height });
        // longer than a missing target is waited for
        await page.waitForTimeout(700);
        await expect(card).toBeVisible();
        expect(await card.getAttribute('data-stop'), `${stop} at ${width}`).toBe(stop);
      }
      await page.getByTestId(stop === 'settings' ? 'tour-done' : 'tour-next').click();
    }
    // the sidebar is as wide a window has it
    await expect(page.getByTestId('tab-files')).toBeVisible();
  });

  test('a sidebar tab chosen during the tour is the one that is there after it', async ({ page, request }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const id = await createPaperProject(request, 'Tour own tab');
    await openProject(page, id);
    await expect(page.getByTestId('tab-plugin:references')).toBeAttached();
    await page.getByTestId('toolbar-more').click();
    await page.getByTestId('toolbar-more-sheet').getByTestId('menu-tour').click();
    for (let k = 1; k < 5; k++) { await stopAt(page, k); await page.getByTestId('tour-next').click(); }
    expect(await stopAt(page, 5)).toBe('comments');
    await page.getByTestId('tab-search').click();
    await page.getByTestId('tour-next').click();
    expect(await stopAt(page, 6)).toBe('references');
    await expect(page.getByTestId('tab-plugin:references')).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('tour-title').focus();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('tour-card')).toHaveCount(0);
    await expect(page.getByTestId('tab-search')).toHaveAttribute('aria-selected', 'true');
  });

  test('the first card stays when the project list goes from empty to filled and back', async ({ page, request }) => {
    const id = await createProject(request, 'Tour first project');
    let empty = true;
    await page.route(/\/api\/projects(\?.*)?$/, async (route) => {
      if (route.request().method() !== 'GET') { await route.continue(); return; }
      const res = await route.fetch();
      const body = await res.json();
      await route.fulfill({ response: res, json: !empty ? body : Array.isArray(body) ? [] : { ...body, projects: [] } });
    });
    await page.goto('/');
    await expect(page.getByTestId('projects-empty')).toBeVisible();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await expect(page.getByTestId('tour-title')).toHaveText('Starting points');
    for (const [now, title] of [[false, 'Projects'], [true, 'Starting points']] as const) {
      empty = now;
      // coming back to the tab an hour later loads the list again
      await page.evaluate(() => { const at = Date.now() + 3_600_000; Date.now = () => at; document.dispatchEvent(new Event('visibilitychange')); });
      await expect(page.getByTestId('projects-empty')).toHaveCount(now ? 1 : 0);
      await page.waitForTimeout(600);
      await expect(card).toHaveAttribute('data-stop', 'home-projects');
      await expect(page.getByTestId('tour-title')).toHaveText(title);
    }
    await cleanup(request, id);
  });

  test('Back to a stop whose target is gone keeps the card on screen', async ({ page, request }) => {
    const id = await createProject(request, 'Tour gone');
    await page.goto('/');
    await expect(page.getByTestId('shelf')).toBeVisible();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await page.getByTestId('tour-next').click();
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    await page.addStyleTag({ content: '[data-testid="shelf"] { display: none !important; }' });
    await page.getByTestId('tour-back').click();
    await page.waitForTimeout(600);
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-stop', 'home-commands');
    // and it still works
    await page.getByTestId('tour-done').click();
    await expect(card).toHaveCount(0);
    await cleanup(request, id);
  });

  test('every press of an arrow key counts, however fast', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour fast keys');
    await openProject(page, id);
    // the plugins' panels load after the text: without References there is a stop less
    await expect(page.getByTestId('tab-plugin:references')).toBeAttached();
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    await expect(page.getByTestId('tour-title')).toBeFocused();
    for (let k = 0; k < 5; k++) await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('tour-progress')).toHaveText(/^6 of /);
    await expect(card).toHaveAttribute('data-stop', 'references');
    await expect(page.getByTestId('tour-title')).toBeFocused();
    for (let k = 0; k < 4; k++) await page.keyboard.press('ArrowLeft');
    await expect(page.getByTestId('tour-progress')).toHaveText(/^2 of /);
    await expect(page.getByTestId('tour-title')).toBeFocused();
  });

  test('the History and References stops show their own panel, and the person’s tab comes back', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Tour tabs');
    await openProject(page, id);
    // the plugins' panels load after the text: without References there is a stop less
    await expect(page.getByTestId('tab-plugin:references')).toBeAttached();
    await page.getByTestId('tab-search').click();
    const selected = page.locator('.sidebar__tabs [role="tab"][aria-selected="true"]');
    await expect(selected).toHaveAttribute('data-testid', 'tab-search');
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    const want: Record<string, string> = { files: 'tab-files', references: 'tab-plugin:references', history: 'tab-history' };
    for (const stop of ['files', 'mode', 'typeset', 'pdf', 'comments', 'references', 'share', 'history']) {
      await expect(card).toHaveAttribute('data-stop', stop);
      await expect(selected, stop).toHaveAttribute('data-testid', want[stop] ?? 'tab-search');
      if (stop !== 'history') await page.getByTestId('tour-next').click();
    }
    await page.keyboard.press('Escape');
    await expect(card).toHaveCount(0);
    await expect(selected).toHaveAttribute('data-testid', 'tab-search');
  });

  test('the newer features (project memory, the reference check, assistants) show only where those are on', async ({ page, request }) => {
    const plain = await createProject(request, 'Tour plain');
    await request.put(`/api/projects/${plain}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n' } });
    // a new project comes with a references.bib: without one there is nothing to check
    expect((await request.delete(`/api/projects/${plain}/file?branch=main&path=references.bib`)).ok()).toBeTruthy();
    await openProject(page, plain);
    await paletteRun(page, 'Show the tour');
    const plainIds = await walk(page);
    expect(plainIds).toEqual(['files', 'mode', 'typeset', 'pdf', 'comments', 'share', 'history', 'settings']);

    const memory = await createPaperProject(request, 'Tour memory');
    for (const f of ['FINDINGS.md', 'DECISIONS.md']) {
      await request.put(`/api/projects/${memory}/file`, { data: { branch: 'main', path: f, content: `# ${f}\n` } });
    }
    await openProject(page, memory);
    await paletteRun(page, 'Show the tour');
    const card = page.getByTestId('tour-card');
    // project memory is part of the Files stop where the files exist
    await expect(card).toHaveAttribute('data-stop', 'files');
    await expect(page.getByTestId('tour-title')).toHaveText('Files and project memory');
    await expect(page.getByTestId('tour-text')).toContainText('FINDINGS.md');
    const ids = await walk(page);
    expect(ids).toContain('references');
    expect(ids.length).toBeLessThanOrEqual(10);
    // the assistant connector is on here (ALDINE_MCP=1): it is part of History
    await paletteRun(page, 'Show the tour');
    for (let k = 0; k < ids.indexOf('history'); k++) { await stopAt(page, k + 1); await page.getByTestId('tour-next').click(); }
    await expect(card).toHaveAttribute('data-stop', 'history');
    await expect(page.getByTestId('tour-title')).toHaveText('History and assistants');
    await expect(page.getByTestId('tour-text')).toContainText('undo it');
    await expect(page.getByTestId('tour-text')).toContainText('Search');
  });
});
