import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';

/** The theme a browser gets before anyone chose one: new follows the system,
 *  returning keeps dark. Storage starts empty; the suites' own is "returning". */
test.use({ storageState: { cookies: [], origins: [] } });

/** Every theme the page wore since it began to load: a flash is a second one. */
async function recordThemes(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { themesSeen: string[] }).themesSeen = seen;
    new MutationObserver(() => {
      const t = document.documentElement?.dataset.theme;
      if (t && seen.at(-1) !== t) seen.push(t);
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-theme'] });
  });
}
const themesSeen = (page: Page) => page.evaluate(() => (window as unknown as { themesSeen: string[] }).themesSeen);
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('aldine.theme'));

async function open(page: Page, go: () => Promise<unknown>) {
  await go();
  await expect(page.getByTestId('new-project')).toBeVisible();
}

async function expectChecked(page: Page, choice: 'system' | 'light' | 'dark') {
  await page.getByTestId('home-more').click();
  await page.getByTestId('appearance').click();
  await expect(page.getByTestId(`appearance-${choice}`)).toHaveAttribute('aria-checked', 'true');
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a new browser on a ${scheme} system opens ${scheme}, on Match system, and stays there`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await recordThemes(page);
    await open(page, () => page.goto('/'));
    expect(await themesSeen(page)).toEqual([scheme]);
    expect(await stored(page)).toBe('system');

    // by the next visit the app has keys of its own; the answer stands
    await page.evaluate(() => localStorage.setItem('aldine.name', 'Writer 123'));
    await open(page, () => page.reload());
    expect(await themesSeen(page)).toEqual([scheme]);
    await expectChecked(page, 'system');
  });
}

test('a browser that used Aldine without choosing keeps dark on a light system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => { if (!localStorage.length) localStorage.setItem('aldine.name', 'Writer 123'); });
  await recordThemes(page);
  await open(page, () => page.goto('/'));
  expect(await themesSeen(page)).toEqual(['dark']);
  expect(await stored(page)).toBe('dark');
  await open(page, () => page.reload());
  expect(await themesSeen(page)).toEqual(['dark']);
  await expectChecked(page, 'dark');
});

test('an explicit choice wins over the system, and a later change of the system does not touch it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await recordThemes(page);
  await open(page, () => page.goto('/'));
  await expectChecked(page, 'system');
  await page.getByTestId('appearance-light').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await open(page, () => page.reload());
  expect(await themesSeen(page)).toEqual(['light']);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(() => page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
  expect(await themesSeen(page)).toEqual(['light']);
});

test('a new browser follows the system as it changes while Aldine is open', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await open(page, () => page.goto('/'));
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-theme', 'light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#1c1c1e');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('with storage blocked a browser follows the system', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }));
  await recordThemes(page);
  await open(page, () => page.goto('/'));
  expect(await themesSeen(page)).toEqual(['light']);
});
