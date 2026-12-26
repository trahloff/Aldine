import fs from 'node:fs';
import { test, expect } from '../fixtures';
import type { Browser, Page } from '@playwright/test';

/**
 * Edits made offline in a file left since belong to the person who typed
 * them: they wait for that person's sign-in, never go out under another
 * account, and end with the person's access.
 */
const PASSWORD = 'password123';

async function signUp(browser: Browser, name: string, ip: string) {
  // its own client address keeps it off the sign-in limit the suite shares
  const ctx = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': ip } });
  const page = await ctx.newPage();
  const email = `${name.toLowerCase()}${Date.now()}${Math.floor(Math.random() * 1000)}@test.com`;
  expect((await page.request.post('/api/auth/register', { data: { email, password: PASSWORD, name } })).ok()).toBeTruthy();
  const { link } = await (await page.request.get(`/api/test/confirmation-link?email=${encodeURIComponent(email)}`)).json();
  expect((await page.request.post('/api/auth/confirm-email', { data: { token: new URL(link, 'http://x').searchParams.get('confirm_email') } })).ok()).toBeTruthy();
  return { ctx, page, email };
}

/** Ada's project, shared with Ben, who has edited main.tex offline and gone on to second.tex. */
async function benWaiting(browser: Browser, ip: number, leave = true) {
  const ada = await signUp(browser, 'Ada', `203.0.113.${ip}`);
  const ben = await signUp(browser, 'Ben', `203.0.113.${ip + 1}`);
  const { id } = await (await ada.page.request.post('/api/projects', { data: { name: 'Unsent Paper', files: { 'main.tex': 'First line.\n', 'second.tex': 'Second file.\n' } } })).json();
  const share = (data: object) => ada.page.request.post(`/api/projects/${id}/share`, { data });
  expect((await share({ mode: 'private', collaborators: [ben.email] })).ok()).toBeTruthy();
  const invite = (await (await ben.page.request.get('/api/invitations')).json()).find((i: { project: { id: string } }) => i.project.id === id);
  expect((await ben.page.request.post(`/api/invitations/${invite.id}/accept`)).ok()).toBeTruthy();
  const p = ben.page;
  // setOffline leaves open sockets alone: what is typed would go out over them
  const cuts: Array<() => void> = [];
  let down = false;
  await p.routeWebSocket(/\/collab$/, (ws) => {
    if (down) { void ws.close(); return; }
    const server = ws.connectToServer();
    cuts.push(() => { void ws.close(); void server.close(); });
  });
  const online = async () => { down = false; await ben.ctx.setOffline(false); };
  await p.goto(`/p/${id}`);
  await expect(p.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await ben.ctx.setOffline(true);
  down = true;
  for (const cut of cuts.splice(0)) cut();
  await expect(p.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
  await p.locator('.cm-content').click();
  await p.keyboard.type('BEN-OFFLINE ');
  if (leave) await p.getByTestId('file-tree').getByText('second.tex', { exact: true }).click();
  const main = async () => (await ada.page.request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text();
  const done = async () => {
    await ada.page.request.delete(`/api/projects/${id}?permanent=1`).catch(() => {});
    await ada.ctx.close();
    await ben.ctx.close();
  };
  return { ada, ben, id, share, main, online, done };
}

async function signInOver(page: Page, email: string) {
  await expect(page.getByTestId('session-ended')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('project-signin').click();
  await page.getByTestId('auth-email').fill(email);
  await page.getByTestId('auth-password').fill(PASSWORD);
  await page.getByTestId('auth-submit').click();
  await expect(page.getByTestId('session-ended')).toHaveCount(0);
}

test('they wait through a sign-in of the same person', async ({ browser }) => {
  const s = await benWaiting(browser, 101);
  try {
    expect((await s.ben.page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await s.online();
    await signInOver(s.ben.page, s.ben.email);
    await expect.poll(s.main, { timeout: 40_000 }).toContain('BEN-OFFLINE');
    expect((await s.main()).split('First line.')).toHaveLength(2);
  } finally { await s.done(); }
});

for (const [where, leave, ip] of [['left for another file', true, 113], ['on screen', false, 115]] as const) {
  test(`edits ${where} are not sent once another tab signed in to another account, and wait for their own`, async ({ browser }) => {
    const s = await benWaiting(browser, ip, leave);
    const p = s.ben.page;
    try {
      const signIn = (email: string) => p.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
      expect((await signIn(s.ada.email)).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('project-signed-out-hint')).toContainText(`Sign in as ${s.ben.email}`, { timeout: 30_000 });
      await expect(p.getByTestId('project-signed-out-hint')).toContainText('kept in this tab');
      await p.waitForTimeout(6000);
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      expect(await s.main()).not.toContain('BEN-OFFLINE');
      await signInOver(p, s.ben.email);
      await expect.poll(s.main, { timeout: 40_000 }).toContain('BEN-OFFLINE');
      expect((await s.main()).split('BEN-OFFLINE')).toHaveLength(2);
    } finally { await s.done(); }
  });
}

test('someone who signed out in another tab and is a guest there now is asked to sign in', async ({ browser }) => {
  const s = await benWaiting(browser, 119, false);
  const p = s.ben.page;
  try {
    const made = await (await s.ada.page.request.post(`/api/projects/${s.id}/links`, { data: { role: 'edit', guests: true } })).json();
    expect((await p.request.post('/api/auth/logout')).ok()).toBeTruthy();
    const joined = await p.request.post('/api/share-links/guest', { data: { project: s.id, token: made.token ?? made.link.token, name: 'Guest' } });
    expect(joined.ok(), await joined.text()).toBeTruthy();
    await s.online();
    await signInOver(p, s.ben.email);
    await expect.poll(s.main, { timeout: 40_000 }).toContain('BEN-OFFLINE');
  } finally { await s.done(); }
});

for (const [where, leave, ip] of [['left for another file', true, 103], ['on screen', false, 117]] as const) test(`edits ${where} are not sent under another account, and the page says so`, async ({ browser }) => {
  const s = await benWaiting(browser, ip, leave);
  try {
    expect((await s.ben.page.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await s.online();
    // Ben is told they are at stake before anyone signs in
    await expect(s.ben.page.getByTestId('project-signed-out-hint')).toContainText('kept in this tab', { timeout: 20_000 });
    await signInOver(s.ben.page, s.ada.email);
    await expect(s.ben.page.getByText('because someone else signed in')).toBeVisible();
    await expect(s.ben.page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true', { timeout: 20_000 });
    await s.ben.page.waitForTimeout(8000);
    expect(await s.main()).not.toContain('BEN-OFFLINE');
    if (!leave) await expect(s.ben.page.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
  } finally { await s.done(); }
});

test('someone whose access became view-only is offered them as a download', async ({ browser }) => {
  const s = await benWaiting(browser, 105);
  try {
    expect((await s.ada.page.request.put(`/api/projects/${s.id}/collaborators/${encodeURIComponent(s.ben.email)}`, { data: { role: 'view' } })).ok()).toBeTruthy();
    await s.online();
    await expect(s.ben.page.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved', { timeout: 30_000 });
    await expect(s.ben.page.getByTestId('dialog-message')).toContainText('You can no longer edit this project.');
    await s.ben.page.getByTestId('dialog-cancel').click();
    expect(await s.main()).not.toContain('BEN-OFFLINE');
  } finally { await s.done(); }
});

for (const [where, leave, ip] of [['left for another file', true, 107], ['on screen', false, 109]] as const) {
  test(`someone who lost access is offered the edits ${where} before the page goes, and no connection is left open`, async ({ browser }) => {
    const s = await benWaiting(browser, ip, leave);
    const p = s.ben.page;
    try {
      const open = new Set<unknown>();
      p.on('websocket', (ws) => { open.add(ws); ws.on('close', () => open.delete(ws)); });
      expect((await s.share({ mode: 'private', collaborators: [] })).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved', { timeout: 30_000 });
      await expect(p.getByTestId('dialog-message')).toContainText('You no longer have access to');
      // Escape keeps the page and the edits, and the status offers them again
      await p.keyboard.press('Escape');
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      await expect(p.getByTestId('editor-shell')).toBeVisible();
      await p.getByTestId('unsent-edits').click();
      await expect(p.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved');
      const download = p.waitForEvent('download');
      await p.getByTestId('dialog-confirm').click();
      expect(fs.readFileSync(await (await download).path(), 'utf8')).toContain('BEN-OFFLINE');
      await expect(p.getByTestId('editor-shell')).toHaveCount(0, { timeout: 30_000 });
      await p.waitForTimeout(3000);
      expect(open.size).toBe(0);
      expect(await s.main()).not.toContain('BEN-OFFLINE');
    } finally { await s.done(); }
  });
}

test('edits put off with Escape leave no button behind for the next person who signs in', async ({ browser }) => {
  const s = await benWaiting(browser, 111);
  const p = s.ben.page;
  try {
    expect((await s.ada.page.request.delete(`/api/projects/${s.id}/file?branch=main&path=main.tex`)).ok()).toBeTruthy();
    await s.online();
    await expect(p.getByTestId('dialog-title')).toBeVisible({ timeout: 30_000 });
    await p.keyboard.press('Escape');
    await expect(p.getByTestId('unsent-edits')).toBeVisible();
    expect((await p.request.post('/api/auth/logout')).ok()).toBeTruthy();
    await signInOver(p, s.ada.email);
    await expect(p.getByTestId('unsent-edits')).toHaveCount(0, { timeout: 10_000 });
  } finally { await s.done(); }
});

test('a rename and a deletion say who did it, and the edits go with the file', async ({ browser }) => {
  const s = await benWaiting(browser, 121, false);
  const p = s.ben.page;
  const file = (path: string) => s.ada.page.request.get(`/api/projects/${s.id}/file`, { params: { branch: 'main', path } });
  try {
    const renamed = await s.ada.page.request.post(`/api/projects/${s.id}/file/rename`, { data: { branch: 'main', from: 'main.tex', to: 'paper.tex', author: 'Somebody Else' } });
    expect(renamed.ok(), await renamed.text()).toBeTruthy();
    await s.online();
    await expect(p.locator('.toast')).toContainText('Ada renamed main.tex to paper.tex', { timeout: 40_000 });
    await expect.poll(async () => (await file('paper.tex')).text(), { timeout: 40_000 }).toContain('BEN-OFFLINE');
    expect((await (await file('paper.tex')).text()).replace('BEN-OFFLINE ', '')).toBe('First line.\n');
    expect((await s.ada.page.request.delete(`/api/projects/${s.id}/file?branch=main&path=paper.tex`)).ok()).toBeTruthy();
    await expect(p.getByTestId('deleted-file-banner')).toContainText('Ada deleted paper.tex.');
    await expect(p.locator('.cm-content')).toContainText('BEN-OFFLINE');
  } finally { await s.done(); }
});

for (const [role, ip] of [['view', 123], ['review', 125]] as const) test(`undo does nothing once someone's role became ${role} while the file is open`, async ({ browser }) => {
  const s = await benWaiting(browser, ip, false);
  const p = s.ben.page;
  const setRole = async (r: string) => expect((await s.ada.page.request.put(`/api/projects/${s.id}/collaborators/${encodeURIComponent(s.ben.email)}`, { data: { role: r } })).ok()).toBeTruthy();
  const shown = () => p.locator('.cm-content .cm-line').allTextContents();
  try {
    await s.online();
    await expect.poll(s.main, { timeout: 40_000 }).toBe('First line.\nBEN-OFFLINE ');
    await expect(p.getByTestId('sync-status')).toHaveAttribute('data-state', 'saved');
    await setRole(role);
    await expect(p.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
    await p.locator('.cm-content').click();
    await p.keyboard.press('ControlOrMeta+z');
    await p.keyboard.press('ControlOrMeta+Shift+z');
    await p.keyboard.press('ControlOrMeta+z');
    expect(await shown()).toEqual(['First line.', 'BEN-OFFLINE ']);
    await setRole('edit');
    await expect(p.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
    await p.locator('.cm-content').click();
    await p.keyboard.press('ControlOrMeta+Home');
    await p.keyboard.type('BACK ');
    await expect.poll(s.main, { timeout: 40_000 }).toBe('BACK First line.\nBEN-OFFLINE ');
    expect(await shown()).toEqual(['BACK First line.', 'BEN-OFFLINE ']);
  } finally { await s.done(); }
});
