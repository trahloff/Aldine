import { test, expect } from '../fixtures';
import AxeBuilder from '@axe-core/playwright';
import { createProject, openProject, cleanup } from './helpers';

const LONG = Array.from({ length: 300 }, (_, i) => `Line ${i + 1} of the long chapter.`).join('\n') + '\n    \\item PEER-END-MARK, indented, so the line carries a hanging indent';

test.describe('file tabs', () => {
  test('opened files become tabs that switch, close, and come back after a reload', async ({ page, request }) => {
    const id = await createProject(request, 'Tabs');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'methods.tex', content: 'METHODS-FILE text.\n' } });
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'results.tex', content: 'RESULTS-FILE text.\n' } });
      await openProject(page, id);
      // the strip is the editor's header with one file too, so a second one moves nothing
      await expect(page.getByTestId('file-tab')).toHaveCount(1);
      const code = async () => (await page.locator('.cm-content').boundingBox())!.y;
      await expect(page.locator('.cm-content')).toBeVisible();
      const top = await code();

      await page.getByTestId('file-methods.tex').click();
      await expect(page.locator('.cm-content')).toContainText('METHODS-FILE');
      await page.getByTestId('file-results.tex').click();
      await expect(page.locator('.cm-content')).toContainText('RESULTS-FILE');
      const tabs = page.getByTestId('file-tab');
      await expect(tabs).toHaveCount(3);
      await expect(page.locator('[data-testid="file-tab"][data-active="true"]')).toHaveAttribute('data-path', 'results.tex');

      expect(await code(), 'opening files moves no code').toBe(top);
      // one rule across the window: the sidebar's tabs, the editor's and the preview's headers end on one line
      const bottom = async (sel: string) => { const b = (await page.locator(sel).boundingBox())!; return b.y + b.height; };
      const band = await bottom('.pane--editor > .editor-head');
      expect(band, 'the tab strip ends where the preview header does').toBeCloseTo(await bottom('.pane--preview > .pane__header'), 0);
      expect(band, 'and where the sidebar\'s tabs do').toBeCloseTo(await bottom('.sidebar__tabs'), 0);
      expect((await page.getByTestId('file-tabs').boundingBox())!.height).toBeGreaterThanOrEqual(33);

      await tabs.filter({ hasText: 'methods.tex' }).getByTestId('file-tab-name').click();
      await expect(page.getByTestId('active-file')).toHaveText('methods.tex');
      await expect(page.locator('.cm-content')).toContainText('METHODS-FILE');

      // closing the open tab shows its right neighbour
      await tabs.filter({ hasText: 'methods.tex' }).getByTestId('file-tab-close').click();
      await expect(page.getByTestId('active-file')).toHaveText('results.tex');
      await expect(tabs).toHaveCount(2);

      await page.reload();
      await expect(page.getByTestId('active-file')).toHaveText('results.tex');
      await expect(tabs).toHaveCount(2);
      await expect(page.locator('[data-testid="file-tab"][data-path="methods.tex"]')).toHaveCount(0);

      await tabs.filter({ hasText: 'results.tex' }).getByTestId('file-tab-close').click();
      await expect(tabs).toHaveCount(1);
      await tabs.getByTestId('file-tab-close').click();
      await expect(tabs).toHaveCount(0);
      await expect(page.getByTestId('active-file')).toHaveCount(0);
      // the header stays, so the band is unbroken with no file open
      await expect(page.locator('.pane--editor > .editor-head')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('file tabs, crowded', () => {
  test('a long name fits its tab, many tabs narrow first, and the strip is one Tab stop', async ({ page, request }) => {
    const id = await createProject(request, 'Tabs Crowded');
    const long = 'chapters/appendix/a_really_quite_long_file_name_for_the_supplementary_material.tex';
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: long, content: 'LONG text.\n' } });
      for (const n of ['one', 'two', 'three', 'four', 'five']) await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: `${n}.tex`, content: `${n}\n` } });
      await page.setViewportSize({ width: 1024, height: 768 });
      // up to 1100px the sidebar starts folded; the files are opened from it
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarHidden', '0'));
      await openProject(page, id);
      await page.goto(`/p/${id}?file=${encodeURIComponent(long)}`);
      await expect(page.getByTestId('active-file')).toHaveText(long);
      // the long tab stays inside its own box: the name is cut, not drawn over its ×
      const tab = page.locator(`[data-testid="file-tab"][data-path="${long}"]`);
      const fits = await tab.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [...el.querySelectorAll('.file-tab__dir, .file-tab__base, .file-tab__close')].every((c) => { const b = c.getBoundingClientRect(); return b.left >= r.left - 0.5 && b.right <= r.right + 0.5; });
      });
      expect(fits).toBe(true);
      expect((await tab.boundingBox())!.width).toBeLessThanOrEqual(260.5);
      for (const n of ['one', 'two', 'three', 'four', 'five']) {
        await page.getByTestId(`file-${n}.tex`).click();
        await expect(page.getByTestId('active-file')).toHaveText(`${n}.tex`);
      }
      // crowded, the tabs narrow before the strip scrolls, and the open one is in view
      const strip = page.getByTestId('file-tabs');
      await expect.poll(async () => {
        const open = (await page.locator('[data-testid="file-tab"][data-active="true"]').boundingBox())!;
        const box = (await strip.boundingBox())!;
        return open.x + open.width - (box.x + box.width);
      }).toBeLessThanOrEqual(0.5);
      expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
      await expect(strip).toHaveClass(/file-tabs--fade-start/);

      // the tablist holds the tabs and nothing else; each × is a button beside it
      const axe = await new AxeBuilder({ page }).include('[data-testid="file-tabs"]').withRules(['aria-required-children', 'aria-required-parent']).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([]);
      expect(await strip.getByRole('tablist', { name: 'Open files' }).evaluate((el) => el.getAttribute('aria-owns')!.split(' ').map((id) => document.getElementById(id)?.title)))
        .toEqual(await strip.getByRole('tab').evaluateAll((els) => els.map((el) => el.title)));
      // and comes first, or a screen reader meets every × before the tabs
      expect(await strip.evaluate((el) => el.firstElementChild?.getAttribute('role'))).toBe('tablist');
      await expect(strip.getByRole('button', { name: /^Close / })).toHaveCount(await strip.getByRole('tab').count());

      // one Tab stop: the arrows move, Enter opens, Delete closes
      const tabs = strip.getByRole('tab');
      await expect(strip.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
      await strip.locator('[role="tab"][aria-selected="true"]').focus();
      await page.keyboard.press('Home');
      await expect(tabs.first()).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(tabs.nth(1)).toBeFocused();
      const second = await tabs.nth(1).getAttribute('title');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('active-file')).toHaveText(second!);
      const count = await tabs.count();
      await page.keyboard.press('Delete');
      await expect(tabs).toHaveCount(count - 1);
      await expect(strip.locator('[role="tab"]:focus')).toHaveCount(1);
      await expect(page.getByTestId('file-tab-close').first()).toHaveAttribute('tabindex', '-1');
    } finally {
      await cleanup(request, id);
    }
  });
});

