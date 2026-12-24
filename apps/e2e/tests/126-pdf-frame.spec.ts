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

/** The spot in the middle of the pane: its page, and how far down that page it is. */
const middle = (page: Page) => page.getByTestId('pdf-pane').evaluate((pane) => {
  const box = pane.getBoundingClientRect(), y = box.top + pane.clientHeight / 2;
  const pages = [...pane.querySelectorAll('.pdf-page')].map((el) => el.getBoundingClientRect());
  const i = pages.findIndex((r) => r.top <= y && r.bottom >= y);
  return i < 0 ? -1 : i + 1 + (y - pages[i].top) / pages[i].height;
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

test('switching the margin keeps the place in a long PDF, and the pane shows its focus over the pages', async ({ page, request }) => {
  const id = await createProject(request, 'Pdf Frame Long');
  try {
    const body = Array.from({ length: 30 }, (_, i) => `Page ${i + 1}`).join('\\newpage\n');
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n` } });
    await openProject(page, id);
    await expectTypesetOk(page);
    await expect(page.locator('.pdf-page')).toHaveCount(30);
    await expect.poll(async () => (await margins(page)).left).toBe(0);
    await page.getByTestId('pdf-pane').evaluate((pane) => {
      const at = pane.querySelectorAll<HTMLElement>('.pdf-page')[24];
      pane.scrollTop = at.offsetTop + at.offsetHeight * 0.55 - pane.clientHeight / 2;
    });
    expect(await middle(page)).toBeCloseTo(25.55, 1);

    await page.getByTestId('project-settings-open').click();
    await page.getByTestId('settings-tab-editor').click();
    for (const left of [24, 0]) {
      await page.getByTestId('settings-pdf-frame').click();
      await expect.poll(async () => (await margins(page)).left).toBe(left);
      expect(Math.abs(await middle(page) - 25.55)).toBeLessThan(0.03);
    }
    await page.keyboard.press('Escape');

    await page.getByTestId('pdf-pane').focus();
    await page.keyboard.press('ArrowDown'); // a key press makes the focus visible
    const ring = () => page.locator('.pdf-view').evaluate((el) => getComputedStyle(el, '::after').borderTopWidth);
    await expect.poll(ring).toBe('2px');
  } finally {
    await cleanup(request, id);
  }
});
