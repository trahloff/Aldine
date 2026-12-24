import { test, expect } from '../fixtures';
import AxeBuilder from '@axe-core/playwright';
import { createProject, createPaperProject, openProject, expectTypesetOk, cleanup, autoTypesetItem } from './helpers';

const DOC = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;

/** The PDF pane's header and its states: auto-typeset in the Typeset menu,
 *  a status that holds its place, the true zoom, the jump mark, the empty states. */
test.describe('PDF pane header and states', () => {
  test('Typeset as you type lives in the Typeset menu, and the status says Auto while it is on', async ({ page, request }) => {
    const id = await createProject(request, 'Header Auto');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Hello.') } });
      await openProject(page, id);
      await expectTypesetOk(page);
      const header = page.locator('.pane--preview > .pane__header');
      await expect(header.getByRole('switch')).toHaveCount(0);
      await expect(page.getByTestId('pdf-auto-on')).toHaveText('Auto');

      const item = await autoTypesetItem(page);
      await expect(item).toHaveAttribute('role', 'menuitemcheckbox');
      await expect(item).toHaveText(/Typeset as you type/);
      await expect(item).toHaveAttribute('aria-checked', 'true');
      await item.click();
      await expect(page.getByTestId('pdf-auto-on')).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => window.localStorage.getItem('aldine.autoTypeset'))).toBe('0');
      await expect(await autoTypesetItem(page)).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press('Escape');
    } finally { await cleanup(request, id); }
  });

  test('a running typeset keeps the status slot, so the word count does not move; the button keeps its label', async ({ page, request }) => {
    const id = await createProject(request, 'Header Slot');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Some words to count here.') } });
      await openProject(page, id);
      await expectTypesetOk(page);
      const words = page.getByTestId('word-count');
      const button = page.getByTestId('typeset-button');
      const at = async () => Math.round((await words.boundingBox())!.x);
      const x = await at();
      const width = Math.round((await button.boundingBox())!.width);

      let release: () => void = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/projects/*/compile', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await held;
        await route.continue().catch(() => {});
      });
      await expect(page.getByTestId('typeset-announce')).toHaveText('Typeset: the PDF is up to date');
      await button.click();
      await expect(page.getByTestId('pdf-status').locator('.pdf-status__spinner')).toBeVisible();
      // Auto stays until Stop takes its place, so a short run does not flicker
      await expect(page.getByTestId('pdf-auto-on').or(page.getByTestId('typeset-stop'))).toBeVisible();
      await expect(page.getByTestId('pdf-status')).not.toContainText('Typeset in');
      // a run someone asked for is read out again when it ends, even unchanged
      await expect(page.getByTestId('typeset-announce')).toHaveText('');
      expect(await at()).toBe(x);
      await expect(button).toHaveText('Typeset');
      expect(Math.round((await button.boundingBox())!.width)).toBe(width);
      release();
      await expectTypesetOk(page);
      expect(await at()).toBe(x);
      await expect(page.getByTestId('typeset-announce')).toHaveText('Typeset: the PDF is up to date');
    } finally { await cleanup(request, id); }
  });

  test('Auto shows during a run until Stop would replace it', async ({ page, request }) => {
    const id = await createProject(request, 'Header Auto Run');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Hello.') } });
      await openProject(page, id);
      await expectTypesetOk(page);
      let release: () => void = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/projects/*/compile', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await held;
        await route.continue().catch(() => {});
      });
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status').locator('.pdf-status__spinner')).toBeVisible();
      await expect(page.getByTestId('pdf-auto-on')).toBeVisible();
      await expect(page.getByTestId('typeset-stop')).toBeVisible({ timeout: 5_000 });
      await expect(page.getByTestId('pdf-auto-on')).toHaveCount(0);
      release();
      await expectTypesetOk(page);
      await expect(page.getByTestId('pdf-auto-on')).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  test('reopened with Auto off, the stored PDF is out of date and nothing is announced', async ({ page, request }) => {
    const id = await createProject(request, 'Header Reopen');
    try {
      await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Hello.') } });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expectTypesetOk(page);
      await expect(page.getByTestId('typeset-announce')).toHaveText('Typeset: the PDF is up to date');
      await page.reload();
      await expect(page.getByTestId('pdf-status')).toContainText('Out of date', { timeout: 30_000 });
      await expect(page.getByTestId('typeset-announce')).toHaveText('');
    } finally { await cleanup(request, id); }
  });

  test('a 1024 window offers only the sizes its pane can show', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Header Zoom Narrow');
    try {
      // with the margin on: pages that fill this pane are just wide enough to reach 200%
      await page.addInitScript(() => localStorage.setItem('aldine.pdfFrame', '1'));
      await page.setViewportSize({ width: 1024, height: 768 });
      await openProject(page, id);
      await expectTypesetOk(page);
      await page.getByTestId('zoom-menu').click();
      await expect(page.getByTestId('zoom-200')).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByTestId('zoom-150')).not.toHaveAttribute('aria-disabled', 'true');
      await page.getByTestId('zoom-200').click({ force: true });
      await expect(page.getByTestId('zoom-controls')).toHaveAttribute('data-zoom', '1');
    } finally { await cleanup(request, id); }
  });

  test('the zoom shows the true size and its menu fits the page or shows it at actual size', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Header Zoom');
    try {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openProject(page, id);
      await expectTypesetOk(page);
      const zoom = page.getByTestId('zoom-controls');
      const label = page.getByTestId('zoom-menu');
      await expect(zoom).toHaveAttribute('data-zoom', '1');
      await expect(label).toHaveText(/^\d+%$/);
      await expect(label).toHaveAccessibleName(/fit width/);

      await label.click();
      await page.getByTestId('zoom-actual').click();
      await expect(label).toHaveText('100%');
      // actual size: an A4 or Letter page at 96 CSS px to the inch
      // (the pages are laid out again after a zoom settles)
      const width = () => page.locator('canvas.pdf-page').first().evaluate((c) => c.getBoundingClientRect().width);
      await expect.poll(width).toBeGreaterThan(780);
      expect(await width()).toBeLessThan(830);

      await label.click();
      await page.getByTestId('zoom-fit-page').click();
      await expect.poll(async () => {
        const [p, v] = await Promise.all([
          page.locator('canvas.pdf-page').first().boundingBox(),
          page.getByTestId('pdf-pane').boundingBox(),
        ]);
        return !!p && !!v && p.height <= v.height;
      }).toBe(true);
      await label.click();
      await expect(page.getByTestId('zoom-fit-page')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('zoom-fit-width').click();
      await expect(zoom).toHaveAttribute('data-zoom', '1');

      // 200% in a pane this narrow is past the last step: + holds it, never shrinks it
      await label.click();
      await page.getByTestId('zoom-200').click();
      await expect(label).toHaveText('200%');
      const at200 = Number(await zoom.getAttribute('data-zoom'));
      expect(at200).toBeGreaterThan(3);
      await page.getByTestId('pdf-pane').focus();
      await page.keyboard.press('+');
      await page.waitForTimeout(200);
      expect(Number(await zoom.getAttribute('data-zoom'))).toBeGreaterThanOrEqual(at200);
      await expect(label).toHaveText('200%');
      await page.keyboard.press('0');
      await expect(zoom).toHaveAttribute('data-zoom', '1');

      // fit width stops at a reading measure: PDF alone at 1440 is not edge to edge
      await page.getByTestId('layout-pdf').click();
      await expect.poll(() => page.locator('canvas.pdf-page').first().evaluate((c) => Math.round(c.getBoundingClientRect().width))).toBeLessThanOrEqual(880);
    } finally { await cleanup(request, id); }
  });

  test('Jump to PDF marks the spot: a band over the text block, and a margin mark until the reader scrolls', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Header Jump');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await page.locator('.cm-content').click();
      for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowDown');
      await page.getByTestId('jump-to-pdf').click();
      const band = page.locator('.pdf-flash');
      await expect(band).toBeVisible({ timeout: 10_000 });
      const [b, p] = await Promise.all([band.boundingBox(), page.locator('canvas.pdf-page').first().boundingBox()]);
      // inset from the paper's edges, into the text block
      expect(b!.x).toBeGreaterThan(p!.x + 20);
      expect(b!.x + b!.width).toBeLessThan(p!.x + p!.width - 20);
      const mark = page.getByTestId('pdf-jump-mark');
      await expect(mark).toBeVisible();
      await expect(band).toHaveCount(0, { timeout: 5_000 });
      await expect(mark).toBeVisible();
      const pane = (await page.getByTestId('pdf-pane').boundingBox())!;
      await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
      await page.mouse.wheel(0, 200);
      await expect(mark).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('with reduced motion the jump band does not fade, and the margin mark stays', async ({ page, request }) => {
    const id = await createPaperProject(request, 'Header Jump Still');
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openProject(page, id);
      await expectTypesetOk(page);
      await page.locator('.cm-content').click();
      for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowDown');
      await page.getByTestId('jump-to-pdf').click();
      const band = page.locator('.pdf-flash');
      await expect(band).toBeVisible({ timeout: 10_000 });
      expect(await band.evaluate((el) => getComputedStyle(el).animationName)).toBe('none');
      await expect(page.getByTestId('pdf-jump-mark')).toBeVisible();
    } finally { await cleanup(request, id); }
  });

  test('errors without a line offer the log, in words that count them', async ({ page, request }) => {
    const id = await createProject(request, 'Header No Line');
    try {
      await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Hello.') } });
      await openProject(page, id);
      await page.route('**/api/projects/*/compile', (route) => route.request().method() !== 'POST' ? route.continue() : route.fulfill({ json: {
        ok: false, pdf: null, pdfUrl: null, log: 'TeX gave up somewhere', durationMs: 5, runId: Date.now(),
        errors: [{ type: 'error', message: 'Something went wrong with no line', line: null }],
      } }));
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-errors')).toHaveText('Typesetting stopped on 1 error');
      await expect(page.locator('.pdf-empty')).toContainText('It has no line in your files');
      await expect(page.getByTestId('pdf-first-error')).toHaveCount(0);
      await page.getByTestId('pdf-errors-log').click();
      await expect(page.getByTestId('log-view')).toContainText('TeX gave up somewhere');
      // the outcome is announced once, not the run
      await expect(page.getByTestId('typeset-announce')).toHaveText('Typesetting stopped on 1 error');
    } finally { await cleanup(request, id); }
  });

  test('without a PDF the pane says why and offers the next step; the PDF controls wait', async ({ page, request }) => {
    const id = await createProject(request, 'Header Empty');
    try {
      await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC('Hello.') } });
      await openProject(page, id);
      await expect(page.getByTestId('pdf-empty-idle')).toHaveText('No PDF yet');
      for (const t of ['jump-to-pdf', 'jump-to-source']) await expect(page.getByTestId(t)).toHaveAttribute('aria-disabled', 'true');
      // the source downloads without a PDF; the PDF item says what it waits for
      await page.getByTestId('pdf-download').click();
      await expect(page.getByTestId('pdf-download-menu').getByTestId('download-pdf')).toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByTestId('pdf-download-menu').getByTestId('download-zip')).not.toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('zoom-menu')).toBeDisabled();
      // the page's place is kept, so the jumps do not move when a PDF arrives
      await expect(page.getByTestId('pdf-page-none')).toBeVisible();
      for (const theme of ['light', 'dark']) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
        const axe = await new AxeBuilder({ page }).include('[data-testid="pdf-page-none"]').withRules(['color-contrast']).analyze();
        expect(axe.violations.map((v) => v.nodes.map((n) => n.failureSummary).join(' ')), theme).toEqual([]);
        expect(axe.passes.map((r) => r.id)).toContain('color-contrast');
      }
      const jumpX = Math.round((await page.getByTestId('jump-to-pdf').boundingBox())!.x);
      const wordsX = Math.round((await page.getByTestId('word-count').boundingBox())!.x);
      // a zoom key without a PDF says why too, once however often it is pressed
      await page.getByTestId('pdf-pane').focus();
      await page.keyboard.press('+');
      await page.keyboard.press('+');
      await expect(page.locator('.toast').filter({ hasText: 'There is no PDF yet: typeset first' })).toHaveCount(1);
      await expect(page.getByTestId('zoom-controls')).toHaveAttribute('data-zoom', '1');
      // a jump without a PDF says why and asks the server nothing
      let synctex = 0;
      page.on('request', (r) => { if (r.url().includes('/synctex')) synctex++; });
      await page.locator('.cm-content').click();
      await page.getByTestId('jump-to-pdf').click({ force: true });
      await expect(page.locator('.toast').filter({ hasText: 'There is no PDF yet: typeset first' })).toBeVisible();
      expect(synctex).toBe(0);
      await page.getByTestId('pdf-empty-typeset').click();
      await expectTypesetOk(page);
      await expect(page.getByTestId('jump-to-pdf')).not.toHaveAttribute('aria-disabled', 'true');
      await expect(page.getByTestId('zoom-menu')).toBeEnabled();
      expect(Math.round((await page.getByTestId('jump-to-pdf').boundingBox())!.x)).toBe(jumpX);
      // the status's place was held before the first result
      expect(Math.round((await page.getByTestId('word-count').boundingBox())!.x)).toBe(wordsX);
      await expect(page.getByTestId('typeset-announce')).toHaveText('Typeset: the PDF is up to date');
    } finally { await cleanup(request, id); }
  });
});
