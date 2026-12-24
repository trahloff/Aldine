import { test, expect } from '../fixtures';
import { startFrom } from './helpers';
import type { Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * GitLab as a second remote provider (Stage A) and Gitea/Forgejo as a third.
 * The app server talks to tests/mock-gitlab.mjs (GITLAB_API_BASE) and
 * tests/mock-gitea.mjs (GITEA_API_BASE), whose projects are real bare repos
 * under .data-e2e-gitlab and .data-e2e-gitea, so clone/push/pull run against
 * actual git. The connection lives server-side (META_DIR=.secrets-e2e), so it
 * carries across tests and runs: every test that needs a state establishes
 * it itself.
 */
const GITLAB = Number(process.env.E2E_GITLAB_PORT || 4921);
const MOCK = `http://localhost:${GITLAB}`;
const AUTH = { authorization: 'Bearer x' };
const GITLAB_DATA = path.resolve(__dirname, '../../../.data-e2e-gitlab');
const BARE = path.join(GITLAB_DATA, 'grp/sub/paper.git');
const GITEA = Number(process.env.E2E_GITEA_PORT || 4923);
const GITEA_MOCK = `http://localhost:${GITEA}`;
const GITEA_DATA = path.resolve(__dirname, '../../../.data-e2e-gitea');
const GITEA_BARE = path.join(GITEA_DATA, 'e2e-user/paper.git');

const git = (args: string[], cwd?: string) =>
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

/** Connect the mock with a PAT, disconnecting first when a previous run left a connection behind. */
async function connectWithToken(page: Page, token = 'e2e-token') {
  const disconnect = page.getByTestId('gitlab-disconnect');
  const tokenInput = page.getByTestId('gitlab-token');
  await expect(disconnect.or(tokenInput)).toBeVisible();
  if (await disconnect.isVisible()) {
    await disconnect.click();
    await expect(tokenInput).toBeVisible();
  }
  await tokenInput.fill(token);
  await page.getByTestId('gitlab-connect').click();
}

async function openFile(page: Page, name: string) {
  await expect(page.getByTestId(`file-${name}`)).toBeVisible();
  await page.getByTestId(`file-${name}`).click();
}

test.describe('remote providers on Home', () => {
  test('Home offers all three git hosts', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('new-menu').click();
    await expect(page.getByTestId('new-from-github')).toBeVisible();
    await expect(page.getByTestId('new-from-gitlab')).toBeVisible();
    await expect(page.getByTestId('new-from-gitea')).toContainText('Clone from Gitea / Forgejo…');
  });

  test('the menu opened before the list of git hosts has arrived still gets them', async ({ page }) => {
    let go = () => {};
    const held = new Promise<void>((r) => { go = r; });
    await page.route('**/api/remotes', async (route) => { await held; await route.continue(); });
    await page.goto('/');
    await page.getByTestId('new-menu').click();
    await expect(page.getByTestId('import-zip')).toBeVisible();
    await expect(page.getByTestId('new-from-github')).toHaveCount(0);
    go();
    for (const host of ['github', 'gitlab', 'gitea']) await expect(page.getByTestId(`new-from-${host}`)).toBeInViewport({ ratio: 1 });
    await page.getByTestId('new-from-gitlab').click();
    await expect(page.getByTestId('gitlab-import')).toBeVisible();
  });

  test('/api/remotes lists all three providers with their labels', async ({ request }) => {
    const res = await request.get('/api/remotes');
    expect(res.ok()).toBeTruthy();
    const list: { id: string; label: string; changeRequestLabel: string; selfHosted: boolean; baseUrlRequired: boolean; oauth: boolean }[] = await res.json();
    expect(list.map((r) => r.id).sort()).toEqual(['gitea', 'github', 'gitlab']);
    expect(Object.fromEntries(list.map((r) => [r.id, r.label]))).toEqual({ gitea: 'Gitea / Forgejo', github: 'GitHub', gitlab: 'GitLab' });
    expect(list.find((r) => r.id === 'gitlab')?.changeRequestLabel).toBe('merge request');
    expect(list.find((r) => r.id === 'gitea')).toMatchObject({ changeRequestLabel: 'pull request', selfHosted: true, baseUrlRequired: true, oauth: false });
  });

  test('the Gitea / Forgejo connect dialog always asks for the instance URL', async ({ page }) => {
    await page.goto('/');
    await startFrom(page, 'new-from-gitea');
    await expect(page.getByTestId('gitea-import')).toBeVisible();
    const disconnect = page.getByTestId('gitea-disconnect');
    const tokenInput = page.getByTestId('gitea-token');
    await expect(disconnect.or(tokenInput)).toBeVisible();
    if (await disconnect.isVisible()) await disconnect.click();
    await expect(tokenInput).toBeVisible();
    // no self-hosted toggle: every instance is one, so the field is there from the start
    await expect(page.getByTestId('gitea-selfhosted-toggle')).toHaveCount(0);
    const baseUrl = page.getByTestId('gitea-baseurl');
    await expect(baseUrl).toBeVisible();
    await expect(baseUrl).toHaveAttribute('placeholder', 'https://codeberg.org');
    // a token without an instance is refused client-side before any request
    await tokenInput.fill('e2e-token');
    await page.getByTestId('gitea-connect').click();
    await expect(page.locator('.toast').filter({ hasText: 'instance URL' })).toBeVisible();
    await expect(tokenInput).toBeVisible();
  });

  test('with GITEA_URL set, the connect form starts from that instance (#317)', async ({ page }) => {
    // the server's answer carries the GITEA_URL default; the e2e server runs without one
    await page.route('**/api/remotes/gitea/status', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), connected: false, login: undefined, baseUrl: undefined, instanceUrl: 'https://git.uni.example' } });
    });
    await page.goto('/');
    await startFrom(page, 'new-from-gitea');
    const baseUrl = page.getByTestId('gitea-baseurl');
    await expect(baseUrl).toHaveValue('https://git.uni.example');
    await expect(baseUrl).toHaveAttribute('placeholder', 'https://git.uni.example');
    await expect(page.getByTestId('gitea-token-page')).toHaveAttribute('href', 'https://git.uni.example/user/settings/applications');
    // still only a default: another instance can be typed over it
    await baseUrl.fill('https://codeberg.org');
    await expect(page.getByTestId('gitea-token-page')).toHaveAttribute('href', 'https://codeberg.org/user/settings/applications');
  });

  test("the token help links to the host's new-token page with the scope filled in", async ({ page }) => {
    const connectForm = async (item: string, p: string) => {
      await page.goto('/');
      await startFrom(page, item);
      const disconnect = page.getByTestId(`${p}-disconnect`);
      const tokenInput = page.getByTestId(`${p}-token`);
      await expect(disconnect.or(tokenInput)).toBeVisible();
      if (await disconnect.isVisible()) await disconnect.click();
      await expect(tokenInput).toBeVisible();
      return page.getByTestId(`${p}-token-page`);
    };
    let link = await connectForm('new-from-github', 'github');
    await expect(link).toHaveText('Create a token on github.com');
    // fine-grained, permissions filled in; a classic repo-scope token is the alternative
    await expect(link).toHaveAttribute('href', 'https://github.com/settings/personal-access-tokens/new?name=Aldine&description=Aldine+sync&administration=write&contents=write&pull_requests=write&members=read');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link.locator('..')).toContainText('Set Resource owner to the account or organisation your papers will live under');
    const classic = page.getByTestId('github-alt-token-page');
    await expect(classic).toHaveText('use a classic token with the repo scope');
    await expect(classic).toHaveAttribute('href', 'https://github.com/settings/tokens/new?scopes=repo&description=Aldine');
    // one repository: a fine-grained token, limited to it
    await page.getByTestId('github-single').click();
    const githubSingle = page.getByTestId('github-single-token-page');
    await expect(githubSingle).toHaveAttribute('href', 'https://github.com/settings/personal-access-tokens/new');
    await expect(githubSingle.locator('..')).toContainText('Create a token on github.com, choose only this repository and give it Contents: read and write.');
    // GitHub Enterprise Server: the same pages, on the instance typed in
    await page.getByTestId('github-single-baseurl').fill('https://github.example.edu/api/v3');
    await expect(githubSingle).toHaveAttribute('href', 'https://github.example.edu/settings/personal-access-tokens/new');
    await page.getByTestId('github-selfhosted-toggle').check();
    await expect(page.getByTestId('github-selfhosted-toggle').locator('..')).toHaveText('Using GitHub Enterprise Server?');
    await page.getByTestId('github-baseurl').fill('https://github.example.edu');
    await expect(link).toHaveText('Create a token on github.example.edu');
    await expect(link).toHaveAttribute('href', 'https://github.example.edu/settings/personal-access-tokens/new?name=Aldine&description=Aldine+sync&administration=write&contents=write&pull_requests=write&members=read');
    await expect(classic).toHaveAttribute('href', 'https://github.example.edu/settings/tokens/new?scopes=repo&description=Aldine');

    link = await connectForm('new-from-gitlab', 'gitlab');
    await expect(link).toHaveAttribute('href', 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Aldine&scopes=api');
    // a self-hosted instance gets its own page, built from the URL typed in
    await page.getByTestId('gitlab-selfhosted-toggle').check();
    await page.getByTestId('gitlab-baseurl').fill('https://gitlab.example.org/');
    await expect(link).toHaveText('Create a token on gitlab.example.org');
    await expect(link).toHaveAttribute('href', 'https://gitlab.example.org/-/user_settings/personal_access_tokens?name=Aldine&scopes=api');
    // the one-repository form links the same way, from its own URL field
    await page.getByTestId('gitlab-single').click();
    const single = page.getByTestId('gitlab-single-token-page');
    await expect(single).toHaveAttribute('href', 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Aldine&scopes=api');
    await page.getByTestId('gitlab-single-baseurl').fill('https://git.example.net');
    await expect(single).toHaveAttribute('href', 'https://git.example.net/-/user_settings/personal_access_tokens?name=Aldine&scopes=api');

    // Gitea / Forgejo has no canonical instance: no link until one is named
    link = await connectForm('new-from-gitea', 'gitea');
    await expect(link).toHaveCount(0);
    await page.getByTestId('gitea-baseurl').fill('https://codeberg.org');
    await expect(link).toHaveAttribute('href', 'https://codeberg.org/user/settings/applications');
  });
});

