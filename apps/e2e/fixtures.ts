import { test as base, expect, type Page } from '@playwright/test';

/**
 * The fonts Linux CI falls back to. E2E_LINUX_FONTS=1 forces them on every
 * page, so caret and click targets that depend on glyph metrics can be
 * checked on a Mac before CI does.
 */
export const LINUX_FONTS = `:root, :root[data-theme] {
  --font-serif: "DejaVu Serif", "Liberation Serif", serif !important;
  --font-ui: "DejaVu Sans", "Liberation Sans", sans-serif !important;
  --font-mono: "DejaVu Sans Mono", "Liberation Mono", monospace !important;
}`;

/** The onboarding tour, answered. Every config starts its contexts with it
 *  (storageState), so no spec but the tour's own meets the first-run offer;
 *  the tour's spec starts from empty storage instead.
 *  An aldine.* key also marks a browser that has used Aldine, which keeps the
 *  dark theme; empty storage follows the system, so every config sets
 *  colorScheme 'dark' as well: Playwright's own default is light. */
export const TOUR_SEEN = JSON.stringify({ version: 1, home: 'skipped', editor: 'skipped', at: '2026-01-01T00:00:00.000Z' });
export const tourSeen = (...urls: string[]) => ({
  cookies: [],
  origins: urls.map((u) => ({ origin: new URL(u).origin, localStorage: [{ name: 'aldine.tour', value: TOUR_SEEN }] })),
});

/** For a spec that works in the LaTeX source: someone who cannot edit would
 *  start on the PDF, or on the text in Visual, until they choose. */
export const choseSource = (page: Page) => page.addInitScript(() => {
  localStorage.setItem('aldine.layout', 'both');
  localStorage.setItem('aldine.editorMode', 'source');
});

/** Shared test base for the suites, so a page-wide setup has one place to go. */
export const test = process.env.E2E_LINUX_FONTS
  ? base.extend({
    context: async ({ context }, use) => {
      await context.addInitScript((css) => {
        document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, LINUX_FONTS);
      await use(context);
    },
  })
  : base;

export { expect };
