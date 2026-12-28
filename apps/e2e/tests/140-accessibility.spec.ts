import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '../fixtures';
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
