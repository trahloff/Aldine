import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup, expectTypesetOk } from './helpers';

/** The first page's distance from the pane's edges, and the gap to the second page. */
const margins = (page: Page) => page.getByTestId('pdf-pane').evaluate((pane) => {
  const [first, second] = [...pane.querySelectorAll('.pdf-page')].map((el) => el.getBoundingClientRect());
  const box = pane.getBoundingClientRect();
  return {
    left: Math.round(first.left - box.left),
    right: Math.round(box.left + pane.clientWidth - first.right),
    top: Math.round(first.top - box.top + pane.scrollTop),
    gap: Math.round(second.top - first.bottom),
    sideways: pane.scrollWidth > pane.clientWidth,
  };
});

test('the PDF pages fill the pane, and the settings bring the margin back', async ({ page, request }) => {
  const id = await createProject(request, 'Pdf Frame');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nOne\\newpage Two\n\\end{document}\n' } });
    await openProject(page, id);
    await expectTypesetOk(page);
    await expect(page.locator('.pdf-page')).toHaveCount(2);
    const filled = { left: 0, right: 0, top: 0, gap: 8, sideways: false };
    const framed = { left: 24, right: 24, top: 24, gap: 16, sideways: false };
    await expect.poll(() => margins(page)).toEqual(filled);

    await page.getByTestId('project-settings-open').click();
    await page.getByTestId('settings-tab-editor').click();
    const toggle = page.getByTestId('settings-pdf-frame');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    // applies at once, behind the dialog
    await expect.poll(() => margins(page)).toEqual(framed);

    await page.reload();
    await expect(page.locator('.pdf-page')).toHaveCount(2, { timeout: 60_000 });
    await expect.poll(() => margins(page)).toEqual(framed);

    await page.getByTestId('project-settings-open').click();
    await page.getByTestId('settings-tab-editor').click();
    await page.getByTestId('settings-pdf-frame').click();
    await expect.poll(() => margins(page)).toEqual(filled);
  } finally {
    await cleanup(request, id);
  }
});
