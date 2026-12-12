import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, openPluginTab } from './helpers';

/** Runs against the mock Anthropic API (tests/mock-zotero.mjs serves /v1/messages). */
test.describe('AI error fix (plugin)', () => {
  test('diagnose a broken document and apply the fix to compile green', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix');
    try {
      // inject an undefined control sequence
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\n\\thisisnotacommand\nHello world.\n\\end{document}\n' },
      });
      await openProject(page, id);

      // typeset → fails
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });

      // open the Fix plugin (proves the AI plugin loaded)
      await openPluginTab(page, 'aifix');

      // diagnose
      await page.getByTestId('aifix-diagnose').click();
      await expect(page.getByTestId('aifix-explanation')).toContainText(/not defined|undefined|removing/i, { timeout: 20_000 });

      // apply the proposed fix
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied', { timeout: 10_000 });

      // the undefined command is gone from the editor, and a recompile succeeds
      await expect(page.locator('.cm-content')).not.toContainText('thisisnotacommand', { timeout: 10_000 });
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('a fix made by hand clears the diagnosis', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix By Hand');
    try {
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\n\\thisisnotacommand\nHello world.\n\\end{document}\n' },
      });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await openPluginTab(page, 'aifix');
      await page.getByTestId('aifix-diagnose').click();
      await expect(page.getByTestId('aifix-apply-0')).toBeVisible({ timeout: 20_000 });

      // the user deletes the broken line in the editor, not with Apply fix
      await page.locator('.cm-line', { hasText: 'thisisnotacommand' }).click();
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      await page.keyboard.press('Backspace');
      await expect(page.locator('.cm-content')).not.toContainText('thisisnotacommand');
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });

      await expect(page.getByTestId('aifix-explanation')).toHaveCount(0, { timeout: 5_000 });
      await expect(page.getByTestId('aifix-apply-0')).toHaveCount(0);
      await expect(page.getByTestId('aifix-panel')).toContainText('compiles cleanly');
    } finally {
      await cleanup(request, id);
    }
  });

  test('with ALDINE_AI_AUTOFIX a failed typeset opens Fix and diagnoses once', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Auto');
    try {
      // wide enough for Fix to be a tab of its own
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarWidth', '300'));
      // the e2e server runs without the flag; the client only reads it from here
      await page.route('**/api/ai/status', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), autoFix: true } });
      });
      let diagnoses = 0;
      page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/ai/fix')) diagnoses++; });
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\n\\thisisnotacommand\nHello world.\n\\end{document}\n' },
      });
      await openProject(page, id);
      await expect(page.getByTestId('tab-files')).toHaveAttribute('aria-selected', 'true');

      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await expect(page.getByTestId('tab-plugin:aifix')).toHaveAttribute('aria-selected', 'true', { timeout: 10_000 });
      await expect(page.getByTestId('aifix-explanation')).toContainText(/not defined/, { timeout: 20_000 });
      await expect(page.getByTestId('aifix-auto')).toBeVisible();
      expect(diagnoses).toBe(1);

      // the same failure again is not a new error: no second model call
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await page.waitForTimeout(3_500); // two of the panel's 1.5 s checks
      expect(diagnoses).toBe(1);
      await expect(page.getByTestId('aifix-explanation')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('auto-fix diagnoses only a typeset someone asked for, and leaves a hidden sidebar hidden', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Asked');
    try {
      await page.route('**/api/ai/status', async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), autoFix: true } });
      });
      let diagnoses = 0;
      page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/ai/fix')) diagnoses++; });
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarHidden', '1'));
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\nHello world.\n\\end{document}\n' },
      });
      await openProject(page, id);
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });

      // an error auto-typeset finds while typing is not diagnosed
      await page.locator('.cm-line', { hasText: 'Hello world.' }).click();
      await page.keyboard.press('End');
      await page.keyboard.type(' \\thisisnotacommand');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await page.waitForTimeout(3_500); // two of the panel's 1.5 s checks
      expect(diagnoses).toBe(0);

      // the same error from Typeset is, and the sidebar stays folded away
      await page.getByTestId('typeset-button').click();
      await expect.poll(() => diagnoses, { timeout: 20_000 }).toBe(1);
      await expect(page.getByTestId('sidebar-expand')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('Diagnose with AI in the errors list opens Fix with the explanation', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Header');
    try {
      // wide enough for Fix to be a tab of its own
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarWidth', '300'));
      await page.addInitScript(() => localStorage.setItem('aldine.sidebarHidden', '1'));
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\n\\thisisnotacommand\nHello world.\n\\end{document}\n' },
      });
      await openProject(page, id);
      const action = page.getByTestId('errors-action-aifix-diagnose');
      await expect(action).toHaveText('Diagnose with AI', { timeout: 120_000 });
      await action.click();
      await expect(page.getByTestId('sidebar-expand')).toHaveCount(0);
      await expect(page.getByTestId('tab-plugin:aifix')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('aifix-explanation')).toContainText(/not defined/, { timeout: 20_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('a fix that changes the errors keeps the other proposals that still apply', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Changed');
    try {
      // a missing package stops the run, so its one error hides the
      // undefined command until the package line is gone
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\usepackage{aldinenosuchpackage}\n\\begin{document}\n\\mybadmacro\nHello world.\n\\end{document}\n' },
      });
      await page.route('**/api/projects/*/ai/fix', (route) => route.fulfill({ json: {
        explanation: 'The package aldinenosuchpackage does not exist, and \\mybadmacro is not defined.',
        fixes: [
          { file: 'main.tex', find: '\\usepackage{aldinenosuchpackage}\n', replace: '', note: 'remove the missing package' },
          { file: 'main.tex', find: '\\mybadmacro\n', replace: '', note: 'remove the undefined command' },
          { file: 'main.tex', find: '\\usepackage{aldinenosuchpackage}', replace: '\\usepackage{amsmath}', note: 'use amsmath instead' },
        ],
      } }));
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await openPluginTab(page, 'aifix');
      await page.getByTestId('aifix-diagnose').click();
      await expect(page.getByTestId('aifix-apply-1')).toBeVisible({ timeout: 20_000 });

      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied', { timeout: 10_000 });
      // the overlapping proposal's text is gone: it says so instead of vanishing
      await expect(page.getByTestId('aifix-gone-2')).toBeVisible();
      await expect(page.getByTestId('aifix-apply-2')).toBeDisabled();

      // the auto-typeset after Apply finds an error the diagnosis never saw
      await expect(page.getByTestId('aifix-stale')).toContainText('The errors changed after your fix', { timeout: 120_000 });
      await expect(page.getByTestId('aifix-rediagnose')).toBeVisible();
      await expect(page.getByTestId('aifix-apply-1')).toBeEnabled();

      await page.getByTestId('aifix-apply-1').click();
      await expect(page.getByTestId('aifix-apply-1')).toContainText('Applied', { timeout: 10_000 });
      await expect(page.locator('.cm-content')).not.toContainText('mybadmacro', { timeout: 10_000 });
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
    } finally {
      await cleanup(request, id);
    }
  });

  test('a long proposed change is shown whole before Apply', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Long');
    try {
      await request.put(`/api/projects/${id}/file`, {
        data: { branch: 'main', path: 'main.tex', content: '\\documentclass{article}\n\\begin{document}\n\\thisisnotacommand\nHello world.\n\\end{document}\n' },
      });
      const long = `${'A replacement sentence that goes on and on. '.repeat(13)}The last words of the fix.`;
      expect(long.length).toBeGreaterThan(590);
      await page.route('**/api/projects/*/ai/fix', (route) => route.fulfill({ json: {
        explanation: '\\thisisnotacommand is not defined.',
        fixes: [{ file: 'main.tex', find: '\\thisisnotacommand', replace: long, note: 'replace the command with text' }],
      } }));
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await openPluginTab(page, 'aifix');
      await page.getByTestId('aifix-diagnose').click();

      await expect(page.getByTestId('aifix-ins-0')).toHaveText(`+ ${long}`, { timeout: 20_000 });
      await expect(page.getByTestId('aifix-long-0')).toContainText('Scroll the boxes');
      // capped and scrollable, not cut
      expect(await page.getByTestId('aifix-ins-0').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied', { timeout: 10_000 });
      const file = await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`);
      expect(await file.text()).toContain(long);
    } finally {
      await cleanup(request, id);
    }
  });

  test('AI status endpoint reports configured, auto-fix off by default', async ({ request }) => {
    const res = await request.get('/api/ai/status');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.configured).toBeTruthy();
    expect(body.autoFix).toBe(false);
  });
});
