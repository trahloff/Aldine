import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

const stored = async (request: APIRequestContext, id: string) =>
  (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();

const line = (page: Page, text: string) => page.locator('.cm-line', { hasText: text });
const list = (page: Page) => page.locator('.cm-tooltip-autocomplete:not(.cm-tooltip-autocomplete-disabled)');

const DOC = '\\documentclass{article}\n\\begin{document}\n% \\begin{table}\n\\begin{itemize}\n\\item One\n\\end{document}\n';

test('\\end completes the innermost open environment first (#440)', async ({ page, request }) => {
  const id = await createProject(request, 'End Completion');
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: DOC } });
    await openProject(page, id);
    await expect(page.getByTestId('mode-source')).toHaveAttribute('aria-pressed', 'true');
    await line(page, '\\item One').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('\\end');
    const labels = list(page).locator('li .cm-completionLabel');
    await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText('\\end{itemize}');
    await expect(labels.nth(1)).toHaveText('\\end{document}');
    // the commented-out \begin{table} is not open
    await expect(list(page)).not.toContainText('\\end{table}');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await expect(line(page, '\\end{itemize}')).toHaveText('\\end{itemize}');

    // \end{ with closeBrackets' brace after the caret leaves no stray brace
    await page.keyboard.press('Enter');
    await page.keyboard.type('\\end{');
    await expect(list(page).locator('li[aria-selected] .cm-completionLabel')).toHaveText('\\end{document}');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await expect.poll(() => stored(request, id), { timeout: 20_000 })
      .toBe(DOC.replace('\\item One\n', '\\item One\n\\end{itemize}\n\\end{document}\n'));
  } finally {
    await cleanup(request, id);
  }
});
