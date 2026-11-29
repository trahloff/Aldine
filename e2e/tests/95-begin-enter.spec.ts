import { test, expect } from '../fixtures';
import { chromium, firefox, type APIRequestContext, type Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const stored = async (request: APIRequestContext, id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

const line = (page: Page, text: string | RegExp) => page.locator('.cm-line', { hasText: text });
const list = (page: Page) => page.locator('.cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)');

const DOC = '\\documentclass{beamer}\n\\begin{document}\nSlides\n\\end{document}\n';

/** The keystrokes of the report's recording: \begin from the list, `{`, the name typed, Enter, then Enter at the start of the \begin line. */
async function typeFrame(page: Page) {
  await line(page, 'Slides').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('\\be');
  await expect(list(page)).toBeVisible();
  await page.keyboard.type('gin');
  await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText('\\begin');
  // Enter falls through to a newline for CodeMirror's interactionDelay (75 ms) after the list opens
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await page.keyboard.type('{');
  await expect(line(page, /^\\begin\{(?!document)/)).toHaveText('\\begin{}');
  await page.keyboard.type('frm');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('rame');
  await expect(line(page, /^\\begin\{(?!document)/)).toHaveText('\\begin{frame}');
  await expect(list(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await page.keyboard.type('Hi');
  await expect(line(page, /^\\begin\{(?!document)/)).toHaveText('\\begin{frame}');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
}

for (const [name, browserType] of [['chromium', chromium], ['firefox', firefox]] as const) {
  test(`Enter on a \\begin{…} line closes it once, after its brace, in ${name} (#439)`, async ({ request }, testInfo) => {
    test.setTimeout(240_000);
    const id = await createProject(request, `Begin Enter ${name}`);
    const browser = await browserType.launch();
    try {
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
      const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL, viewport: { width: 1440, height: 900 } });
      await openProject(page, id);
      await expect(page.getByTestId('mode-source')).toHaveAttribute('aria-pressed', 'true');
      await typeFrame(page);
      await expect.poll(() => stored(request, id), { timeout: 20_000 })
        .toBe(DOC.replace('Slides\n', 'Slides\n\n\\begin{frame}\n  Hi\n\\end{frame}\n'));
    } finally {
      await browser.close();
      await cleanup(request, id);
    }
  });
}
