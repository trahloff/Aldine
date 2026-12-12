import { test, expect } from '../fixtures';
import { createProject, openProject, expectTypesetOk, cleanup } from './helpers';
import { BOTH_MIN_WIDTH, PHONE_MAX_WIDTH } from '../../apps/web/src/util/layout';

const WITH_BOOKMARKS = [
  '\\documentclass{article}',
  '\\usepackage[hidelinks]{hyperref}',
  '\\begin{document}',
  '\\section{First chapter}',
  'The first page.',
  '\\newpage',
  '\\section{Second chapter}',
  'The target page.',
  '\\subsection{Nested subsection}',
  'A nested bookmark.',
  '\\newpage',
  'The third page.',
  '\\end{document}',
  '',
].join('\n');

const WITHOUT_BOOKMARKS = [
  '\\documentclass{article}',
  '\\usepackage[hidelinks]{hyperref}',
  '\\begin{document}',
  'This document has no PDF bookmarks.',
  '\\end{document}',
  '',
].join('\n');

const NAVIGATION_VIEWPORTS = [
  { width: PHONE_MAX_WIDTH, closes: true, pdfControl: ['phone-show-pdf'] },
  // up to 900px the layout switch lives in the toolbar's "…" sheet
  { width: BOTH_MIN_WIDTH - 1, closes: true, pdfControl: ['toolbar-more', 'more-layout-pdf'] },
  { width: BOTH_MIN_WIDTH, closes: false, pdfControl: ['toolbar-more', 'more-layout-pdf'] },
] as const;

test.describe('PDF bookmarks', () => {
  test('shows the nested native outline and follows a bookmark', async ({ page, request }) => {
    test.setTimeout(240_000);
    const id = await createProject(request, 'PDF Bookmarks');
    try {
      await page.setViewportSize({ width: 1600, height: 850 });
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WITH_BOOKMARKS } });
      await openProject(page, id);
      await expectTypesetOk(page);
      await expect(page.locator('canvas.pdf-page')).toHaveCount(3);

      const toggle = page.getByTestId('pdf-outline-toggle');
      await expect(toggle).toBeVisible();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await toggle.click();

      const outline = page.getByTestId('pdf-outline');
      await expect(outline).toBeVisible();
      await expect(outline.getByRole('button', { name: 'Go to First chapter' })).toBeFocused();
      await expect(outline.getByTestId('pdf-outline-item').filter({ hasText: /Second chapter/ })).toHaveCount(1);
      await expect(outline.locator('ol ol')).toHaveCount(1);
      await expect(outline.getByTestId('pdf-outline-item').filter({ hasText: /Nested subsection/ })).toHaveCount(1);

      await page.keyboard.press('Escape');
      await expect(outline).toHaveCount(0);
      await expect(toggle).toBeFocused();
      await toggle.click();
      await outline.getByTestId('pdf-outline-item').filter({ hasText: /Second chapter/ }).click();
      await expect(page.getByTestId('pdf-page-indicator')).toHaveText('2 / 3');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');

      await page.keyboard.press('Escape');
      await expect(outline).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');

      await toggle.click();
      await expect(outline).toBeVisible();
      await page.getByTestId('pdf-outline-close').click();
      await expect(outline).toHaveCount(0);
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('keeps the panel open when typesetting replaces its bookmarks', async ({ page, request }) => {
    const id = await createProject(request, 'PDF Bookmark Refresh');
    try {
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WITH_BOOKMARKS } })).ok()).toBeTruthy();
      await openProject(page, id);
      await expectTypesetOk(page);
      const toggle = page.getByTestId('pdf-outline-toggle');
      await toggle.click();
      const outline = page.getByTestId('pdf-outline');
      const original = (await outline.elementHandle())!;
      const source = page.locator('.cm-content');
      await expect(page.getByTestId('pdf-auto-on')).toBeVisible();
      const replaceSource = async (text: string) => {
        await source.click();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.insertText(text);
      };
      await replaceSource(WITH_BOOKMARKS.replace('First chapter', 'Updated chapter'));
      await expect(outline.getByRole('button', { name: 'Go to Updated chapter' })).toBeVisible({ timeout: 60_000 });
      expect(await original.evaluate((el) => el.isConnected)).toBe(true);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await replaceSource(WITHOUT_BOOKMARKS);
      await expect(page.locator('canvas.pdf-page')).toHaveCount(1, { timeout: 60_000 });
      await expect(outline).toHaveCount(0);
      await expect(toggle).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test.describe('close after navigation', () => {
    for (const { width, closes, pdfControl } of NAVIGATION_VIEWPORTS) test(`${closes ? 'closes' : 'keeps'} the outline after following a bookmark at ${width} px`, async ({ page, request }) => {
      const id = await createProject(request, `PDF Bookmarks at ${width} px`);
      try {
        expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WITH_BOOKMARKS } })).ok()).toBeTruthy();
        await page.setViewportSize({ width, height: 800 });
        await openProject(page, id);
        for (const control of pdfControl) await page.getByTestId(control).click();
        await expectTypesetOk(page);
        const toggle = page.getByTestId('pdf-outline-toggle');
        await toggle.click();
        const outline = page.getByTestId('pdf-outline');
        await outline.getByRole('button', { name: 'Go to Second chapter' }).click();
        await expect(page.getByTestId('pdf-page-indicator')).toHaveText('2 / 3');
        await expect(toggle).toHaveAttribute('aria-expanded', String(!closes));
        if (closes) {
          await expect(outline).toHaveCount(0);
          await expect(toggle).toBeFocused();
        } else {
          await expect(outline).toBeVisible();
        }
      } finally { await cleanup(request, id); }
    });
  });

  test('does not offer an outline for a PDF without bookmarks', async ({ page, request }) => {
    test.setTimeout(240_000);
    const id = await createProject(request, 'PDF Without Bookmarks');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: WITHOUT_BOOKMARKS } });
      await openProject(page, id);
      await expectTypesetOk(page);
      await expect(page.locator('canvas.pdf-page')).toHaveCount(1);
      await expect(page.getByTestId('pdf-outline-toggle')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });
});
