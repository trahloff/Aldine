import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup, expectTypesetOk } from './helpers';

const pageFilter = (page: Page) => page.locator('.pdf-page').first().evaluate((el) => getComputedStyle(el).filter);

test('Dark pages inverts the preview, keeps the file and stays on after a reload (#436)', async ({ page, request }) => {
  const id = await createProject(request, 'Dark Pages');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nA page with \\emph{nothing} but text.\n\\end{document}\n' } });
    await openProject(page, id);
    await expectTypesetOk(page);
    await expect(page.locator('.pdf-page').first()).toBeVisible();
    const toggle = page.getByTestId('pdf-dark-toggle');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await pageFilter(page)).toBe('none');
    const downloaded = async () => {
      await page.getByTestId('pdf-download').click();
      const [file] = await Promise.all([page.waitForEvent('download'), page.getByTestId('pdf-download-menu').getByTestId('download-pdf').click()]);
      return file.url();
    };
    const href = await downloaded();

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('pdf-pane')).toHaveClass(/pdf-pane--dark/);
    expect(await pageFilter(page)).toBe('invert(0.88) hue-rotate(180deg)');
    expect(await page.evaluate(() => localStorage.getItem('aldine.pdfDarkPage'))).toBe('1');
    // the shadow sits on the wrapper, out of the filter's reach
    expect(await page.locator('.pdf-page').first().evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
    expect(await page.locator('.pdf-page-wrap').first().evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe('none');
    // a view setting: the download is the same file
    expect(await downloaded()).toBe(href);

    await page.reload();
    await expect(page.locator('.pdf-page').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('pdf-dark-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(await pageFilter(page)).toBe('invert(0.88) hue-rotate(180deg)');

    await page.getByTestId('pdf-dark-toggle').click();
    await expect(page.getByTestId('pdf-pane')).not.toHaveClass(/pdf-pane--dark/);
    expect(await pageFilter(page)).toBe('none');
    expect(await page.evaluate(() => localStorage.getItem('aldine.pdfDarkPage'))).toBe('0');
  } finally {
    await cleanup(request, id);
  }
});
