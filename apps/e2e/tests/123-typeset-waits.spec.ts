import * as Y from 'yjs';
import { HocuspocusProvider } from '@hocuspocus/provider';
import { test, expect } from '../fixtures';
import { createProject, openProject, expectTypesetOk, cleanup, typeset } from './helpers';

/**
 * A typeset that waits for a pull says so instead of "Typesetting…", at every
 * width, with Stop in reach. The pull is over in milliseconds here, so the
 * test holds the request and sets the signal the server sets
 * (compile-stop.test.mjs covers that side).
 */
test('a typeset waiting for new commits says so and can be stopped', async ({ page, request, baseURL }) => {
  const id = await createProject(request, 'Waits');
  const document = new Y.Doc();
  const signal = new HocuspocusProvider({ url: `${baseURL!.replace(/^http/, 'ws')}/collab`, name: `${id}::main::.aldine/files-signal`, document, token: 'aldine-session' });
  try {
    const content = `\\documentclass{article}\n\\begin{document}\n${'word '.repeat(12_345)}\n\\end{document}\n`;
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } })).ok()).toBeTruthy();
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
    await openProject(page, id);
    await typeset(page);
    await expectTypesetOk(page);
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route('**/api/projects/*/compile', async (route) => {
      await held;
      await route.fulfill({ json: { ok: false, stopped: true, rootFile: 'main.tex', pdf: null, pdfUrl: null, log: '', errors: [], durationMs: 0, runId: Date.now() } });
    });
    let stops = 0;
    await page.route('**/api/projects/*/compile/stop', async (route) => { stops += 1; release(); await route.fulfill({ json: { ok: true } }); });

    await typeset(page);
    const status = page.getByTestId('pdf-status');
    await expect(status).toContainText('Typesetting…');
    document.getMap<number>('signal').set('w', Date.now());
    const waiting = page.getByTestId('pdf-waiting');
    await expect(waiting).toHaveText('Waiting for new commits before typesetting…');
    await expect(status).not.toContainText('Typesetting…');
    const stop = page.getByTestId('typeset-stop');
    await expect(stop).toBeVisible({ timeout: 5_000 });
    for (const width of [1440, 1100, 1024, 900]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      await expect(waiting, `${width}px`).toBeVisible();
      expect(await waiting.evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
      const cut = await stop.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const box = el.closest('[data-testid="pdf-status"]')!.getBoundingClientRect();
        return { over: Math.round(r.right - box.right), below: Math.round(r.bottom - box.bottom) };
      });
      expect(cut.over, `${width}px`).toBeLessThanOrEqual(0);
      expect(cut.below, `${width}px`).toBeLessThanOrEqual(0);
      if (process.env.AP_SHOTS) await page.screenshot({ path: `${process.env.AP_SHOTS}/ap-wait-${width}.png`, clip: { x: width / 3, y: 0, width: (width * 2) / 3, height: 160 } });
    }
    // one pane at a time: the button that stands for the preview says it
    await page.setViewportSize({ width: 820, height: 900 });
    await expect(page.getByTestId('typeset-status-short')).toContainText('Waiting for new commits…');
    await page.setViewportSize({ width: 1440, height: 900 });
    document.getMap<number>('signal').set('w', 0);
    await expect(waiting).toHaveCount(0);
    await expect(status).toContainText('Typesetting…');
    document.getMap<number>('signal').set('w', Date.now());
    await stop.click();
    await expect(status).toContainText('Stopped');
    expect(stops).toBe(1);
  } finally {
    signal.destroy();
    await cleanup(request, id);
  }
});
