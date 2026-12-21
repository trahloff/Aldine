import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup, openPluginTab } from './helpers';

const doc = (body: string, preamble = '') => `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\\end{document}\n`;
const BROKEN = doc('\\thisisnotacommand\nHello world.\n');
const putMain = async (request: APIRequestContext, id: string, content: string) => {
  const res = await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content } });
  expect(res.ok()).toBeTruthy();
};
const readMain = async (request: APIRequestContext, id: string, branch = 'main') => (await request.get(`/api/projects/${id}/file?branch=${branch}&path=main.tex`)).text();
async function switchBranch(page: Page, name: string) {
  await page.getByTestId('branch-menu').click();
  await page.getByTestId(`branch-${name}`).click();
  await expect(page.getByTestId('branch-menu')).toContainText(name);
}

type Fix = { file: string; find: string; replace: string; note?: string };
/** Answers each diagnosis from `answers`, the last one again once they run out. */
async function stubDiagnosis(page: Page, ...answers: Array<{ explanation: string; fixes: Fix[] }>) {
  const calls = { count: 0 };
  await page.route('**/api/projects/*/ai/fix', (route) => route.fulfill({ json: answers[Math.min(calls.count++, answers.length - 1)] }));
  return calls;
}
const stubAutoFix = (page: Page) => page.route('**/api/ai/status', async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, json: { ...(await res.json()), autoFix: true } });
});
/** Clicks Typeset and waits for that run's answer. */
async function typesetAndWait(page: Page) {
  const done = page.waitForResponse((r) => r.request().method() === 'POST' && /\/compile(\?|$)/.test(r.url()), { timeout: 120_000 });
  await page.getByTestId('typeset-button').click();
  await done;
}
async function openAndDiagnose(page: Page, id: string) {
  await openProject(page, id);
  await page.getByTestId('typeset-button').click();
  await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
  await openPluginTab(page, 'aifix');
  await page.getByTestId('aifix-diagnose').click();
  await expect(page.getByTestId('aifix-explanation')).toBeVisible({ timeout: 20_000 });
}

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
      await expect(page.getByTestId('aifix-stale')).toContainText('errors this diagnosis does not cover', { timeout: 120_000 });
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
      await expect(page.getByTestId('aifix-long-0')).toContainText('Scroll the box to read all of it');
      // capped and scrollable, not cut
      expect(await page.getByTestId('aifix-ins-0').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      // the box that scrolls can be reached and is named; the short one is no tab stop
      await expect(page.getByRole('group', { name: 'Fix 1: text added to main.tex' })).toHaveAttribute('tabindex', '0');
      const removed = page.getByRole('group', { name: 'Fix 1: text removed from main.tex' });
      await expect(removed).toBeVisible();
      expect(await removed.getAttribute('tabindex')).toBeNull();

      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied', { timeout: 10_000 });
      const file = await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`);
      expect(await file.text()).toContain(long);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a proposal that fits its box has no scroll note and no tab stop', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Fits');
    try {
      await putMain(request, id, BROKEN);
      const nine = Array.from({ length: 9 }, (_, i) => `l${i}`).join('\n');
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: '\\thisisnotacommand', replace: nine }] });
      await openAndDiagnose(page, id);
      const box = page.getByTestId('aifix-ins-0');
      await expect(box).toBeVisible();
      expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(false);
      await expect(page.getByTestId('aifix-long-0')).toBeHidden();
      expect(await box.getAttribute('tabindex')).toBeNull();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a proposal whose text appears more than once cannot be applied', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Twice');
    try {
      const twice = doc('Same words.\n\\thisisnotacommand\nSame words.\nOnly once.\n');
      await putMain(request, id, twice);
      await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: 'Same words.', replace: 'Other words.' },
        { file: 'main.tex', find: 'Only once.', replace: 'Changed.' },
      ] });
      await openAndDiagnose(page, id);
      await expect(page.getByTestId('aifix-many-0')).toContainText('appears more than once in main.tex');
      await expect(page.getByTestId('aifix-apply-0')).toBeDisabled();
      await expect(page.getByTestId('aifix-apply-1')).toBeEnabled();

      // a second match that arrives after the last check is found by Apply
      // itself; the typesets that would recheck the cards never answer
      await page.route(/\/compile(\?|$)/, () => {});
      const now = `${twice}Only once.\n`;
      await putMain(request, id, now);
      await page.getByTestId('aifix-apply-1').click();
      await expect(page.getByTestId('aifix-many-1')).toBeVisible();
      await expect(page.getByTestId('aifix-apply-1')).toBeDisabled();
      expect(await readMain(request, id)).toBe(now);
    } finally {
      await cleanup(request, id);
    }
  });

  test('auto-fix leaves proposals that can still be applied, and Diagnose again replaces them', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Auto Several');
    try {
      await putMain(request, id, doc('\\mybadmacro\nHello world.\n', '\\usepackage{aldinenosuchpackage}\n'));
      await stubAutoFix(page);
      const macro = { file: 'main.tex', find: '\\mybadmacro\n', replace: '' };
      const calls = await stubDiagnosis(page,
        { explanation: 'First diagnosis.', fixes: [{ file: 'main.tex', find: '\\usepackage{aldinenosuchpackage}\n', replace: '' }, macro] },
        { explanation: 'Second diagnosis.', fixes: [macro] });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('aifix-explanation')).toHaveText('First diagnosis.', { timeout: 120_000 });
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-stale')).toBeVisible({ timeout: 120_000 });
      await page.waitForTimeout(3_500); // two of the panel's 1.5 s checks
      expect(calls.count).toBe(1);
      await expect(page.getByTestId('aifix-apply-1')).toBeEnabled();

      await page.getByTestId('aifix-rediagnose').click();
      await expect(page.getByTestId('aifix-explanation')).toHaveText('Second diagnosis.');
      await expect(page.getByTestId('aifix-stale')).toHaveCount(0);
      expect(calls.count).toBe(2);

      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
      expect(calls.count).toBe(2);
    } finally {
      await cleanup(request, id);
    }
  });

  test('auto-fix does not diagnose the errors from before the last fix', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Auto Last');
    try {
      await putMain(request, id, doc('\\mybadmacro\nHello world.\n', '\\usepackage{aldinenosuchpackage}\n'));
      await stubAutoFix(page);
      const calls = await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: '\\usepackage{aldinenosuchpackage}\n', replace: '' },
        { file: 'main.tex', find: '\\mybadmacro\n', replace: '' },
      ] });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await page.getByTestId('aifix-apply-0').click({ timeout: 120_000 });
      await expect(page.getByTestId('aifix-stale')).toBeVisible({ timeout: 120_000 });
      // a typeset slower than two of the panel's checks
      await page.route(/\/compile(\?|$)/, async (route) => { await new Promise((r) => setTimeout(r, 4_000)); await route.continue(); });
      await page.getByTestId('aifix-apply-1').click();
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
      expect(calls.count).toBe(1);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a proposal can be applied again once its text is back, and the note follows the errors', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Restored');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: 'Hello world.', replace: 'Hello.' }] });
      await openAndDiagnose(page, id);
      const apply = page.getByTestId('aifix-apply-0');
      await expect(apply).toBeEnabled();

      // same error throughout: only the proposal's text goes and comes back
      await putMain(request, id, doc('\\thisisnotacommand\nBye.\n'));
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-gone-0')).toBeVisible();
      await expect(apply).toBeDisabled();
      await expect(page.getByTestId('aifix-stale')).toHaveCount(0);
      await putMain(request, id, BROKEN);
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-gone-0')).toHaveCount(0);
      await expect(apply).toBeEnabled();

      // another error made by hand, then undone
      await putMain(request, id, doc('Hello world.\n', '\\usepackage{aldinenosuchpackage}\n'));
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-stale')).toContainText('The last typeset found errors this diagnosis does not cover');
      await putMain(request, id, BROKEN);
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-stale')).toHaveCount(0);
      await expect(apply).toBeEnabled();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a slow older check does not overwrite a newer one', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Slow Check');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: 'Hello world.', replace: 'Hello.' }] });
      await openAndDiagnose(page, id);
      await page.waitForTimeout(1_000); // the check that follows the diagnosis
      let reads = 0;
      let release = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route(/\/api\/projects\/[^/]+\/file\?.*path=main\.tex/, async (route) => {
        if (++reads > 1) return route.continue();
        await held;
        await route.fulfill({ body: 'an old copy without the text' });
      });
      await typesetAndWait(page);
      await expect.poll(() => reads).toBe(1);
      await typesetAndWait(page);
      await expect.poll(() => reads).toBeGreaterThan(1);
      const late = page.waitForResponse(async (r) => r.url().includes('path=main.tex') && (await r.text()).startsWith('an old copy'));
      release();
      await late;
      await page.waitForTimeout(500);
      await expect(page.getByTestId('aifix-apply-0')).toBeEnabled();
      await expect(page.getByTestId('aifix-gone-0')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a proposal with an empty find is not offered', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Empty');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: '', replace: 'Inserted at the top' },
        { file: 'main.tex', find: '\\thisisnotacommand', replace: '' },
      ] });
      await openAndDiagnose(page, id);
      await expect(page.getByTestId('aifix-del-0')).toHaveText('- \\thisisnotacommand');
      await expect(page.getByTestId('aifix-apply-1')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('Apply keeps an edit someone else saves between its read and its write', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Conflict');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: '\\thisisnotacommand\n', replace: '' }] });
      await openAndDiagnose(page, id);
      let writes = 0;
      await page.route(/\/api\/projects\/[^/]+\/file$/, async (route) => {
        if (route.request().method() === 'PUT' && ++writes === 1) await putMain(request, id, BROKEN.replace('Hello world.', 'Hello from a co-author.'));
        await route.continue();
      });
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied');
      expect(writes).toBe(2);
      expect(await readMain(request, id)).toBe(doc('Hello from a co-author.\n'));
    } finally {
      await cleanup(request, id);
    }
  });

  test('a proposal for a file that cannot be read says so and does not hold back auto-fix', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Missing File');
    try {
      await putMain(request, id, BROKEN);
      await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'extra.tex', content: 'Extra words.\n' } });
      await stubAutoFix(page);
      const calls = await stubDiagnosis(page,
        { explanation: 'First.', fixes: ['chapters/nope.tex', '../../../etc/passwd', ''].map((file) => ({ file, find: 'x', replace: 'y' })) },
        { explanation: 'Second.', fixes: [{ file: 'extra.tex', find: 'Extra', replace: 'More' }] });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('aifix-explanation')).toHaveText('First.', { timeout: 120_000 });
      for (const i of [0, 1, 2]) {
        await expect(page.getByTestId(`aifix-missing-${i}`)).toBeVisible();
        await expect(page.getByTestId(`aifix-apply-${i}`)).toBeDisabled();
      }
      await expect(page.getByTestId('aifix-missing-0')).toContainText('this project has no file chapters/nope.tex');

      await putMain(request, id, doc('Hello world.\n', '\\usepackage{aldinenosuchpackage}\n'));
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-explanation')).toHaveText('Second.');
      expect(calls.count).toBe(2);

      // a file deleted after the last check is found by Apply itself
      await page.waitForTimeout(1_000);
      await page.route(/\/compile(\?|$)/, () => {});
      expect((await request.delete(`/api/projects/${id}/file?branch=main&path=extra.tex`)).ok()).toBeTruthy();
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-missing-0')).toBeVisible();
      await expect(page.getByTestId('aifix-apply-0')).toBeDisabled();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a branch switch during Apply leaves the other branch alone', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Switch Apply');
    try {
      await putMain(request, id, BROKEN);
      expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'feature', from: 'main' } })).ok()).toBeTruthy();
      const feature = doc('Only on feature.\n');
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'feature', path: 'main.tex', content: feature } })).ok()).toBeTruthy();
      // Versions count per branch. These edits put main's above the last
      // change of feature's main.tex and below feature's own version, where a
      // base version read on main is no conflict on feature.
      const notes = async (branch: string, times: number) => {
        for (let i = 0; i < times; i++) await request.put(`/api/projects/${id}/file`, { data: { branch, path: 'notes.tex', content: `${i}\n` } });
      };
      await notes('main', 6);
      await notes('feature', 20);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: '\\thisisnotacommand\n', replace: '' }] });
      await openAndDiagnose(page, id);
      await page.waitForTimeout(1_000); // the check that follows the diagnosis
      let reached = false;
      let release = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route(/\/api\/projects\/[^/]+\/file\?.*path=main\.tex/, async (route) => { reached = true; await held; await route.continue(); });
      const written = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/file$/.test(r.url()));
      await page.getByTestId('aifix-apply-0').click();
      await expect.poll(() => reached).toBe(true);
      await switchBranch(page, 'feature');
      release();
      await written;
      expect(await readMain(request, id, 'feature')).toBe(feature);
      expect(await readMain(request, id)).toBe(doc('Hello world.\n'));
      await expect(page.getByTestId('toasts')).toContainText('Applied fix to main.tex on main');
      await expect(page.getByTestId('aifix-apply-0')).toHaveCount(0);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a diagnosis that ends after a branch switch is dropped', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Switch Diagnose');
    try {
      await putMain(request, id, BROKEN);
      expect((await request.post(`/api/projects/${id}/branches`, { data: { name: 'feature', from: 'main' } })).ok()).toBeTruthy();
      let release = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route('**/api/projects/*/ai/fix', async (route) => {
        await held;
        await route.fulfill({ json: { explanation: 'For main.', fixes: [{ file: 'main.tex', find: 'Hello world.', replace: 'Hello.' }] } });
      });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i, { timeout: 120_000 });
      await openPluginTab(page, 'aifix');
      await page.getByTestId('aifix-diagnose').click();
      await expect(page.getByTestId('aifix-diagnose')).toBeDisabled();
      // the other branch fails too, so nothing but the switch can drop the answer
      const typesetThere = page.waitForResponse((r) => /\/compile$/.test(r.url()) && r.request().postDataJSON()?.branch === 'feature', { timeout: 120_000 });
      await switchBranch(page, 'feature');
      expect((await (await typesetThere).json()).ok).toBe(false);
      await expect(page.getByTestId('pdf-status')).toContainText(/error/i);
      const answered = page.waitForResponse((r) => r.url().endsWith('/ai/fix'));
      release();
      await answered;
      await page.waitForTimeout(500);
      await expect(page.getByTestId('aifix-explanation')).toHaveCount(0);
      await expect(page.getByTestId('aifix-diagnose')).toBeEnabled();
    } finally {
      await cleanup(request, id);
    }
  });

  test('auto-fix ignores a typeset that began before the last fix', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Auto Overlap');
    try {
      await putMain(request, id, doc('\\mybadmacro\nHello world.\n', '\\usepackage{aldinenosuchpackage}\n'));
      await stubAutoFix(page);
      const calls = await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: '\\usepackage{aldinenosuchpackage}\n', replace: '' },
        { file: 'main.tex', find: '\\mybadmacro\n', replace: '' },
      ] });
      await openProject(page, id);
      await page.getByTestId('typeset-button').click();
      await expect(page.getByTestId('aifix-apply-0')).toBeEnabled({ timeout: 120_000 });
      // the run is over but its answer is late, so the second fix lands in between
      let ended = 0;
      await page.route(/\/compile(\?|$)/, async (route) => {
        const res = await route.fetch();
        ended++;
        await new Promise((r) => setTimeout(r, 4_000));
        await route.fulfill({ response: res });
      });
      await page.getByTestId('aifix-apply-0').click();
      await expect.poll(() => ended, { timeout: 60_000 }).toBe(1);
      await page.getByTestId('aifix-apply-1').click();
      await expect(page.getByTestId('aifix-apply-1')).toContainText('Applied');
      await expect(page.getByTestId('pdf-status')).toContainText('Typeset in', { timeout: 120_000 });
      expect(ended).toBeGreaterThan(1);
      expect(calls.count).toBe(1);
    } finally {
      await cleanup(request, id);
    }
  });

  test('a typeset that fails without naming an error puts a note on the diagnosis', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix No Error');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: 'Hello world.', replace: 'Hello.' }] });
      await openAndDiagnose(page, id);
      await expect(page.getByTestId('aifix-stale')).toHaveCount(0);
      await page.route(/\/compile(\?|$)/, async (route) => {
        const res = await route.fetch();
        await route.fulfill({ response: res, json: { ...(await res.json()), ok: false, errors: [] } });
      });
      await typesetAndWait(page);
      await expect(page.getByTestId('aifix-stale')).toContainText('failed without naming an error');
      await expect(page.getByTestId('aifix-rediagnose')).toBeVisible();
    } finally {
      await cleanup(request, id);
    }
  });

  test('focus after Apply goes to the next fix, then to the explanation', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Focus');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: 'Hello', replace: 'Goodbye' },
        { file: 'main.tex', find: 'not in the file', replace: '' },
        { file: 'main.tex', find: 'world', replace: 'moon', note: 'change the noun' },
      ] });
      await openAndDiagnose(page, id);
      await expect(page.getByTestId('aifix-gone-1')).toBeVisible();
      await page.route(/\/compile(\?|$)/, () => {});
      await page.getByTestId('aifix-apply-0').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied');
      await expect(page.getByRole('group', { name: 'Fix 3: change the noun in main.tex' })).toBeFocused();
      // Enter again, meant for the first fix or not, applies nothing
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1_000);
      await expect(page.getByTestId('aifix-apply-2')).toBeEnabled();
      expect(await readMain(request, id)).toBe(BROKEN.replace('Hello', 'Goodbye'));
      await page.keyboard.press('Tab');
      await expect(page.getByTestId('aifix-apply-2')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('aifix-apply-2')).toContainText('Applied');
      await expect(page.getByTestId('aifix-explanation')).toBeFocused();
    } finally {
      await cleanup(request, id);
    }
  });

  test('two quick Enter presses on Apply apply one fix', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Quick Enter');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: 'Hello', replace: 'Goodbye' },
        { file: 'main.tex', find: 'world', replace: 'moon' },
      ] });
      await openAndDiagnose(page, id);
      await page.waitForTimeout(1_000); // the check that follows the diagnosis
      await page.route(/\/compile(\?|$)/, () => {});
      await page.getByTestId('aifix-apply-0').focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1_500);
      expect(await readMain(request, id)).toBe(BROKEN.replace('Hello', 'Goodbye'));
      await expect(page.getByTestId('aifix-apply-1')).toBeEnabled();
    } finally {
      await cleanup(request, id);
    }
  });

  test('the redraw after a typeset keeps the panel where it was scrolled', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Scroll');
    try {
      await putMain(request, id, BROKEN);
      const tall = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n');
      await stubDiagnosis(page, { explanation: 'x', fixes: [
        { file: 'main.tex', find: 'Hello', replace: 'Goodbye' },
        ...Array.from({ length: 8 }, () => ({ file: 'main.tex', find: 'world', replace: tall })),
        { file: 'main.tex', find: 'world.', replace: tall },
      ] });
      await openAndDiagnose(page, id);
      let release = () => {};
      const held = new Promise<void>((r) => { release = r; });
      await page.route(/\/compile(\?|$)/, async (route) => { await held; await route.continue(); });
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('aifix-card-1')).toBeFocused();
      const scrollTop = (to?: number) => page.getByTestId('aifix-panel').evaluate((el, top) => {
        let box: HTMLElement | null = el as HTMLElement;
        while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        if (top !== undefined) box!.scrollTop = top;
        return box!.scrollTop;
      }, to);
      const before = await scrollTop(900);
      expect(before).toBeGreaterThan(600);
      // the typeset after Apply rechecks the cards, and the last one, below
      // what is in view, changes and redraws the panel
      await putMain(request, id, doc('\\thisisnotacommand\nGoodbye world\n'));
      release();
      await expect(page.getByTestId('aifix-gone-9')).toHaveCount(1);
      await expect(page.getByTestId('aifix-card-1')).toBeFocused();
      expect(Math.abs((await scrollTop()) - before)).toBeLessThan(5);
    } finally {
      await cleanup(request, id);
    }
  });

  test('two conflicts in a row write nothing and say so', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Conflicts');
    try {
      await putMain(request, id, BROKEN);
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: '\\thisisnotacommand\n', replace: '' }] });
      await openAndDiagnose(page, id);
      let writes = 0;
      await page.route(/\/api\/projects\/[^/]+\/file$/, async (route) => {
        if (route.request().method() === 'PUT') await putMain(request, id, BROKEN.replace('Hello world.', `Co-author edit ${++writes}.`));
        await route.continue();
      });
      await page.getByTestId('aifix-apply-0').click();
      await expect(page.getByTestId('toasts')).toContainText('Could not apply: main.tex is being edited right now. Try again in a moment.');
      expect(writes).toBe(2);
      expect(await readMain(request, id)).toBe(BROKEN.replace('Hello world.', 'Co-author edit 2.'));
      await expect(page.getByTestId('aifix-apply-0')).toBeEnabled();
    } finally {
      await cleanup(request, id);
    }
  });

  test('a double click on Apply writes the fix once', async ({ page, request }) => {
    const id = await createProject(request, 'AI Fix Double');
    try {
      await putMain(request, id, BROKEN);
      // the replacement contains the text it replaces, so a second pass would match again
      await stubDiagnosis(page, { explanation: 'x', fixes: [{ file: 'main.tex', find: '\\begin{document}', replace: '\\newcommand{\\thisisnotacommand}{}\n\\begin{document}' }] });
      await openAndDiagnose(page, id);
      let writes = 0;
      await page.route(/\/api\/projects\/[^/]+\/file$/, async (route) => {
        if (route.request().method() === 'PUT') { writes++; await new Promise((r) => setTimeout(r, 700)); }
        await route.continue();
      });
      await page.getByTestId('aifix-apply-0').dblclick();
      await expect(page.getByTestId('aifix-apply-0')).toContainText('Applied');
      await page.waitForTimeout(2_000); // a second write and its retry
      expect(writes).toBe(1);
      expect(await readMain(request, id)).toBe(doc('\\thisisnotacommand\nHello world.\n', '\\newcommand{\\thisisnotacommand}{}\n'));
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
