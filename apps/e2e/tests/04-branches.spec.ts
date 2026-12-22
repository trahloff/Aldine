import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, openSidebarTab } from './helpers';

test.describe('git branches', () => {
  test('create branch, edit independently, switch back, merge into main', async ({ page, request }) => {
    const id = await createProject(request, 'Branch Test');
    try {
      await openProject(page, id);

      // create branch "revision" from main
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('new-branch').click();
      await page.getByTestId('new-branch-name').fill('revision');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('branch-menu')).toContainText('revision', { timeout: 15_000 });

      // edit on the branch, once its file has loaded: until then the editor takes no typing
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.locator('.cm-content').click();
      await page.keyboard.type('BRANCH-ONLY-TEXT ');
      await page.waitForTimeout(2500); // let hocuspocus store

      // switch back to main: text absent
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('branch-main').click();
      await expect(page.getByTestId('branch-menu')).toContainText('main');
      await expect(page.locator('.cm-content')).not.toContainText('BRANCH-ONLY-TEXT', { timeout: 15_000 });

      // switch to branch again: text present (persisted per-branch)
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('branch-revision').click();
      await expect(page.locator('.cm-content')).toContainText('BRANCH-ONLY-TEXT', { timeout: 15_000 });

      // merge revision into main: main is everyone's branch, so it asks first
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('merge-revision').click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Merge revision into main?');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId('branch-menu')).toContainText('main', { timeout: 15_000 });
      await expect(page.locator('.cm-content')).toContainText('BRANCH-ONLY-TEXT', { timeout: 15_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('a branch whose file is still loading says so and shows no caret', async ({ page, request }) => {
    const id = await createProject(request, 'Branch Loading Test');
    try {
      let held = false;
      const queue: Array<() => void> = [];
      await page.routeWebSocket(/\/collab$/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => { if (held) queue.push(() => server.send(m)); else server.send(m); });
      });
      await request.post(`/api/projects/${id}/branches`, { data: { name: 'revision', from: 'main' } });
      await openProject(page, id);
      held = true;
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('branch-revision').click();
      const pane = page.getByTestId('code-pane');
      await expect(pane).not.toHaveAttribute('data-loaded', 'true');
      await page.locator('.cm-content').click();
      const look = () => pane.evaluate((el) => ({
        busy: el.getAttribute('aria-busy'),
        says: getComputedStyle(el, '::after').content,
        caret: getComputedStyle(el.querySelector('.cm-cursorLayer')!).visibility,
      }));
      expect(await look()).toEqual({ busy: 'true', says: '"Loading…"', caret: 'hidden' });
      await expect(page.getByRole('status').filter({ hasText: 'Connecting…' })).toBeVisible();

      held = false;
      for (const send of queue.splice(0)) send();
      await expect(pane).toHaveAttribute('data-loaded', 'true');
      expect(await look()).toEqual({ busy: null, says: 'none', caret: 'visible' });
      await page.keyboard.type('AFTER-LOADING ');
      await expect(page.locator('.cm-content')).toContainText('AFTER-LOADING');
    } finally {
      await cleanup(request, id);
    }
  });

  test('delete branch from the menu by its accessible name', async ({ page, request }) => {
    const id = await createProject(request, 'Branch Delete Test');
    try {
      await openProject(page, id);
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('new-branch').click();
      await page.getByTestId('new-branch-name').fill('revision');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('branch-menu')).toContainText('revision', { timeout: 15_000 });
      await page.getByTestId('branch-menu').click();
      await page.getByRole('menuitem', { name: 'Delete branch revision' }).click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Delete branch revision?');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId('branch-revision')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('history shows checkpoints', async ({ page, request }) => {
    const id = await createProject(request, 'History Test');
    try {
      await openProject(page, id);
      await page.locator('.cm-content').click();
      await page.keyboard.type('CHECKPOINT-CONTENT ');
      await page.waitForTimeout(2500);
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-new-checkpoint').click();
      await page.getByTestId('commit-message').fill('My checkpoint');
      await page.getByTestId('commit-button').click();
      await expect(page.getByTestId('history-panel')).toContainText('My checkpoint', { timeout: 10_000 });
      await expect(page.getByTestId('history-panel')).toContainText('Initial commit');
    } finally {
      await cleanup(request, id);
    }
  });
});