test.describe('Gitea / Forgejo sync', () => {
  test.describe.configure({ mode: 'serial' });
  let projectId = '';

  test('PAT connect with the instance URL, then import', async ({ page }) => {
    await page.goto('/');
    await startFrom(page, 'new-from-gitea');
    await expect(page.getByTestId('gitea-import')).toBeVisible();
    const disconnect = page.getByTestId('gitea-disconnect');
    const tokenInput = page.getByTestId('gitea-token');
    await expect(disconnect.or(tokenInput)).toBeVisible();
    if (await disconnect.isVisible()) { await disconnect.click(); await expect(tokenInput).toBeVisible(); }
    // GITEA_API_BASE relaxes the https rule for the mock, so an http instance is accepted here
    await page.getByTestId('gitea-baseurl').fill(`http://localhost:${GITEA}`);
    await tokenInput.fill('e2e-token');
    await page.getByTestId('gitea-connect').click();

    await expect(page.getByTestId('gitea-repos')).toBeVisible();
    await expect(page.getByTestId('gitea-import')).toContainText('Connected as e2e-user');
    const repo = page.getByTestId('gitea-repo-e2e-user/paper');
    await expect(repo).toBeVisible();
    // a repository the list does not return is found by its path or URL
    await expect(page.getByTestId('gitea-repo-other-team/shared-paper')).toHaveCount(0);
    await page.getByTestId('gitea-filter').fill(`http://localhost:${GITEA}/other-team/shared-paper.git`);
    await expect(page.getByTestId('gitea-repo-other-team/shared-paper')).toBeVisible();
    await page.getByTestId('gitea-filter').fill('');
    await repo.click();

    await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('gitea-sync')).toBeVisible();
    projectId = new URL(page.url()).pathname.split('/').pop()!;
    expect(projectId).toBeTruthy();
    await openFile(page, 'main.tex');
    await expect(page.locator('.cm-content')).toContainText('Hello from Forgejo');
  });

  test('push reaches the bare repo, a branch and a pull request follow', async ({ page }) => {
    await page.addInitScript(() => {
      (window as any).__opened = [];
      window.open = ((url: string) => { (window as any).__opened.push(url); return null; }) as any;
      // The edit below would auto-typeset ~2s later; the spinner that adds to
      // the Typeset button shifts the toolbar, and the open branch menu closes
      // when it slides out from under the pointer.
      window.localStorage.setItem('aldine.autoTypeset', '0');
    });
    await page.goto(`/p/${projectId}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await openFile(page, 'main.tex');
    const content = page.locator('.cm-content');
    await expect(content).toContainText('Hello from Forgejo');

    const marker = `E2E-MARKER-${Date.now()}`;
    await page.locator('.cm-line', { hasText: 'Hello from Forgejo' }).click();
    await page.keyboard.type(` ${marker}`);
    await expect(content).toContainText(marker);

    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitea-push-btn').click();
    await expect(page.getByTestId('push-dialog')).toContainText('Push to Gitea / Forgejo');
    await expect(page.getByTestId('push-message')).toBeFocused();
    // Escape closes it like every other dialog, and nothing is pushed.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('push-dialog')).toHaveCount(0);
    if (!(await page.getByTestId('branch-list').isVisible())) await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitea-push-btn').click();
    await page.getByTestId('push-message').fill('Add e2e marker');
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pushed to Gitea / Forgejo' })).toBeVisible();
    expect(git(['--git-dir', GITEA_BARE, 'show', 'main:main.tex'])).toContain(marker);

    const chip = page.getByTestId('branch-menu');
    await expect(chip).toContainText('main');
    await chip.click();
    await expect(page.getByTestId('branch-list')).toBeVisible();
    await expect(page.getByTestId('gitea-open-pr')).toHaveCount(0);
    const branch = `feature-${Date.now()}`;
    await page.getByTestId('new-branch').click();
    await page.getByTestId('new-branch-name').fill(branch);
    await page.getByTestId('new-branch-create').click();
    await expect(page.locator('.toast').filter({ hasText: `Created branch ${branch}` })).toBeVisible();
    await expect(chip).toContainText(branch);
    expect(git(['--git-dir', GITEA_BARE, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'])).toContain(branch);

    await chip.click();
    await expect(page.getByTestId('branch-list')).toBeVisible();
    await page.getByTestId('gitea-open-pr').click();
    const dialog = page.getByTestId('pr-dialog');
    await expect(dialog.locator('h2')).toHaveText('Open pull request');
    await expect(dialog).not.toContainText('merge request');
    await page.getByTestId('pr-title').fill('E2E pull request');
    await page.getByTestId('pr-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: /Opened pull request #\d+/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__opened)).toEqual([expect.stringContaining('/pulls/')]);

    const res = await page.request.get(`${GITEA_MOCK}/__pulls`);
    expect(res.ok()).toBeTruthy();
    const list: { repo: string; head: string; base: string; title: string }[] = await res.json();
    // its own branch: a failed earlier attempt may have left a pull request behind
    const mine = list.filter((m) => m.repo === 'e2e-user/paper' && m.title === 'E2E pull request' && m.head === branch);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ head: branch, base: 'main' });
  });

  test('publish dialog lists Gitea / Forgejo and publishes to it', async ({ page, request }) => {
    // a re-run (or retry) must not hit "already exists" on the mock
    await request.get(`${GITEA_MOCK}/__delete/${encodeURIComponent('e2e-user/forge-paper')}`);

    await page.goto('/');
    await page.getByTestId('new-project').click();
    await page.getByTestId('new-project-name').fill('Publish To Forgejo');
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await expect(page.getByTestId('gitea-sync')).toHaveCount(0);

    await page.getByTestId('branch-menu').click();
    await page.getByTestId('remote-publish-open').click();
    const modal = page.getByTestId('remote-publish');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('remote-publish-provider-gitea')).toHaveText('Gitea / Forgejo');
    // the hosts are one tab list: End chooses the last, Home the first
    const hosts = page.getByRole('tablist', { name: 'Git host' });
    const tabs = hosts.getByRole('tab');
    await tabs.first().focus();
    await page.keyboard.press('End');
    await expect(tabs.last()).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.last()).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await page.getByTestId('remote-publish-provider-gitea').click();
    await expect(modal).toContainText('Publish to Gitea / Forgejo');

    const nameInput = page.getByTestId('publish-repo-name');
    await expect(nameInput.or(page.getByTestId('gitea-token'))).toBeVisible();
    if (!(await nameInput.isVisible())) {
      await page.getByTestId('gitea-baseurl').fill(`http://localhost:${GITEA}`);
      await page.getByTestId('gitea-token').fill('e2e-token');
      await page.getByTestId('gitea-connect').click();
    }
    await expect(nameInput).toBeVisible();
    await nameInput.fill('forge-paper');
    await expect(page.getByTestId('publish-submit')).toContainText('Publish to Gitea / Forgejo as forge-paper');
    await page.getByTestId('publish-submit').click();

    await expect(page.locator('.toast').filter({ hasText: 'Published to e2e-user/forge-paper' })).toBeVisible();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('gitea-sync')).toBeVisible();
    expect(git(['--git-dir', path.join(GITEA_DATA, 'e2e-user/forge-paper.git'), 'show', 'main:main.tex'])).toContain('\\documentclass');
  });
});