test.describe('collaborator cursors', () => {
  test('clicking a collaborator scrolls to their cursor, in their file; the name label fits its text', async ({ browser, request }) => {
    const id = await createProject(request, 'Peer Jump');
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'long.tex', content: LONG } });
      const a = await ctxA.newPage();
      const b = await ctxB.newPage();
      await a.addInitScript(() => { localStorage.setItem('aldine.name', 'Ada'); localStorage.setItem('aldine.color', '#e8554d'); });
      await b.addInitScript(() => { localStorage.setItem('aldine.name', 'Bob Wide-Name Baker'); localStorage.setItem('aldine.color', '#2e933c'); });
      await openProject(a, id);
      await openProject(b, id);
      await b.getByTestId('file-long.tex').click();
      await expect(b.locator('.cm-content')).toContainText('Line 1 of');
      await b.locator('.cm-content').click();
      await b.keyboard.press('ControlOrMeta+End');

      const bob = a.getByTestId('presence').locator('[data-name="Bob Wide-Name Baker"]');
      await expect(bob).toHaveAttribute('data-file', 'long.tex');
      await bob.click();
      await expect(a.getByTestId('active-file')).toHaveText('long.tex');
      const label = a.locator('.cm-ySelectionInfo', { hasText: 'Bob Wide-Name Baker' });
      await expect(label).toBeInViewport({ timeout: 10_000 });
      await expect(a.locator('.cm-line', { hasText: 'PEER-END-MARK' })).toBeInViewport();

      // On an indented line the name starts inside its own background.
      const [box, text] = await label.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return [el.getBoundingClientRect().left, r.getBoundingClientRect().left];
      });
      expect(text).toBeGreaterThanOrEqual(box);

      // the name reads on every colour a person can have (PRESENCE_PALETTE), in both themes
      for (const theme of ['light', 'dark']) {
        const low = await label.evaluate((el, t) => {
          document.documentElement.dataset.theme = t;
          const caret = el.parentElement!;
          const own = caret.getAttribute('style')!;
          const lum = (rgb: string) => {
            const [r, g, b] = rgb.match(/[\d.]+/g)!.map((v) => Number(v) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
          };
          const bad: string[] = [];
          for (const color of ['#e8554d', '#f0a202', '#2e933c', '#3b6dea', '#d63384', '#0aa2c0', '#a78bfa']) {
            caret.setAttribute('style', `background-color: ${color}; border-color: ${color}`);
            const cs = getComputedStyle(el);
            const [a, b] = [lum(cs.color), lum(cs.backgroundColor)].sort((m, n) => n - m);
            const ratio = (a + 0.05) / (b + 0.05);
            if (ratio < 4.5) bad.push(`${color}: ${ratio.toFixed(2)}`);
          }
          caret.setAttribute('style', own);
          return bad;
        }, theme);
        expect(low, theme).toEqual([]);
      }

      // back at the top, the same click (now in this file) scrolls down again
      await a.locator('.cm-content').click();
      await a.keyboard.press('ControlOrMeta+Home');
      await expect(label).not.toBeInViewport();
      await bob.click();
      await expect(label).toBeInViewport({ timeout: 5_000 });
    } finally {
      await ctxA.close();
      await ctxB.close();
      await cleanup(request, id);
    }
  });
});
