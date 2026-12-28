import { test, expect } from '../fixtures';
import type { Page, WebSocketRoute } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const SENTENCE = 'The server was stopped while new commits were coming into this project, and git is still at work on its files. The project opens by itself once that is done.';

/** The project's routes answer as the server does for a project it is not done with (server project-shut.test.mjs). */
async function shut(page: Page, id: string) {
  const state = { shut: true };
  await page.route(new RegExp(`/api/projects/${id}(/|\\?|$)`), (route) => (state.shut
    ? route.fulfill({ status: 503, headers: { 'retry-after': '5' }, json: { error: SENTENCE, code: 'project-shut' } })
    : route.fallback()));
  return state;
}

test.describe('a project the server is not done with after a hard stop', () => {
  test('opening it says why it waits, and it opens by itself', async ({ page, request }) => {
    const id = await createProject(request, 'Shut Paper');
    try {
      const state = await shut(page, id);
      await page.goto(`/p/${id}`);
      await expect(page.getByTestId('project-shut')).toContainText(SENTENCE);
      await expect(page).toHaveTitle(/Not open yet/);
      state.shut = false;
      await expect(page.locator('.cm-content')).toBeVisible({ timeout: 20_000 });
      await expect(page.getByTestId('project-shut')).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('a tab that was open says so too, and stops once it is connected', async ({ page, request }) => {
    const id = await createProject(request, 'Shut Tab');
    try {
      let down = false;
      const sockets: WebSocketRoute[] = [];
      await page.routeWebSocket(/\/collab$/, (ws) => {
        if (down) { void ws.close({ code: 1011, reason: 'down' }); return; }
        sockets.push(ws, ws.connectToServer());
      });
      await openProject(page, id);
      await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'saved');
      const state = await shut(page, id);
      down = true;
      for (const ws of sockets.splice(0)) await ws.close({ code: 1011, reason: 'down' });
      // the reference check says it too when it asks meanwhile
      const said = page.getByTestId('toasts').getByText(SENTENCE);
      await expect(said).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('.cm-content')).toBeVisible();
      state.shut = false;
      down = false;
      await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'saved', { timeout: 40_000 });
      await expect(said).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});
