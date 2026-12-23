import { test, expect } from '../fixtures';
import { createProject, openProject, expectTypesetOk, cleanup, openSidebarTab, typeset } from './helpers';

/** Small things a person reads: counts that agree, names that can be read in
 *  full, a Typeset that is offered only when there is something to typeset. */

type Req = import('@playwright/test').APIRequestContext;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';
const LONG = 'A project name long enough that the toolbar has to cut it off somewhere';
const put = async (request: Req, id: string, path: string, content: string) => {
  expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
};
const withoutAutoTypeset = (page: import('@playwright/test').Page) => page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));

test.describe('plain words and counts', () => {
  test('Home and the editor count the same errors for a run TeX gave up on', async ({ page, request }) => {
    const id = await createProject(request, 'Words Count');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\usepackage{nosuchpackagexyz}\n\\begin{document}\nHello.\n\\end{document}\n');
      await withoutAutoTypeset(page);
      await openProject(page, id);
      await typeset(page);
      await expect(page.getByTestId('pdf-status')).toHaveText('1 error', { timeout: 60_000 });
      await expect(page.getByTestId('problem-stopped')).toHaveText(/^TeX stopped at this error/);
      await page.goto('/');
      await expect(page.getByTestId(`compile-error-${id}`)).toHaveText(/^1 error\b/);
    } finally { await cleanup(request, id); }
  });

  test('without accounts the missing package says how to install it', async ({ page, request }) => {
    const id = await createProject(request, 'Words Package');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\usepackage{nosuchpackagexyz}\n\\begin{document}\nHello.\n\\end{document}\n');
      await withoutAutoTypeset(page);
      await openProject(page, id);
      await typeset(page);
      await expect(page.locator('.errors__hint').first()).toContainText('RUN tlmgr install nosuchpackagexyz', { timeout: 60_000 });
    } finally { await cleanup(request, id); }
  });

  test('a project without a .tex file says once that there is nothing to typeset, and asks the compiler nothing', async ({ page, request }) => {
    const res = await request.post('/api/projects', { data: { name: 'Words Empty', template: 'blank' } });
    const id = (await res.json()).id as string;
    try {
      let compiles = 0;
      page.on('request', (r) => { if (r.method() === 'POST' && /\/compile$/.test(r.url())) compiles++; });
      await page.goto(`/p/${id}`);
      await expect(page.getByTestId('empty-project')).toBeVisible();
      await expect(page.getByTestId('pdf-empty-no-tex')).toBeVisible();
      const button = page.getByTestId('typeset-button');
      await expect(button).toHaveAttribute('aria-disabled', 'true');
      await button.click({ force: true });
      await page.keyboard.press(`${MOD}+s`);
      await page.waitForTimeout(500);
      await expect(page.locator('.toast')).toHaveCount(0);
      await expect(page.getByTestId('pdf-empty-no-tex')).toBeVisible();
      await page.getByTestId('typeset-options').click();
      await expect(page.getByTestId('typeset-clean')).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Escape');
      // with the PDF pane away, the key says why nothing happens
      await page.getByTestId('layout-editor').click();
      await page.keyboard.press(`${MOD}+s`);
      await expect(page.locator('.toast')).toHaveText(/Nothing to typeset: create a \.tex file first/);
      expect(compiles).toBe(0);
      // the first .tex file brings it back
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n');
      await expect(button).not.toHaveAttribute('aria-disabled', 'true', { timeout: 20_000 });
      await page.getByTestId('layout-both').click();
      await button.click();
      await expectTypesetOk(page);
    } finally { await cleanup(request, id); }
  });

  test('a project name the toolbar cuts off is in its tooltip; one that fits has none', async ({ page, request }) => {
    const id = await createProject(request, LONG);
    const short = await createProject(request, 'Short');
    try {
      await openProject(page, id);
      await page.getByTestId('project-name').hover();
      await expect(page.getByTestId('tooltip')).toHaveText(LONG);
      await openProject(page, short);
      await page.getByTestId('project-name').hover();
      await page.waitForTimeout(900);
      await expect(page.getByTestId('tooltip').and(page.locator(':visible'))).toHaveCount(0);
    } finally { await cleanup(request, id); await cleanup(request, short); }
  });

  test('a long author name stays inside its comment card', async ({ page, request }) => {
    const id = await createProject(request, 'Words Author');
    try {
      await put(request, id, 'main.tex', '\\documentclass{article}\n\\begin{document}\nHello.\n\\end{document}\n');
      const c = await (await request.post(`/api/projects/${id}/comments`, { data: { branch: 'main', file: 'main.tex', anchor: { from: 0, to: 14, quote: '\\documentclass' }, body: 'Look here.', author: 'Maximilianakonstantinopolitanischewissenschaftlerin' } })).json();
      await openProject(page, id);
      await openSidebarTab(page, 'review');
      const card = page.getByTestId(`comment-${c.id}`);
      await expect(card).toContainText('wissenschaftlerin');
      const [outer, name] = await card.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.querySelector('.review__meta > span')!);
        return [el.getBoundingClientRect().right, range.getBoundingClientRect().right];
      });
      expect(name).toBeLessThanOrEqual(outer);
    } finally { await cleanup(request, id); }
  });

  test('Stop shows whole beside a long selection count', async ({ page, request }) => {
    const id = await createProject(request, 'Words Stop');
    try {
      await put(request, id, 'main.tex', `\\documentclass{article}\n\\begin{document}\n${'word '.repeat(12_345)}\n\\end{document}\n`);
      await withoutAutoTypeset(page);
      await openProject(page, id);
      await typeset(page);
      await expectTypesetOk(page);
      let release: () => void = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/projects/*/compile', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await held;
        await route.continue().catch(() => {});
      });
      await page.locator('.cm-content').click();
      await page.keyboard.press(`${MOD}+a`);
      await expect(page.getByTestId('word-count')).toContainText(' of ');
      await typeset(page);
      const stop = page.getByTestId('typeset-stop');
      await expect(stop).toBeVisible({ timeout: 5_000 });
      for (const width of [1440, 1280, 1100, 1024, 900, 890, 820]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(150);
        // each pixel of the button is drawn, and nothing in the row runs over it
        const cut = await stop.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const box = el.closest('[data-testid="pdf-status"]')!.getBoundingClientRect();
          return { over: Math.round(r.right - box.right), below: Math.round(r.bottom - box.bottom) };
        });
        expect(cut.over, `${width}px`).toBeLessThanOrEqual(0);
        expect(cut.below, `${width}px`).toBeLessThanOrEqual(0);
      }
      release();
    } finally { await cleanup(request, id); }
  });

  test('the word count stays where it is before, during and after a run with Stop', async ({ page, request }) => {
    const id = await createProject(request, 'Words Still');
    try {
      await put(request, id, 'main.tex', `\\documentclass{article}\n\\begin{document}\n${'word '.repeat(12_345)}\n\\end{document}\n`);
      await withoutAutoTypeset(page);
      await openProject(page, id);
      await typeset(page);
      await expectTypesetOk(page);
      expect(await page.locator('.pdf-head').evaluate((el) => el.clientWidth)).toBe(518);
      // Stop shows before the request is here to be held: the test lets go of it only once it is
      const requests: Array<() => void> = [];
      await page.route('**/api/projects/*/compile', async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        await new Promise<void>((r) => { requests.push(r); });
        await route.continue().catch(() => {});
      });
      const words = page.getByTestId('word-count');
      const stop = page.getByTestId('typeset-stop');
      const at = async () => (await words.boundingBox())!.x;
      for (const counted of [false, true]) {
        if (counted) {
          await page.locator('.cm-content').click();
          await page.keyboard.press(`${MOD}+a`);
          await expect(words).toContainText(' of ');
        }
        const before = await at();
        await typeset(page);
        await expect(stop).toBeVisible({ timeout: 5_000 });
        expect(await at(), counted ? 'selection counted' : 'no selection').toBeCloseTo(before, 0);
        await expect.poll(() => requests.length).toBe(1);
        requests.pop()!();
        await expect(stop).toHaveCount(0, { timeout: 60_000 });
        await expectTypesetOk(page);
        expect(await at()).toBeCloseTo(before, 0);
      }
    } finally { await cleanup(request, id); }
  });
});
