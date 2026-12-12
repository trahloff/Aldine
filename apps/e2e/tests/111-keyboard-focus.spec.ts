import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, expectTypesetOk } from './helpers';

/**
 * Where keyboard focus lands (access audit 2026-12b: ACC-1 to ACC-4, DES-11):
 * the text reached without a pointer lets the first Tab move on, a dialog
 * keeps Tab inside, Back to projects returns to the card that was opened,
 * a posted comment hands focus back to the text, and the log opens on its
 * text rather than on a project setting.
 */

const MAIN = [
  '\\documentclass{article}',
  '\\begin{document}',
  '\\section{Intro}',
  'Some words to comment on.',
  'More words.',
  '\\end{document}',
  '',
].join('\n');

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function seed(request: Parameters<typeof createProject>[0], name: string, content = MAIN) {
  const id = await createProject(request, name);
  await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
  return id;
}

/** Focus back on the page itself: the browser's next Tab starts from the top. */
const fromTheTop = (page: Page) => page.evaluate(() => {
  document.body.tabIndex = -1;
  document.body.focus();
  document.body.removeAttribute('tabindex');
  window.getSelection()?.removeAllRanges();
});

const onDisk = async (request: Parameters<typeof createProject>[0], id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

test.describe('keyboard focus', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the text reached by Skip to editor, F6 or Shift+Tab lets the first Tab move on; a click makes it indent', async ({ page, request }) => {
    const id = await seed(request, 'Focus Tab Out');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      const before = await content.textContent();

      // Skip to editor
      await fromTheTop(page);
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('skip-to-editor')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // Shift+Tab back in from the stop after the text, then Tab again
      const after = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80));
      await page.keyboard.press('Shift+Tab');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))).toBe(after);
      expect(await content.textContent()).toBe(before);

      // F6 from the toolbar and the sidebar to the text
      await fromTheTop(page);
      await page.keyboard.press('F6');
      await page.keyboard.press('F6');
      await page.keyboard.press('F6');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // Find closed with Escape hands focus back the same way
      await content.focus();
      await page.keyboard.press(`${mod}+f`);
      await expect(page.getByTestId('find-input')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(content).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(content).not.toBeFocused();
      expect(await content.textContent()).toBe(before);

      // nothing reached the file
      await page.waitForTimeout(1500);
      expect(await onDisk(request, id)).toBe(MAIN);

      // a click in the text: Tab indents, and Shift+Tab takes it back
      await page.locator('.cm-line', { hasText: 'More words.' }).click();
      await page.keyboard.press('Tab');
      await expect(content).toBeFocused();
      await expect.poll(() => content.textContent()).not.toBe(before);
      await page.keyboard.press('Shift+Tab');
      await expect.poll(() => content.textContent()).toBe(before);
    } finally { await cleanup(request, id); }
  });

  test('a dialog keeps Tab inside when its last control is out of the Tab order', async ({ page, request }) => {
    const id = await seed(request, 'Focus Trap');
    try {
      await openProject(page, id);
      await page.getByTestId('project-settings-open').click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      for (const pane of ['project', 'editor', 'shortcuts']) {
        await page.getByTestId(`settings-tab-${pane}`).click();
        // Light picked, the Theme control's last option is out of the Tab order: the
        // pane's last control in the document is one Tab cannot stop on
        if (pane === 'editor') {
          await page.getByTestId('settings-theme-light').click();
          await expect(dialog.locator('.seg__btn').last()).toHaveAttribute('tabindex', '-1');
        }
        for (const key of ['Tab', 'Shift+Tab']) {
          for (let i = 0; i < 40; i++) {
            await page.keyboard.press(key);
            const inside = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
            expect(inside, `${pane}: ${key} #${i + 1} stays in the dialog`).toBe(true);
          }
        }
      }
    } finally { await cleanup(request, id); }
  });

  test('back from a project, by its button or the browser, focus returns to its card', async ({ page, request }) => {
    const id = await seed(request, 'Focus Back Card');
    try {
      await page.goto('/');
      const card = page.getByTestId(`open-${id}`);
      await card.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.getByTestId('back-to-projects').focus();
      await page.keyboard.press('Enter');
      await expect(card).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await page.goBack();
      await expect(card).toBeFocused();
    } finally { await cleanup(request, id); }
  });

  test('after posting a comment from the keyboard, focus is back in the text', async ({ page, request }) => {
    const id = await seed(request, 'Focus Comment');
    try {
      const content = page.locator('.cm-content');
      await openProject(page, id);
      await page.locator('.cm-line', { hasText: 'Some words to comment on.' }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      await page.keyboard.press(`${mod}+Shift+m`);
      await expect(page.getByTestId('comment-composer')).toBeVisible();
      await page.keyboard.type('A keyboard comment');
      await page.keyboard.press(`${mod}+Enter`);
      await expect(page.getByTestId('comment-composer')).toHaveCount(0);
      await expect(page.getByTestId('review-panel')).toContainText('A keyboard comment');
      await expect(content).toBeFocused();
      // and stays there once the comments have loaded
      await page.waitForTimeout(800);
      await expect(content).toBeFocused();
      // the caret is where the comment is: typing goes on from its end
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type(' Typed after.');
      await expect(page.locator('.cm-line', { hasText: 'Some words to comment on. Typed after.' })).toHaveCount(1);
    } finally { await cleanup(request, id); }
  });

  test('the log opens with focus on its text, not on the Stop on first error switch', async ({ page, request }) => {
    const id = await seed(request, 'Focus Log');
    try {
      await openProject(page, id);
      await expectTypesetOk(page);
      await page.getByTestId('pdf-status-log').focus();
      await page.keyboard.press('Enter');
      const log = page.getByTestId('log-view');
      await expect(log).toBeFocused();
      await expect(page.getByTestId('stop-on-error-toggle')).not.toBeFocused();
      // Space scrolls the text; it does not flip the setting
      const was = await page.getByTestId('stop-on-error-toggle').getAttribute('aria-checked');
      await page.keyboard.press('Space');
      await expect(page.getByTestId('stop-on-error-toggle')).toHaveAttribute('aria-checked', was ?? 'false');
      await page.keyboard.press('Escape');
      await expect(log).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });

  test('Check before submission: Close is a plain button, signing off is the primary action', async ({ page, request }) => {
    const id = await seed(request, 'Focus Presub');
    try {
      await openProject(page, id);
      await page.getByTestId('palette-open').click();
      await page.keyboard.type('Check before submission');
      await page.keyboard.press('Enter');
      const panel = page.getByTestId('presub');
      await expect(panel.getByTestId('presub-signoff-button')).toBeVisible();
      await expect(panel.getByTestId('presub-signoff-button')).toHaveClass(/btn--primary/);
      await expect(panel.getByTestId('presub-close')).not.toHaveClass(/btn--primary/);
      await expect(panel.locator('.btn--primary')).toHaveCount(1);
      await panel.getByTestId('presub-close').click();
      await expect(panel).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
});