test.describe('GitLab sync', () => {
  test.describe.configure({ mode: 'serial' });
  let projectId = '';

  test('PAT connect and import of a nested-group project', async ({ page }) => {
    await page.goto('/');
    await startFrom(page, 'new-from-gitlab');
    await expect(page.getByTestId('gitlab-import')).toBeVisible();
    await connectWithToken(page);

    await expect(page.getByTestId('gitlab-repos')).toBeVisible();
    const repo = page.getByTestId('gitlab-repo-grp/sub/paper');
    await expect(repo).toBeVisible();
    await repo.click();

    await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    projectId = new URL(page.url()).pathname.split('/').pop()!;
    expect(projectId).toBeTruthy();

    await openFile(page, 'main.tex');
    await expect(page.locator('.cm-content')).toContainText('Hello from GitLab');
  });

  test('push carries an edit to the bare repo, pull brings an external commit back', async ({ page }) => {
    // poll every second instead of every 90 (the server's fetch TTL is 1 s under e2e)
    await page.addInitScript(() => localStorage.setItem('aldine.remotePollMs', '1000'));
    await page.goto(`/p/${projectId}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await openFile(page, 'main.tex');
    const content = page.locator('.cm-content');
    await expect(content).toContainText('Hello from GitLab');

    // clicking the line lands the caret after its last character
    const marker = `E2E-MARKER-${Date.now()}`;
    await page.locator('.cm-line', { hasText: 'Hello from GitLab' }).click();
    await page.keyboard.type(` ${marker}`);
    await expect(content).toContainText(marker);

    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-push-btn').click();
    await expect(page.getByTestId('push-dialog')).toBeVisible();
    await page.getByTestId('push-message').fill('Add e2e marker');
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pushed to GitLab' })).toBeVisible();
    expect(git(['--git-dir', BARE, 'show', 'main:main.tex'])).toContain(marker);

    // an external commit on the host, then Pull shows it in the open editor
    const external = `External edit ${Date.now()}`;
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-gitlab-'));
    try {
      git(['clone', '-q', BARE, `${work}/clone`]);
      const file = path.join(work, 'clone', 'main.tex');
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('\\end{document}', `${external}\n\\end{document}`));
      git(['add', '-A'], `${work}/clone`);
      git(['-c', 'user.email=e2e@aldine.dev', '-c', 'user.name=e2e', 'commit', '-q', '-m', 'external'], `${work}/clone`);
      git(['push', '-q', 'origin', 'main'], `${work}/clone`);
    } finally { fs.rmSync(work, { recursive: true, force: true }); }

    // nobody clicks anything: the open editor notices the new commit by itself
    await expect(page.getByTestId('gitlab-counts')).toContainText('↓1', { timeout: 15_000 });
    // with a commit waiting, Pull sits beside the pill without opening anything
    await expect(page.getByTestId('gitlab-sync-action')).toHaveText('Pull');
    await expect(page.getByTestId('gitlab-sync-action')).toHaveClass(/btn--primary/);
    await expect(page.locator('.toast').filter({ hasText: '1 new commit on GitLab' })).toBeVisible();
    await page.getByTestId('gitlab-pull-toast').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pulled from GitLab' })).toBeVisible();
    await expect(page.getByTestId('gitlab-counts')).toHaveCount(0);
    await expect(page.getByTestId('gitlab-sync-action')).toHaveCount(0);
    await expect(content).toContainText(external);
    await expect(content).toContainText(marker);
  });

  test('an expired token: the pill offers Reconnect, and a new token brings sync back', async ({ page, request }) => {
    expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-expiring' } })).ok()).toBeTruthy();
    await request.get(`${MOCK}/__revoke?token=e2e-expiring`);
    try {
      await page.goto(`/p/${projectId}`);
      await expect(page.getByTestId('editor-shell')).toBeVisible();
      // the host's branch list is the first call that meets the refused token
      const reconnect = page.getByTestId('gitlab-reconnect');
      await expect(reconnect).toBeVisible();
      await expect(reconnect).toHaveAttribute('data-tip', 'GitLab rejected your token (e2e-user). Reconnect to keep syncing.');

      await reconnect.click();
      await expect(page.getByTestId('gitlab-access-dialog')).toBeVisible();
      await expect(page.getByTestId('gitlab-access-rejected')).toContainText('GitLab rejected your token');
      await expect(page.getByTestId('gitlab-access-source')).toHaveText("e2e-user, with your account's token");
      await page.getByTestId('gitlab-access-connect').click();
      await page.getByTestId('gitlab-token').fill('e2e-token');
      await page.getByTestId('gitlab-connect').click();
      await expect(page.locator('.toast').filter({ hasText: 'Connected your GitLab account' })).toBeVisible();
      await expect(page.getByTestId('gitlab-access-rejected')).toHaveCount(0);
      await page.getByTestId('gitlab-access-dialog').getByRole('button', { name: 'Close', exact: true }).click();
      await expect(reconnect).toHaveCount(0);

      // the branch list answers again with the new token
      await page.getByTestId('branch-menu').click();
      await expect(page.getByTestId('gitlab-branch-main')).toBeVisible();
      await expect(page.getByTestId('gitlab-token-rejected')).toHaveCount(0);
    } finally {
      await request.get(`${MOCK}/__revoke?clear=1`);
    }
  });

  test("the owner gives the project its own token, which syncs ahead of the account's", async ({ page, request }) => {
    try {
      await page.goto(`/p/${projectId}`);
      await expect(page.getByTestId('editor-shell')).toBeVisible();
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('gitlab-access').click();
      await expect(page.getByTestId('gitlab-access-source')).toHaveText("e2e-user, with your account's token");

      // a token the host refuses is not stored
      await page.getByTestId('gitlab-project-token-add').click();
      await expect(page.getByTestId('gitlab-project-token-page')).toHaveAttribute('href', 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Aldine&scopes=api');
      await page.getByTestId('gitlab-project-token').fill('bad');
      await page.getByTestId('gitlab-project-token-save').click();
      await expect(page.locator('.toast').filter({ hasText: 'That token was rejected by GitLab' })).toBeVisible();
      await expect(page.getByTestId('gitlab-project-token-login')).toHaveCount(0);

      await page.getByTestId('gitlab-project-token').fill('e2e-project');
      await page.getByTestId('gitlab-project-token-save').click();
      await expect(page.getByTestId('gitlab-project-token-login')).toHaveText('Token of e2e-user');
      await expect(page.getByTestId('gitlab-access-source')).toHaveText("e2e-user, with this project's token");
      expect(await (await request.get(`/api/projects/${projectId}/remote/access`)).json()).toEqual({
        provider: 'gitlab', source: 'project', login: 'e2e-user', projectToken: { login: 'e2e-user' },
      });

      // the project's token expiring is told apart from the account's
      await request.get(`${MOCK}/__revoke?token=e2e-project`);
      await page.reload();
      await expect(page.getByTestId('gitlab-reconnect')).toHaveAttribute('data-tip', "GitLab rejected this project's token. Replace it to keep syncing.");
      await page.getByTestId('gitlab-reconnect').click();
      await page.getByTestId('gitlab-project-token-remove').click();
      await expect(page.locator('.toast').filter({ hasText: "Removed this project's token" })).toBeVisible();
      await expect(page.getByTestId('gitlab-access-source')).toHaveText("e2e-user, with your account's token");
      await expect(page.getByTestId('gitlab-project-token-add')).toBeVisible();
      await page.getByTestId('gitlab-access-dialog').getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByTestId('gitlab-reconnect')).toHaveCount(0);
      expect((await (await request.get(`/api/projects/${projectId}/remote/access`)).json()).projectToken).toBeNull();
    } finally {
      await request.get(`${MOCK}/__revoke?clear=1`);
    }
  });

  test('create a branch, then open a merge request from it', async ({ page }) => {
    // the app hands the new request to window.open; capture instead of opening a tab
    await page.addInitScript(() => {
      (window as any).__opened = [];
      window.open = ((url: string) => { (window as any).__opened.push(url); return null; }) as any;
    });
    await page.goto(`/p/${projectId}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();

    const chip = page.getByTestId('branch-menu');
    await expect(chip).toContainText('main');
    await chip.click();
    await expect(page.getByTestId('branch-list')).toBeVisible();
    await expect(page.getByTestId('gitlab-open-pr')).toHaveCount(0); // nothing to merge from the default branch
    await page.getByTestId('new-branch').click();
    await page.getByTestId('new-branch-name').fill('feature-x');
    await page.getByTestId('new-branch-create').click();
    await expect(page.locator('.toast').filter({ hasText: 'Created branch feature-x' })).toBeVisible();
    await expect(chip).toContainText('feature-x');
    expect(git(['--git-dir', BARE, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'])).toContain('feature-x');

    await chip.click();
    await expect(page.getByTestId('branch-list')).toBeVisible();
    await expect(page.getByTestId('gitlab-branch-feature-x')).toBeVisible();
    await page.getByTestId('gitlab-open-pr').click();
    const dialog = page.getByTestId('pr-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('h2')).toHaveText('Open merge request');
    await expect(dialog).not.toContainText('pull request');
    await page.getByTestId('pr-title').fill('E2E merge request');
    await page.getByTestId('pr-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: /Opened merge request #\d+/ })).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as any).__opened)).toEqual([expect.stringContaining('/merge_requests/')]);

    const res = await page.request.get(`${MOCK}/__merge_requests`, { headers: AUTH });
    expect(res.ok()).toBeTruthy();
    const mrs: { project: string; source_branch: string; target_branch: string; title: string }[] = await res.json();
    const mine = mrs.filter((m) => m.project === 'grp/sub/paper' && m.title === 'E2E merge request');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ source_branch: 'feature-x', target_branch: 'main' });
  });

  test('a collaborator who is not the owner cannot start a branch on the host', async ({ page }) => {
    // This suite runs without accounts, where everyone owns everything; the
    // browser is told it is a signed-in collaborator instead.
    await page.route('**/api/auth/me', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), authEnabled: true, user: { id: 'member', email: 'member@test.com', name: 'Member' } } });
    });
    await page.route(`**/api/projects/${projectId}`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), isOwner: false, isMember: true } });
    });
    await page.goto(`/p/${projectId}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await page.getByTestId('branch-menu').click();
    await expect(page.getByTestId('branch-list')).toBeVisible();
    await expect(page.getByTestId('gitlab-pull-btn')).toBeEnabled(); // members still sync
    await expect(page.getByTestId('new-branch')).toBeDisabled();
    await expect(page.getByTestId('new-branch-blocked')).toHaveText('Only the project owner can start a branch on GitLab, because it becomes the branch this project tracks for everyone.');
    await expect(page.getByTestId('new-branch-name')).toHaveCount(0);
    // The editor keeps polling the project; an answer still in flight when
    // the test ends must not reach the next one.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('switching the tracked branch asks first, and waits for a pull when the host has newer commits', async ({ page, request }) => {
    const from: string = (await (await request.get(`/api/projects/${projectId}/remote/branches`)).json()).current;
    const to = `switch-${Date.now()}`;
    const external = `external-${Date.now()}.tex`;
    // someone else pushes to the tracked branch, and a branch to switch to appears
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-gitlab-'));
    try {
      git(['clone', '-q', BARE, `${work}/clone`]);
      const clone = `${work}/clone`;
      git(['push', '-q', 'origin', `origin/main:refs/heads/${to}`], clone);
      git(['checkout', '-q', '-B', from, `origin/${from}`], clone);
      fs.writeFileSync(path.join(clone, external), 'from elsewhere\n');
      git(['add', '-A'], clone);
      git(['-c', 'user.email=e2e@aldine.dev', '-c', 'user.name=e2e', 'commit', '-q', '-m', 'external'], clone);
      git(['push', '-q', 'origin', from], clone);
    } finally { fs.rmSync(work, { recursive: true, force: true }); }

    // an auto-typeset after the edit shifts the toolbar and closes the open branch menu
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
    await page.goto(`/p/${projectId}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await openFile(page, 'main.tex');
    const content = page.locator('.cm-content');
    const marker = `UNPUSHED-${Date.now()}`;
    await page.locator('.cm-line').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(` % ${marker}`);
    await expect(content).toContainText(marker);

    const chip = page.getByTestId('branch-menu');
    const pick = async () => {
      await chip.click();
      await expect(page.getByTestId('branch-list')).toBeVisible();
      await page.getByTestId(`gitlab-branch-${to}`).click();
      await expect(page.getByTestId('dialog-title')).toHaveText(`Switch the whole project to ${to}?`);
      await expect(page.getByTestId('dialog-message')).toHaveText("Everyone's open files will change.");
    };
    // asked first: Cancel changes nothing
    await pick();
    await page.getByTestId('dialog-cancel').click();
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);
    await expect(chip).toContainText(from);

    // the host has a commit main lacks and main one the host lacks: refused, work kept
    await pick();
    await page.getByTestId('dialog-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: `GitLab has newer commits on ${from}. Pull first, then switch.` })).toBeVisible();
    await expect(chip).toContainText(from);
    await expect(content).toContainText(marker);
    expect(git(['--git-dir', BARE, 'show', `${from}:main.tex`])).not.toContain(marker);

    // Pull from the toast, then the switch goes through and the work is on the host
    await page.getByTestId('gitlab-pull-first').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pulled from GitLab' })).toBeVisible();
    await pick();
    await page.getByTestId('dialog-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: `Switched to ${to}` })).toBeVisible();
    await expect(chip).toContainText(to);
    expect(git(['--git-dir', BARE, 'show', `${from}:main.tex`])).toContain(marker);
    expect(git(['--git-dir', BARE, 'show', `${from}:${external}`])).toContain('from elsewhere');
  });

  test('a switch is done at once; how the push of the last changes ended is said later', async ({ page, request }) => {
    const { current, branches } = await (await request.get(`/api/projects/${projectId}/remote/branches`)).json();
    const to = branches.find((b: string) => b !== current);
    let state = 'pushing';
    await page.route('**/remote/switch-branch', (r) => r.fulfill({ json: { ok: true, branch: to, late: 'my-version-x' } }));
    await page.route('**/remote/late-push?**', (r) => r.fulfill({ json: { state } }));
    await page.goto(`/p/${projectId}`);
    const chip = page.getByTestId('branch-menu');
    await chip.click();
    await page.getByTestId(`gitlab-branch-${to}`).click();
    await page.getByTestId('dialog-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: `Switched to ${to}. The last changes to ${current} are still being pushed` })).toBeVisible();
    await expect(chip).not.toContainText('…');
    state = 'stays';
    await expect(page.locator('.toast').filter({ hasText: `The branch my-version-x stays because someone is using it` })).toBeVisible();
    await expect(page.getByTestId('switch-open-late')).toBeVisible();
  });

  test('with manual commits, a pull and a branch switch ask for a message for the waiting edits', async ({ page, request }) => {
    expect((await request.patch(`/api/projects/${projectId}`, { data: { manualCommits: true } })).ok()).toBeTruthy();
    try {
      const from: string = (await (await request.get(`/api/projects/${projectId}/remote/branches`)).json()).current;
      const to = `manual-${Date.now()}`;
      const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-gitlab-'));
      try {
        git(['clone', '-q', BARE, `${work}/clone`]);
        git(['push', '-q', 'origin', `origin/${from}:refs/heads/${to}`], `${work}/clone`);
      } finally { fs.rmSync(work, { recursive: true, force: true }); }

      await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
      await page.goto(`/p/${projectId}`);
      await expect(page.getByTestId('gitlab-sync')).toBeVisible();
      await openFile(page, 'main.tex');
      // read-only until it has loaded
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      const content = page.locator('.cm-content');
      const typeNote = async (text: string) => {
        await page.locator('.cm-line').first().click();
        await page.keyboard.press('End');
        await page.keyboard.type(` % ${text}`);
        await expect(content).toContainText(text);
      };
      const chip = page.getByTestId('branch-menu');

      await typeNote('WAITING-BEFORE-PULL');
      await chip.click();
      await page.getByTestId('gitlab-pull-btn').click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Commit 1 waiting file before pulling');
      await page.getByTestId('dialog-input').fill('Note before pulling');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.locator('.toast').filter({ hasText: 'Pulled from GitLab' })).toBeVisible();
      const log = await (await request.get(`/api/projects/${projectId}/log?branch=main`)).json() as Array<{ message: string }>;
      expect(log[0].message).toBe('Note before pulling');

      const marker = `WAITING-BEFORE-SWITCH-${Date.now()}`;
      await typeNote(marker);
      await chip.click();
      await page.getByTestId(`gitlab-branch-${to}`).click();
      await expect(page.getByTestId('dialog-title')).toHaveText(`Switch the whole project to ${to}?`);
      await page.getByTestId('dialog-confirm').click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Commit 1 waiting file before switching branch');
      await page.getByTestId('dialog-input').fill('Note before switching');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.locator('.toast').filter({ hasText: `Switched to ${to}` })).toBeVisible();
      await expect(chip).toContainText(to);
      expect(git(['--git-dir', BARE, 'log', '-1', '--format=%s', from]).trim()).toBe('Note before switching');
      expect(git(['--git-dir', BARE, 'show', `${from}:main.tex`])).toContain(marker);
    } finally {
      await request.patch(`/api/projects/${projectId}`, { data: { manualCommits: false } });
    }
  });

  test('clone one repository with its own token, which stays with that project', async ({ page, request }) => {
    expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } })).ok()).toBeTruthy();
    await page.goto('/');
    await startFrom(page, 'new-from-gitlab');
    await expect(page.getByTestId('gitlab-import')).toBeVisible();
    await page.getByTestId('gitlab-single').click();
    // a pasted web URL is read as its path
    await page.getByTestId('gitlab-single-repo').fill(`${MOCK}/grp/sub/paper`);
    await page.getByTestId('gitlab-single-token').fill('e2e-single');
    await page.getByTestId('gitlab-single-clone').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible({ timeout: 30_000 });
    const id = new URL(page.url()).pathname.split('/').pop()!;
    expect(await (await request.get(`/api/projects/${id}/remote/access`)).json()).toMatchObject({ source: 'project', projectToken: { login: 'e2e-user' } });
    // the account connection is untouched: revoking the single token leaves it working
    await request.get(`${MOCK}/__revoke?token=e2e-single`);
    try {
      expect((await request.get('/api/remotes/gitlab/repos')).ok()).toBeTruthy();
      expect((await request.get(`/api/projects/${id}/remote/branches`)).status()).toBe(401);
    } finally {
      await request.get(`${MOCK}/__revoke?clear=1`);
    }
  });

  test('Replace token in the clone dialog swaps the account connection in place', async ({ page }) => {
    await page.goto('/');
    await startFrom(page, 'new-from-gitlab');
    await connectWithToken(page);
    await expect(page.getByTestId('gitlab-repo-grp/sub/paper')).toBeVisible();
    await page.getByTestId('gitlab-replace-token').click();
    await page.getByTestId('gitlab-token').fill('bad');
    await page.getByTestId('gitlab-connect').click();
    await expect(page.locator('.toast').filter({ hasText: 'That token was rejected by GitLab' })).toBeVisible();
    await page.getByTestId('gitlab-token').fill('e2e-token-2');
    await page.getByTestId('gitlab-connect').click();
    await expect(page.getByTestId('gitlab-token')).toHaveCount(0);
    await expect(page.getByTestId('gitlab-repo-grp/sub/paper')).toBeVisible();
  });

  test('publish dialog offers both hosts and publishes to GitLab', async ({ page, request }) => {
    // a re-run (or retry) must not hit "has already been taken" on the mock
    await request.delete(`${MOCK}/projects/${encodeURIComponent('e2e-user/my-new-paper')}`, { headers: AUTH });

    await page.goto('/');
    await page.getByTestId('new-project').click();
    await page.getByTestId('new-project-name').fill('Publish To GitLab');
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    await expect(page.getByTestId('gitlab-sync')).toHaveCount(0);

    await page.getByTestId('branch-menu').click();
    await page.getByTestId('remote-publish-open').click();
    const modal = page.getByTestId('remote-publish');
    await expect(modal).toBeVisible();
    await expect(page.getByTestId('remote-publish-provider-github')).toBeVisible();
    await expect(page.getByTestId('remote-publish-provider-gitlab')).toBeVisible();
    await page.getByTestId('remote-publish-provider-gitlab').click();
    await expect(modal).toContainText('Publish to GitLab');

    // connected from the import test on the same server; a fresh .secrets-e2e needs the token again
    const nameInput = page.getByTestId('publish-repo-name');
    await expect(nameInput.or(page.getByTestId('gitlab-token'))).toBeVisible();
    if (!(await nameInput.isVisible())) {
      await page.getByTestId('gitlab-token').fill('e2e-token');
      await page.getByTestId('gitlab-connect').click();
    }
    await expect(nameInput).toBeVisible();
    // a long name is cut short inside the dialog, not pushed past its edge with Cancel
    const long = `a-very${'-very'.repeat(15)}-long-name`;
    await nameInput.fill(long);
    const submit = page.getByTestId('publish-submit');
    await expect(submit).toHaveAttribute('title', `Publish to GitLab as ${long}`);
    const box = (await modal.boundingBox())!;
    for (const b of [await submit.boundingBox(), await modal.getByRole('button', { name: 'Cancel' }).boundingBox()]) {
      expect(b!.x).toBeGreaterThanOrEqual(box.x);
      expect(b!.x + b!.width).toBeLessThanOrEqual(box.x + box.width);
    }
    await nameInput.fill('my-new-paper');
    await expect(page.getByTestId('publish-submit')).toContainText('Publish to GitLab as my-new-paper');
    await page.getByTestId('publish-submit').click();

    await expect(page.locator('.toast').filter({ hasText: 'Published to e2e-user/my-new-paper' })).toBeVisible();
    await expect(modal).toHaveCount(0);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();

    const created = await request.get(`${MOCK}/projects/${encodeURIComponent('e2e-user/my-new-paper')}`, { headers: AUTH });
    expect(created.status()).toBe(200);
    expect((await created.json()).path_with_namespace).toBe('e2e-user/my-new-paper');
    expect(git(['--git-dir', path.join(GITLAB_DATA, 'e2e-user/my-new-paper.git'), 'show', 'main:main.tex'])).toContain('\\documentclass');
  });

  test('Publish opens from the nudge and the palette, and a failed first push still links the project', async ({ page, request }) => {
    await request.delete(`${MOCK}/projects/${encodeURIComponent('e2e-user/push-fails')}`, { headers: AUTH });
    await page.goto('/');
    await page.getByTestId('new-project').click();
    await page.getByTestId('new-project-name').fill('Push Fails');
    await page.getByTestId('create-project').click();
    await expect(page.getByTestId('editor-shell')).toBeVisible();

    // the one-time nudge carries the way to Publish
    const modal = page.getByTestId('remote-publish');
    await page.getByTestId('remote-nudge-publish').click();
    await expect(modal).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
    // and the palette finds it by the host's name
    await page.getByTestId('palette-open').click();
    await page.getByTestId('palette-input').fill('gitlab');
    await expect(page.getByTestId('palette-item-remote-publish')).toHaveText(/Publish to a git host…/);
    await page.getByTestId('palette-item-remote-publish').click();
    await expect(modal).toBeVisible();

    await page.getByTestId('remote-publish-provider-gitlab').click();
    const nameInput = page.getByTestId('publish-repo-name');
    await expect(nameInput.or(page.getByTestId('gitlab-token'))).toBeVisible();
    if (!(await nameInput.isVisible())) {
      await page.getByTestId('gitlab-token').fill('e2e-token');
      await page.getByTestId('gitlab-connect').click();
    }
    await nameInput.fill('push-fails');
    await request.get(`${MOCK}/__failpush?on=1`);
    try {
      await page.getByTestId('publish-submit').click();
      // linked although the push failed: the dialog closes onto the synced pill
      await expect(page.locator('.toast').filter({ hasText: 'Repository created but the first push failed' })).toBeVisible();
      await expect(modal).toHaveCount(0);
      await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    } finally {
      await request.get(`${MOCK}/__failpush?on=0`);
    }
    // the toast's Push opens the push dialog, and this time it lands
    await page.getByTestId('publish-push-retry').click();
    await expect(page.getByTestId('push-dialog')).toBeVisible();
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pushed to GitLab' })).toBeVisible();
    expect(git(['--git-dir', path.join(GITLAB_DATA, 'e2e-user/push-fails.git'), 'show', 'main:main.tex'])).toContain('\\documentclass');
  });

  test('a malformed self-hosted URL is refused with a toast', async ({ page }) => {
    await page.goto('/');
    await startFrom(page, 'new-from-gitlab');
    await expect(page.getByTestId('gitlab-import')).toBeVisible();

    const disconnect = page.getByTestId('gitlab-disconnect');
    const tokenInput = page.getByTestId('gitlab-token');
    await expect(disconnect.or(tokenInput)).toBeVisible();
    if (await disconnect.isVisible()) await disconnect.click();
    await expect(tokenInput).toBeVisible();

    await expect(page.getByTestId('gitlab-baseurl')).toHaveCount(0);
    await page.getByTestId('gitlab-selfhosted-toggle').check();
    // GITLAB_API_BASE relaxes the https rule for the mock, so a value that is
    // not a URL at all is what the server still refuses here
    await page.getByTestId('gitlab-baseurl').fill('not a url');
    await tokenInput.fill('e2e-token');
    await page.getByTestId('gitlab-connect').click();

    await expect(page.locator('.toast').filter({ hasText: 'URL' })).toBeVisible();
    await expect(tokenInput).toBeVisible(); // still disconnected
    await expect(page.getByTestId('gitlab-repos')).toHaveCount(0);
  });
});

