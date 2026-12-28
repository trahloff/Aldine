import AxeBuilder from '@axe-core/playwright';
import { choseSource, test, expect } from '../fixtures';
import { cleanup, createProject, openProject } from './helpers';

/**
 * What an accessibility test after WCAG 2.2 AA found in the web interface
 * (docs/university/accessibility.md), kept fixed.
 */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const found = async (axe: AxeBuilder) => (await axe.analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(', ')}`);

for (const theme of ['light', 'dark'] as const) {
  test(`the chosen row of the command palette has enough contrast, its key too, ${theme}`, async ({ page, request }) => {
    const id = await createProject(request, 'Contrast Paper');
    try {
      await page.addInitScript((t) => localStorage.setItem('aldine.theme', t), theme);
      await openProject(page, id);
      await page.keyboard.press('Control+k');
      await expect(page.locator('.palette__item--sel .palette__hint')).toBeVisible();
      expect(await found(new AxeBuilder({ page }).include('.palette').withTags(WCAG))).toEqual([]);
    } finally { await cleanup(request, id); }
  });
}

test('the project\'s name is the heading of its page, and both skip links lead to a pane', async ({ page, request }) => {
  const id = await createProject(request, 'Heading Paper');
  try {
    await openProject(page, id);
    const h1 = page.getByRole('heading', { level: 1 });
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText('Heading Paper');
    // still the field that renames the project
    await expect(h1.getByRole('textbox', { name: 'Project name' })).toBeVisible();
    for (const link of ['skip-to-editor', 'skip-to-pdf']) {
      const target = (await page.getByTestId(link).getAttribute('href'))!;
      await expect(page.locator(target)).toHaveCount(1);
    }
    expect(await found(new AxeBuilder({ page }).withRules(['page-has-heading-one', 'skip-link']))).toEqual([]);
  } finally { await cleanup(request, id); }
});

test('the page keeps one header and one footer while New project is open', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await expect(page.getByTestId('new-project-sheet')).toBeVisible();
  expect(await found(new AxeBuilder({ page }).withRules(['landmark-no-duplicate-banner', 'landmark-no-duplicate-contentinfo', 'landmark-unique']))).toEqual([]);
});

test('at 400 % zoom the text keeps room beside an open Problems list, and nothing scrolls sideways', async ({ page, request }) => {
  const id = await createProject(request, 'Zoomed Paper');
  try {
    const lines = Array.from({ length: 30 }, (_, i) => `Line ${i}.`).join('\n\n');
    const res = await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: `\\documentclass{article}\n\\begin{document}\n\\nosuchcommand\n\n\\norsuchone\n\n\\northisone\n${lines}\n\\end{document}\n` } });
    expect(res.ok()).toBeTruthy();
    await choseSource(page);
    await page.addInitScript(() => localStorage.setItem('aldine.problemsOpen', '1'));
    await openProject(page, id);
    await page.getByTestId('typeset-button').click();
    await expect(page.locator('canvas.pdf-page').first()).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId('errors-panel')).toBeVisible();
    // 1280 by 1024 pixels at 400 %
    await page.setViewportSize({ width: 320, height: 256 });
    await expect(page.getByTestId('phone-bar')).toBeVisible();
    await expect(page.getByTestId('errors-panel').locator('.errors__toggle')).toHaveAttribute('aria-expanded', 'true');
    const text = page.getByTestId('code-pane');
    // the size it settles on: the layout of the wide window is still there for a moment
    const height = async () => (await text.boundingBox())?.height ?? 0;
    await expect.poll(async () => { const h = await height(); await page.waitForTimeout(400); return h === await height() ? h : -1; }).toBeGreaterThanOrEqual(0);
    expect(await height()).toBeGreaterThanOrEqual(70);
    await page.locator('.cm-content').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.type('Typed at the end');
    // what is typed is in view
    const caret = await page.evaluate(() => { const r = getSelection()!.getRangeAt(0).getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
    expect(caret.top).toBeGreaterThanOrEqual(0);
    expect(caret.bottom).toBeLessThanOrEqual(256);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  } finally { await cleanup(request, id); }
});
