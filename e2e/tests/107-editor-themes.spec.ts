import { test, expect } from '../fixtures';
import type { Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const DOC = [
  '\\documentclass{article}',
  '\\begin{document}',
  'Plain words \\item and more.',
  '\\end{document}',
  '',
].join('\n');

const editorBg = (page: Page) => page.locator('.cm-editor').evaluate((el) => getComputedStyle(el).backgroundColor);

/** The computed color of the first text run containing `text` on the test line. */
const colorOf = (page: Page, text: string) =>
  page.locator('.cm-line', { hasText: 'Plain words' }).evaluate((line, text) => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.textContent!.includes(text)) return getComputedStyle(n.parentElement!).color;
    }
    throw new Error(`${text} not found`);
  }, text);

const lineBox = (page: Page) => page.locator('.cm-line', { hasText: 'Plain words' }).evaluate((el) => {
  const s = getComputedStyle(el);
  return { fontSize: s.fontSize, lineHeight: s.lineHeight };
});

async function openEditorSettings(page: Page) {
  await page.getByTestId('project-settings-open').click();
  await page.getByTestId('settings-tab-editor').click();
}

/** #301: editor colour themes from YAML files, text size and line spacing, per browser. */
test.describe('editor themes and text settings', () => {
  for (const [appearance, panel] of [['light', 'rgb(255, 255, 255)'], ['dark', 'rgb(38, 38, 42)']] as const) {
    test(`the default editor colours follow the ${appearance} appearance`, async ({ page, request }) => {
      await page.addInitScript((t) => localStorage.setItem('aldine.theme', t), appearance);
      const id = await createProject(request, `Editor default ${appearance}`);
      try {
        await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
        await openProject(page, id);
        await expect(page.locator('html')).toHaveAttribute('data-theme', appearance);
        await expect(page.getByTestId('code-pane')).not.toHaveAttribute('data-editor-theme', /.*/);
        expect(await editorBg(page)).toBe(panel);
      } finally {
        await cleanup(request, id);
      }
    });
  }

  test('a theme, text size and spacing apply at once, in both modes, and survive a reload', async ({ page, request }) => {
    await page.addInitScript(() => { if (!localStorage.getItem('aldine.theme')) localStorage.setItem('aldine.theme', 'light'); });
    const id = await createProject(request, 'Editor themes');
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      await openProject(page, id);
      await expect(page.getByTestId('mode-source')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('.cm-line', { hasText: 'Plain words' })).toBeVisible();
      const plainBg = await editorBg(page);
      const plainCommand = await colorOf(page, '\\item');
      const plainBox = await lineBox(page);
      expect(plainBox).toEqual({ fontSize: '13.5px', lineHeight: '21px' });

      await openEditorSettings(page);
      const picker = page.getByTestId('settings-editor-theme');
      await expect(picker.locator('option')).toContainText(['Aldine (follows the theme)', 'GitHub Light', 'Solarized Light', 'Dracula', 'Monokai', 'One Dark', 'Solarized Dark']);
      await picker.selectOption('solarized-dark');
      await page.getByTestId('settings-editor-font-size').selectOption('18');
      await page.getByTestId('settings-editor-spacing-loose').click();
      await expect(page.getByTestId('settings-editor-spacing-loose')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('settings-close').click();

      // Solarized Dark: base03 behind the text, blue commands
      await expect.poll(() => editorBg(page)).toBe('rgb(0, 43, 54)');
      expect(plainBg).not.toBe('rgb(0, 43, 54)');
      expect(await colorOf(page, '\\item')).toBe('rgb(38, 139, 210)');
      expect(plainCommand).not.toBe('rgb(38, 139, 210)');
      expect(await lineBox(page)).toEqual({ fontSize: '18px', lineHeight: `${Math.round(18 * (21 / 13.5) * 1.3 * 100) / 100}px` });
      // the app keeps its own appearance around the editor
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

      await page.reload();
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-editor-theme', 'solarized-dark');
      expect(await editorBg(page)).toBe('rgb(0, 43, 54)');
      expect(await colorOf(page, '\\item')).toBe('rgb(38, 139, 210)');
      expect((await lineBox(page)).fontSize).toBe('18px');
      expect(await page.evaluate(() => [
        localStorage.getItem('aldine.editor.theme'), localStorage.getItem('aldine.editor.fontSize'), localStorage.getItem('aldine.editor.lineSpacing'),
      ])).toEqual(['solarized-dark', '18', 'loose']);

      // Visual mode: the same colours, its own type scaled with the size
      await page.getByTestId('mode-visual').click();
      await expect(page.locator('.cm-editor.cm-visual')).toBeVisible();
      expect(await editorBg(page)).toBe('rgb(0, 43, 54)');
      const visual = await page.locator('.cm-scroller').evaluate((el) => {
        const s = getComputedStyle(el);
        return { fontSize: parseFloat(s.fontSize), color: s.color };
      });
      expect(visual.fontSize).toBeGreaterThan(21);
      expect(visual.color).toBe('rgb(147, 161, 161)');

      // back to the default: Aldine's colours and sizes again
      await page.getByTestId('mode-source').click();
      await openEditorSettings(page);
      await page.getByTestId('settings-editor-theme').selectOption('default');
      await page.getByTestId('settings-editor-font-size').selectOption('13.5');
      await page.getByTestId('settings-editor-spacing-normal').click();
      await page.getByTestId('settings-close').click();
      await expect.poll(() => editorBg(page)).toBe(plainBg);
      expect(await colorOf(page, '\\item')).toBe(plainCommand);
      expect(await lineBox(page)).toEqual(plainBox);
    } finally {
      await cleanup(request, id);
    }
  });
});