/** A new project published to the mock GitLab through the API; `bare` is the repository the mock keeps for it. */
async function publishToGitlab(request: import('@playwright/test').APIRequestContext, name: string) {
  expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } })).ok()).toBeTruthy();
  const id: string = (await (await request.post('/api/projects', { data: { name } })).json()).id;
  const res = await request.post(`/api/projects/${id}/remote/link`, { data: { provider: 'gitlab', name: name.replace(/\s+/g, '-') } });
  expect(res.ok(), await res.text()).toBeTruthy();
  const fullName: string = (await res.json()).remote.fullName;
  return { id, fullName, bare: path.join(GITLAB_DATA, `${fullName}.git`) };
}

/** A commit on the host's main, as a co-author working elsewhere would push it. */
function hostCommit(bare: string, file: string, edit: (text: string) => string) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-e2e-host-'));
  try {
    git(['clone', '-q', bare, `${work}/clone`]);
    const abs = path.join(work, 'clone', file);
    fs.writeFileSync(abs, edit(fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : ''));
    git(['add', '-A'], `${work}/clone`);
    git(['-c', 'user.email=e2e@aldine.dev', '-c', 'user.name=e2e', 'commit', '-q', '-m', `elsewhere: ${file}`], `${work}/clone`);
    git(['push', '-q', 'origin', 'main'], `${work}/clone`);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

/** main.tex here, with `mark` at the end of the \begin{document} line: the line hostCommit edits too. */
async function localEdit(request: import('@playwright/test').APIRequestContext, id: string, mark: string) {
  const cur = await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
  const res = await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: cur.replace(/\\begin\{document\}[^\n]*/, `\\begin{document} % ${mark}`) } });
  expect(res.ok()).toBeTruthy();
}

