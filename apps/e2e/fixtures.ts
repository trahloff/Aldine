import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';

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

/** The server says its compiler makes accessible PDFs with these engines (null: with none), whatever
 *  the one under test can do: a compiler outside the image makes none, and the app then offers none. */
export const makesAccessible = (on: Page | BrowserContext, engines: Record<'pdf' | 'lualatex' | 'xelatex', boolean> | null = { pdf: true, lualatex: true, xelatex: true }) =>
  on.route('**/api/auth/me', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), accessible: engines } });
  });

/** What browsers reported as blocked, or as breaking a policy that is only reported, since the running test began. */
const blocked: string[] = [];
const watched = new WeakSet<BrowserContext>();
async function watchPolicy(context: BrowserContext): Promise<void> {
  if (watched.has(context)) return;
  watched.add(context);
  // a try that the page catches (is eval allowed here?) reaches only Firefox's console: the event names it everywhere
  await context.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => console.error(`Content-Security-Policy event: ${e.effectiveDirective} ${e.blockedURI}`)));
  context.on('console', (m) => {
    // a policy that is only reported says so at level info
    if (!/content[- ]security[- ]policy/i.test(m.text()) || (m.type() !== 'error' && !/report-only/i.test(m.text()))) return;
    // Firefox asks for an icon of its own accord
    if (/\/favicon\.ico\b/.test(m.text())) return;
    // A project file or a logo opened as a page of its own is held by a policy meant to stop it (RAW_FILE_CSP).
    const url = m.page()?.url() ?? '';
    if (!/\/api\//.test(new URL(url || 'about:blank').pathname)) blocked.push(`${m.text().slice(0, 300)} (${url})`);
  });
}

/** Takes what was blocked so far off the list, for a spec that tries on purpose. */
export const takeBlocked = (): string[] => blocked.splice(0);

/**
 * Shared test base for the suites, so a page-wide setup has one place to go.
 * Every context, the ones a spec makes itself too, is watched: a page of the
 * app that breaks its own Content-Security-Policy (apps/server/src/csp.ts)
 * fails the test, whatever else it checked.
 */
export const test = base.extend<{ policyHolds: void }, { watchedBrowser: void }>({
  watchedBrowser: [async ({ browser }, use) => {
    const make = browser.newContext.bind(browser);
    browser.newContext = async (...args) => { const c = await make(...args); await watchPolicy(c); return c; };
    await use();
  }, { scope: 'worker', auto: true }],
  policyHolds: [async ({ watchedBrowser: _w }, use) => {
    blocked.length = 0;
    await use();
    expect(blocked, 'blocked by the page\u2019s own Content-Security-Policy').toEqual([]);
  }, { auto: true }],
  context: async ({ context }, use) => {
    await watchPolicy(context);
    if (process.env.E2E_LINUX_FONTS) {
      await context.addInitScript((css) => {
        document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); });
      }, LINUX_FONTS);
    }
    await use(context);
  },
});

export { expect };
