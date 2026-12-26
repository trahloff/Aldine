import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Autopull: a push to the git host appears in open editors by itself. The
 * host is tests/mock-gitlab.mjs, whose repositories are real bare ones; the
 * server looks once a second here, and every two seconds while nobody has the
 * project open (AUTOPULL_POLL_MS, AUTOPULL_CLOSED_MS in playwright.config.ts).
 */
const GITLAB_DATA = path.resolve(__dirname, '../../../.data-e2e-gitlab');
const git = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

const PAPER = ['\\documentclass{article}', '\\begin{document}', 'Written in the browser.', '', 'Filler one.', '', 'Filler two.', '', 'Written elsewhere.', '\\end{document}', ''].join('\n');

/** A project published to the mock GitLab, with PAPER as main.tex on both sides. */
async function linkedProject(request: APIRequestContext, name: string): Promise<{ id: string; bare: string }> {
  expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } })).ok()).toBeTruthy();
  const id: string = (await (await request.post('/api/projects', { data: { name } })).json()).id;
  expect((await request.put(`/api/projects/${id}/file`, { data: { path: 'main.tex', content: PAPER } })).ok()).toBeTruthy();
  const res = await request.post(`/api/projects/${id}/remote/link`, { data: { provider: 'gitlab', name: name.replace(/\s+/g, '-') } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return { id, bare: path.join(GITLAB_DATA, `${(await res.json()).remote.fullName}.git`) };
}

/** A push from someone's own clone. */
function pushElsewhere(bare: string, edit: (text: string) => string, remove?: string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-autopull-'));
  try {
    git(['clone', '-q', bare, `${work}/clone`]);
    const file = path.join(work, 'clone', 'main.tex');
    fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8')));
    if (remove) git(['rm', '-q', remove], `${work}/clone`);
    git(['-c', 'user.email=e2e@aldine.dev', '-c', 'user.name=e2e', 'commit', '-qam', 'from a local clone'], `${work}/clone`);
    git(['push', '-q', 'origin', 'main'], `${work}/clone`);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

async function open(page: Page, id: string) {
  await page.goto(`/p/${id}`);
  await expect(page.getByTestId('gitlab-sync')).toBeVisible();
  await page.getByTestId('file-main.tex').click();
  await expect(page.locator('.cm-content')).toContainText('Written elsewhere.');
}

const text = async (request: APIRequestContext, id: string) => (await request.get(`/api/projects/${id}/file?path=main.tex`)).text();

test.describe('autopull', () => {
  test.beforeEach(async ({ page }) => {
    // an auto-typeset shifts the toolbar and closes an open branch menu
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
  });

  test('a push to the host appears in the open editor without a click, while someone types', async ({ page, request }) => {
    const p = await linkedProject(request, `Autopull ${Date.now()}`);
    await open(page, p.id);

    // off until the owner turns it on
    await page.getByTestId('branch-menu').click();
    const autopull = page.getByTestId('gitlab-autopull');
    await expect(autopull).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('gitlab-autopull-note')).toHaveText("Brings new commits on GitLab into everyone's editor, and less often into the project while nobody has it open");
    await autopull.click();
    await expect(autopull).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    const content = page.locator('.cm-content');
    await page.locator('.cm-line', { hasText: 'Written in the browser.' }).click();
    await page.keyboard.press('End');
    let typed = '';
    const type = async (word: string) => { await page.keyboard.type(` ${word}`, { delay: 25 }); typed += ` ${word}`; };
    await type('first');
    pushElsewhere(p.bare, (t) => t.replace('Written elsewhere.', 'Written elsewhere. PUSHED'));
    // keep typing until the push is here, and a little longer
    for (let i = 0; i < 400 && !(await content.innerText()).includes('PUSHED'); i++) await type(`w${i}`);
    await type('last');

    await expect(content).toContainText('Written elsewhere. PUSHED');
    // every stroke, in order, at the caret where it was typed
    await expect(page.locator('.cm-line', { hasText: 'Written in the browser.' })).toHaveText(`Written in the browser.${typed}`);
    await expect(page.locator('.toast').filter({ hasText: 'Pulled 1 new commit from GitLab' })).toBeVisible();
    await expect.poll(() => text(request, p.id)).toBe(PAPER.replace('Written in the browser.', `Written in the browser.${typed}`).replace('Written elsewhere.', 'Written elsewhere. PUSHED'));
    // nothing waits on the host any more
    await expect(page.getByTestId('gitlab-counts').filter({ hasText: '↓' })).toHaveCount(0);
  });

  test('a push arrives while nobody has the paper open, and a conflict waits for who opens it', async ({ page, request }) => {
    const name = `Autopull Closed ${Date.now()}`;
    const p = await linkedProject(request, name);
    await open(page, p.id);
    await page.locator('.cm-line', { hasText: 'Written in the browser.' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' MINE');
    await expect.poll(() => text(request, p.id)).toContain('MINE');
    expect((await request.post(`/api/projects/${p.id}/remote/push`, { data: {} })).ok()).toBeTruthy();
    expect((await request.post(`/api/projects/${p.id}/remote/autopull`, { data: { enabled: true } })).ok()).toBeTruthy();
    await page.goto('/');
    await expect(page.getByText(name).first()).toBeVisible();

    pushElsewhere(p.bare, (t) => t.replace('Written elsewhere.', 'Written elsewhere. PUSHED'));
    // read as an assistant would: nobody opens the project
    await expect.poll(() => text(request, p.id), { timeout: 40_000 }).toContain('PUSHED');
    await open(page, p.id);
    await expect(page.locator('.cm-line', { hasText: 'PUSHED' })).toHaveText('Written elsewhere. PUSHED');
    await expect(page.locator('.cm-line', { hasText: 'MINE' })).toHaveText('Written in the browser. MINE');
    await expect(page.locator('.cm-line', { hasText: 'Written' })).toHaveCount(2);

    // both sides change one line; nobody is there when the server finds out
    await page.locator('.cm-line', { hasText: 'Filler one.' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' HERE');
    await expect.poll(() => text(request, p.id)).toContain('HERE');
    await page.goto('/');
    await expect(page.getByText(name).first()).toBeVisible();
    pushElsewhere(p.bare, (t) => t.replace('Filler one.', 'Filler one. THERE'));
    await page.waitForTimeout(8000);
    expect(await text(request, p.id)).toContain('Filler one. HERE');
    await open(page, p.id);
    await expect(page.locator('.toast').filter({ hasText: 'GitLab and this project changed the same lines in main.tex. Nothing was changed here.' })).toBeVisible();
    await expect(page.locator('.cm-content')).not.toContainText('THERE');
  });

  test('a file deleted on the host goes, also from the editor that shows it', async ({ page, request }) => {
    const p = await linkedProject(request, `Autopull Delete ${Date.now()}`);
    expect((await request.put(`/api/projects/${p.id}/file`, { data: { path: 'old.tex', content: 'An old section.\n' } })).ok()).toBeTruthy();
    expect((await request.post(`/api/projects/${p.id}/remote/push`, { data: {} })).ok()).toBeTruthy();
    expect((await request.post(`/api/projects/${p.id}/remote/autopull`, { data: { enabled: true } })).ok()).toBeTruthy();
    await open(page, p.id);
    await page.getByTestId('file-old.tex').click();
    await expect(page.locator('.cm-content')).toContainText('An old section.');

    pushElsewhere(p.bare, (t) => t, 'old.tex');
    await expect(page.getByTestId('deleted-file-banner')).toContainText('old.tex is no longer on main: it was deleted or renamed.', { timeout: 30_000 });
    await expect(page.locator('.cm-content')).toContainText('An old section.');
    await expect(page.getByTestId('file-old.tex')).toHaveCount(0);
    await page.getByTestId('deleted-file-close').click();
    await expect(page.locator('.cm-content')).toContainText('Written elsewhere.');
    // a later flush does not bring it back
    await page.locator('.cm-line', { hasText: 'Filler one.' }).click();
    await page.keyboard.type('LATER');
    await expect.poll(() => text(request, p.id)).toContain('LATER');
    await page.waitForTimeout(6000); // past the time the server refuses the old document for
    expect((await request.get(`/api/projects/${p.id}/file?path=old.tex`)).status()).toBe(404);
  });

  test('a conflict changes nothing, is said once, and Pull settles it', async ({ page, request }) => {
    const p = await linkedProject(request, `Autopull Conflict ${Date.now()}`);
    await open(page, p.id);
    expect((await request.post(`/api/projects/${p.id}/remote/autopull`, { data: { enabled: true } })).ok()).toBeTruthy();
    await page.reload();
    await open(page, p.id);
    await page.locator('.cm-line', { hasText: 'Written in the browser.' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' MINE');
    await expect.poll(() => text(request, p.id)).toContain('MINE');
    pushElsewhere(p.bare, (t) => t.replace('Written in the browser.', 'Written in the browser. THEIRS'));

    const said = page.locator('.toast').filter({ hasText: 'GitLab and this project changed the same lines in main.tex. Nothing was changed here.' });
    await expect(said).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.cm-content')).toContainText('MINE');
    await expect(page.locator('.cm-content')).not.toContainText('THEIRS');
    await expect(page.getByTestId('gitlab-counts')).toContainText('↓1');

    // the menu keeps saying it; a reload does not say it again
    await page.reload();
    await expect(page.getByTestId('gitlab-counts')).toContainText('↓1');
    await page.getByTestId('branch-menu').click();
    await expect(page.getByTestId('gitlab-autopull-paused')).toContainText('Autopull paused. GitLab and this project changed the same lines in main.tex.');
    await expect(said).toHaveCount(0);

    await page.getByTestId('gitlab-pull-btn').click();
    await expect(page.getByTestId('conflict-dialog')).toBeVisible();
    await page.getByTestId('conflict-keep-both').click();
    await expect(page.locator('.toast').filter({ hasText: 'Kept both' })).toBeVisible();
    await page.getByTestId('file-main.tex').click();
    await expect(page.locator('.cm-content')).toContainText('THEIRS');

    // and it goes on by itself from there
    pushElsewhere(p.bare, (t) => t.replace('Written elsewhere.', 'Written elsewhere. AGAIN'));
    await expect(page.locator('.cm-content')).toContainText('AGAIN', { timeout: 30_000 });
    await page.getByTestId('branch-menu').click();
    await expect(page.getByTestId('gitlab-autopull-paused')).toHaveCount(0);
  });
});