test.describe('sync failures, conflicts and where to publish', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(async ({ page }) => {
    // an auto-typeset shifts the toolbar and closes an open branch menu
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
  });

  test('a pull conflict: the owner keeps both versions, a member is told who can settle it', async ({ page, request }) => {
    const p = await publishToGitlab(request, `Conflict ${Date.now()}`);
    const stamp = Date.now();
    await localEdit(request, p.id, `LOCAL-${stamp}`);
    hostCommit(p.bare, 'main.tex', (t) => t.replace(/\\begin\{document\}[^\n]*/, `\\begin{document} % REMOTE-${stamp}`));

    await page.goto(`/p/${p.id}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await openFile(page, 'main.tex');
    const content = page.locator('.cm-content');
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-pull-btn').click();
    const dialog = page.getByTestId('conflict-dialog');
    await expect(dialog).toContainText("Everyone's changes not yet on GitLab and GitLab's newer commits change the same lines in:");
    await expect(dialog.locator('.conflict__list')).toContainText('main.tex');
    const keepAs = (await page.getByTestId('conflict-keep-note').locator('strong').textContent())!;
    expect(keepAs).toMatch(/^my-version-\d{4}-\d{2}-\d{2}(-\d+)?$/);
    // one way out: nothing that drops main without keeping it
    await expect(page.getByTestId('conflict-take-remote')).toHaveCount(0);
    await expect(page.getByTestId('conflict-dialog').getByRole('button')).toHaveText(['Cancel', 'Keep both']);

    await page.getByTestId('conflict-keep-both').click();
    await expect(page.locator('.toast').filter({ hasText: `Kept both: main has GitLab's version, and everyone's changes not yet on GitLab are on ${keepAs}` })).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(content).toContainText(`REMOTE-${stamp}`);
    await expect(content).not.toContainText(`LOCAL-${stamp}`);
    // the version main had is a branch only this server has
    expect(await (await request.get(`/api/projects/${p.id}/file?branch=${encodeURIComponent(keepAs)}&path=main.tex`)).text()).toContain(`LOCAL-${stamp}`);
    expect(git(['--git-dir', p.bare, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'])).not.toContain('my-version');
    await page.getByTestId('branch-menu').click();
    await expect(page.getByTestId('branch-list')).toContainText('Only on this server');
    await page.getByTestId(`branch-${keepAs}`).click();
    await expect(page.getByTestId('branch-menu')).toContainText(keepAs);
    await expect(content).toContainText(`LOCAL-${stamp}`);

    // a member cannot change main for everyone: a sentence instead of the two buttons
    await localEdit(request, p.id, `LOCAL2-${stamp}`);
    hostCommit(p.bare, 'main.tex', (t) => t.replace(/\\begin\{document\}[^\n]*/, `\\begin{document} % REMOTE2-${stamp}`));
    await page.route('**/api/auth/me', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), authEnabled: true, user: { id: 'member', email: 'member@test.com', name: 'Member' } } });
    });
    await page.route(`**/api/projects/${p.id}`, async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...(await res.json()), isOwner: false, isMember: true } });
    });
    await page.goto(`/p/${p.id}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-pull-btn').click();
    await expect(page.getByTestId('conflict-owner-note')).toHaveText("Only the project owner can settle this, by keeping both versions. Until then your edits stay saved on this server, and Pull stops at this conflict again.");
    await expect(page.getByTestId('conflict-keep-both')).toHaveCount(0);
    await expect(page.getByTestId('conflict-take-remote')).toHaveCount(0);
    await page.getByTestId('conflict-dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByTestId('conflict-dialog')).toHaveCount(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('the push dialog says what goes: saved checkpoints need no message, edits not yet saved get one', async ({ page, request }) => {
    const p = await publishToGitlab(request, `Push Dialog ${Date.now()}`);
    const stamp = Date.now();
    await localEdit(request, p.id, `SAVED-${stamp}`);
    expect((await (await request.post(`/api/projects/${p.id}/commit`, { data: { branch: 'main', message: 'e2e checkpoint' } })).json()).committed).toBe(true);

    await page.goto(`/p/${p.id}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-push-btn').click();
    const dialog = page.getByTestId('push-dialog');
    await expect(page.getByTestId('push-summary')).toHaveText('Pushes 1 saved checkpoint to GitLab.');
    await expect(page.getByTestId('push-message')).toHaveCount(0);
    await expect(page.getByTestId('push-confirm')).toHaveText('Push');
    await expect(page.getByTestId('push-confirm')).toBeFocused();
    await expect(page.getByTestId('push-commit-mode')).toContainText('set Commit changes to Manual in Settings');
    // it points at the setting
    await page.getByTestId('push-open-settings').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('settings-commit-mode')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('settings-commit-mode')).toHaveCount(0);

    // an edit not yet in a checkpoint: the message names that edit alone
    await localEdit(request, p.id, `WAITING-${stamp}`);
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-push-btn').click();
    await expect(page.getByTestId('push-message')).toBeFocused();
    await expect(page.getByTestId('push-summary')).toHaveText('Your message names only the edits not yet saved as a checkpoint (1 file). The saved checkpoint before them goes as it is.');
    await expect(page.getByTestId('push-confirm')).toHaveText('Commit & push');
    await page.getByTestId('push-message').fill('Name the waiting edit');
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pushed to GitLab' })).toBeVisible();
    expect(git(['--git-dir', p.bare, 'log', '-2', '--format=%s', 'main']).trim().split('\n')).toEqual(['Name the waiting edit', 'e2e checkpoint']);
  });

  test('a push the host refuses offers Pull, and an open merge request is linked', async ({ page, request }) => {
    await page.addInitScript(() => {
      (window as any).__opened = [];
      window.open = ((url: string) => { (window as any).__opened.push(url); return null; }) as any;
    });
    const p = await publishToGitlab(request, `Refused ${Date.now()}`);
    const stamp = Date.now();
    hostCommit(p.bare, 'elsewhere.tex', () => `from elsewhere ${stamp}\n`);
    await localEdit(request, p.id, `MINE-${stamp}`);

    await page.goto(`/p/${p.id}`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('gitlab-push-btn').click();
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'GitLab has newer commits on main. Pull first, then push.' })).toBeVisible();
    // the pill looks again at once: Pull, not Push
    await expect(page.getByTestId('gitlab-sync-action')).toHaveText('Pull');
    await page.getByTestId('gitlab-pull-first').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pulled from GitLab' })).toBeVisible();
    await expect(page.getByTestId('gitlab-sync-action')).toHaveText('Push');
    await page.getByTestId('gitlab-sync-action').click();
    await page.getByTestId('push-confirm').click();
    await expect(page.locator('.toast').filter({ hasText: 'Pushed to GitLab' })).toBeVisible();
    expect(git(['--git-dir', p.bare, 'show', 'main:main.tex'])).toContain(`MINE-${stamp}`);

    // a merge request already open is linked instead of the host's JSON
    const branch = `review-${stamp}`;
    await page.getByTestId('branch-menu').click();
    await page.getByTestId('new-branch').click();
    await page.getByTestId('new-branch-name').fill(branch);
    await page.getByTestId('new-branch-create').click();
    await expect(page.getByTestId('branch-menu')).toContainText(branch);
    for (const round of [1, 2]) {
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('gitlab-open-pr').click();
      await page.getByTestId('pr-title').fill(`E2E review ${round}`);
      await page.getByTestId('pr-confirm').click();
    }
    const open = page.locator('.toast').filter({ hasText: new RegExp(`A merge request from ${branch} into main is already open: #\\d+\\.`) });
    await expect(open).toBeVisible();
    await expect(page.locator('.toast').filter({ hasText: 'GitLab API' })).toHaveCount(0);
    await page.getByTestId('gitlab-open-existing').click();
    await expect.poll(() => page.evaluate(() => (window as any).__opened)).toEqual([expect.stringContaining('/-/merge_requests/'), expect.stringContaining('/-/merge_requests/')]);
  });

  test('nobody can sync: the menu says so with Git access, and Disconnect warns first', async ({ page, request }) => {
    const projectName = `Nobody ${Date.now()}`;
    const p = await publishToGitlab(request, projectName);
    expect((await request.post(`/api/projects/${p.id}/remote/autopush`, { data: { enabled: true } })).ok()).toBeTruthy();
    try {
      await page.goto(`/p/${p.id}`);
      await expect(page.getByTestId('gitlab-sync')).toBeVisible();
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('gitlab-access').click();
      await page.getByTestId('gitlab-access-disconnect').click();
      // the projects linked with this account are named, newest first
      await expect(page.getByTestId('dialog-title')).toHaveText('Disconnect your GitLab account?');
      await expect(page.getByTestId('dialog-message')).toContainText(`linked with it: ${projectName}`);
      await expect(page.getByTestId('dialog-message')).toContainText('People without their own GitLab connection can no longer sync');
      await expect(page.getByTestId('dialog-message')).toContainText('and autopush stops');
      await page.getByTestId('dialog-confirm').click();
      await expect(page.locator('.toast').filter({ hasText: 'Disconnected your GitLab account' })).toBeVisible();
      await page.getByTestId('gitlab-access-dialog').getByRole('button', { name: 'Close', exact: true }).click();

      // instead of "Checking GitLab…" forever
      await expect(page.getByTestId('gitlab-connect-pill')).toBeVisible();
      await page.getByTestId('branch-menu').click();
      await expect(page.getByTestId('gitlab-state')).toHaveText("Nobody's GitLab account can sync this project");
      await expect(page.getByTestId('gitlab-autopush-paused')).toHaveText("Autopush paused. Nobody's GitLab account can sync this project, so nothing is pushed.");
      await page.getByTestId('gitlab-no-connection-access').click();
      await expect(page.getByTestId('gitlab-access-dialog')).toBeVisible();
      await page.getByTestId('gitlab-access-connect').click();
      await page.getByTestId('gitlab-token').fill('e2e-token');
      await page.getByTestId('gitlab-connect').click();
      // exact: "Disconnected your GitLab account" may still be up and contains these words
      await expect(page.locator('.toast').filter({ hasText: /^Connected your GitLab account$/ })).toBeVisible();
      await page.getByTestId('gitlab-access-dialog').getByRole('button', { name: 'Close', exact: true }).click();
      await expect(page.getByTestId('gitlab-connect-pill')).toHaveCount(0);
      await page.getByTestId('branch-menu').click();
      await expect(page.getByTestId('gitlab-state')).toHaveText('No commits waiting');
      await expect(page.getByTestId('gitlab-autopush-paused')).toHaveCount(0);
    } finally {
      await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } });
      await request.post(`/api/projects/${p.id}/remote/autopush`, { data: { enabled: false } });
    }
  });

  test('back from a host sign-in, the dialog it started from opens again', async ({ page, request }) => {
    const p = await publishToGitlab(request, `Reopen ${Date.now()}`);
    await page.goto(`/p/${p.id}?remote=gitlab&reopen=access`);
    await expect(page.getByTestId('gitlab-access-dialog')).toBeVisible();
    await expect(page.locator('.toast').filter({ hasText: /^Connected your GitLab account$/ })).toBeVisible();
    await expect.poll(() => new URL(page.url()).search).toBe('');
    // a dialog name outside the list opens nothing
    await page.goto(`/p/${p.id}?remote=gitlab&reopen=settings`);
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    await expect(page.getByTestId('gitlab-access-dialog')).toHaveCount(0);
    await expect(page.getByTestId('settings-commit-mode')).toHaveCount(0);

    // Publish reopens on the host the sign-in was for
    const id: string = (await (await request.post('/api/projects', { data: { name: `Reopen Publish ${Date.now()}` } })).json()).id;
    await page.goto(`/p/${id}?remote=gitlab&reopen=publish`);
    await expect(page.getByTestId('remote-publish')).toBeVisible();
    await expect(page.getByTestId('remote-publish-provider-gitlab')).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('remote-publish')).toContainText('Publish to GitLab');
  });

  test('Import says plainly why a repository cannot be cloned', async ({ page, request }) => {
    const toastWith = (text: string) => page.locator('.toast').filter({ hasText: text });
    const cloneOne = async (p: 'gitlab' | 'gitea', repo: string) => {
      await page.getByTestId(`${p}-single-repo`).fill(repo);
      await page.getByTestId(`${p}-single-token`).fill('e2e-token');
      await page.getByTestId(`${p}-single-clone`).click();
    };
    await page.goto('/');
    await startFrom(page, 'new-from-gitlab');
    await expect(page.getByTestId('gitlab-import')).toBeVisible();
    await page.getByTestId('gitlab-single').click();
    await cloneOne('gitlab', 'grp/sub/missing');
    await expect(toastWith('GitLab has no repository grp/sub/missing that this token can see. Check the name, or use a token with access to it.')).toBeVisible();
    await cloneOne('gitlab', 'grp/sub/locked');
    await expect(toastWith('This GitLab token cannot read grp/sub/locked. Use a token with access to it.')).toBeVisible();
    await request.get(`${MOCK}/__down?on=1`);
    try {
      await cloneOne('gitlab', 'grp/sub/paper');
      await expect(toastWith('Could not reach GitLab just now. Try again in a moment.')).toBeVisible();
    } finally {
      await request.get(`${MOCK}/__down?on=0`);
    }
    // none of it is the host's JSON or git's output
    await expect(page.locator('.toast').filter({ hasText: /API \d{3}|"message"|fatal:/ })).toHaveCount(0);
    await expect(page.getByTestId('editor-shell')).toHaveCount(0);

    await page.goto('/');
    await startFrom(page, 'new-from-gitea');
    await expect(page.getByTestId('gitea-import')).toBeVisible();
    await page.getByTestId('gitea-single').click();
    await page.getByTestId('gitea-single-baseurl').fill(`http://localhost:${GITEA}`);
    await cloneOne('gitea', 'e2e-user/missing');
    await expect(toastWith('Gitea / Forgejo has no repository e2e-user/missing that this token can see. Check the name, or use a token with access to it.')).toBeVisible();
  });

  test('Publish into a GitLab group or a Gitea organisation, and a name in use is said plainly', async ({ page, request }) => {
    expect((await request.post('/api/remotes/gitlab/connect', { data: { token: 'e2e-token' } })).ok()).toBeTruthy();
    const stamp = Date.now();
    const open = async (name: string, provider: 'gitlab' | 'gitea') => {
      const id: string = (await (await request.post('/api/projects', { data: { name } })).json()).id;
      await page.goto(`/p/${id}`);
      await expect(page.getByTestId('editor-shell')).toBeVisible();
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('remote-publish-open').click();
      await page.getByTestId(`remote-publish-provider-${provider}`).click();
      const nameInput = page.getByTestId('publish-repo-name');
      await expect(nameInput.or(page.getByTestId(`${provider}-token`))).toBeVisible();
      if (!(await nameInput.isVisible())) {
        if (provider === 'gitea') await page.getByTestId('gitea-baseurl').fill(`http://localhost:${GITEA}`);
        await page.getByTestId(`${provider}-token`).fill('e2e-token');
        await page.getByTestId(`${provider}-connect`).click();
      }
      await expect(nameInput).toBeVisible();
      return nameInput;
    };

    let name = await open(`Group Paper ${stamp}`, 'gitlab');
    const owner = page.getByTestId('publish-owner');
    await expect(owner).toHaveValue('e2e-user');
    await expect(owner.locator('option')).toContainText(['e2e-user (you)', 'grp', 'grp/sub']);
    await owner.selectOption('grp/sub');
    // grp/sub/paper is the mock's seeded project
    await name.fill('paper');
    await expect(page.getByTestId('publish-submit')).toHaveText('Publish to GitLab as grp/sub/paper');
    await page.getByTestId('publish-submit').click();
    await expect(page.locator('.toast').filter({ hasText: 'grp/sub already has a repository called paper on GitLab. Pick another name.' })).toBeVisible();
    await expect(name).toBeFocused();
    await name.fill(`group-paper-${stamp}`);
    await page.getByTestId('publish-submit').click();
    await expect(page.locator('.toast').filter({ hasText: `Published to grp/sub/group-paper-${stamp}` })).toBeVisible();
    await expect(page.getByTestId('gitlab-sync')).toBeVisible();
    expect(git(['--git-dir', path.join(GITLAB_DATA, `grp/sub/group-paper-${stamp}.git`), 'show', 'main:main.tex'])).toContain('\\documentclass');

    name = await open(`Org Paper ${stamp}`, 'gitea');
    await page.getByTestId('publish-owner').selectOption('e2e-org');
    await name.fill(`org-paper-${stamp}`);
    await expect(page.getByTestId('publish-submit')).toHaveText(`Publish to Gitea / Forgejo as e2e-org/org-paper-${stamp}`);
    await page.getByTestId('publish-submit').click();
    await expect(page.locator('.toast').filter({ hasText: `Published to e2e-org/org-paper-${stamp}` })).toBeVisible();
    expect(git(['--git-dir', path.join(GITEA_DATA, `e2e-org/org-paper-${stamp}.git`), 'show', 'main:main.tex'])).toContain('\\documentclass');
  });
});

test.describe('a push a server hook refuses (#316)', () => {
  test('the hook is quoted in full, and combining the unpushed commits gets past it', async ({ page, request }) => {
    const stamp = Date.now();
    const name = `hooked-paper-${stamp}`;
    await page.addInitScript(() => window.localStorage.setItem('aldine.autoTypeset', '0'));
    // a project published to the mock Forgejo, whose repository refuses any commit that adds an image
    expect((await request.post('/api/remotes/gitea/connect', { data: { token: 'e2e-token', baseUrl: GITEA_MOCK } })).ok()).toBeTruthy();
    const proj = await (await request.post('/api/projects', { data: { name: 'Hooked Paper' } })).json();
    const linked = await request.post(`/api/projects/${proj.id}/remote/link`, { data: { provider: 'gitea', name, private: true } });
    expect(linked.ok(), await linked.text()).toBeTruthy();
    const bare = path.join(GITEA_DATA, `e2e-user/${name}.git`);
    const hook = path.join(bare, 'hooks/pre-receive');
    fs.writeFileSync(hook, [
      '#!/bin/sh',
      'while read old new ref; do',
      '  bad=$(git rev-list "$old..$new" 2>/dev/null | while read c; do git diff-tree --no-commit-id --name-only -r --diff-filter=A "$c"; done | grep "\\.png$")',
      '  if [ -n "$bad" ]; then echo "Images are not allowed in this repository:"; echo "$bad" | sed "s/^/  /"; echo "Remove them from every commit and push again."; exit 1; fi',
      'done',
      '',
    ].join('\n'));
    fs.chmodSync(hook, 0o755);
    const onHost = () => git(['--git-dir', bare, 'rev-parse', 'main']).trim();
    const before = onHost();

    // the image is added and pushed: refused, with everything the hook said
    expect((await request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'figures/photo.png', content: 'not really a png' } })).ok()).toBeTruthy();
    expect((await request.put(`/api/projects/${proj.id}/file`, { data: { branch: 'main', path: 'notes.tex', content: `HOOK-NOTES-${stamp}\n` } })).ok()).toBeTruthy();
    await page.goto(`/p/${proj.id}`);
    await expect(page.getByTestId('editor-shell')).toBeVisible();
    const push = async () => {
      await page.getByTestId('branch-menu').click();
      await page.getByTestId('gitea-push-btn').click();
      await page.getByTestId('push-confirm').click();
    };
    await push();
    const refused = page.getByTestId('push-refused-dialog');
    await expect(refused).toBeVisible();
    await expect(page.getByTestId('push-refused-detail')).toHaveText('Images are not allowed in this repository:\n  figures/photo.png\nRemove them from every commit and push again.');
    await page.keyboard.press('Escape');

    // deleting it is not enough: the commit that added it is still on the way
    expect((await request.delete(`/api/projects/${proj.id}/file?branch=main&path=${encodeURIComponent('figures/photo.png')}`)).ok()).toBeTruthy();
    await push();
    await expect(refused).toBeVisible();
    expect(onHost()).toBe(before);

    // one commit of the files as they are now gets through, and the old history stays on this server
    await page.getByTestId('push-refused-combine').click();
    await expect(page.locator('.toast').filter({ hasText: /Combined \d+ commits? into one and pushed to Gitea \/ Forgejo/ })).toBeVisible();
    expect(onHost()).not.toBe(before);
    expect(git(['--git-dir', bare, 'rev-list', '--count', `${before}..main`]).trim()).toBe('1');
    expect(git(['--git-dir', bare, 'log', '--name-only', '--format=', 'main'])).not.toContain('photo.png');
    expect(git(['--git-dir', bare, 'show', 'main:notes.tex'])).toContain(`HOOK-NOTES-${stamp}`);
    const branches = await (await request.get(`/api/projects/${proj.id}/branches`)).json();
    expect(JSON.stringify(branches)).toMatch(/my-version-\d{4}-\d{2}-\d{2}/);
  });
});
