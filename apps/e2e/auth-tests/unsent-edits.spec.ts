import fs from 'node:fs';
import path from 'node:path';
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
  const cut = async () => { down = true; await ben.ctx.setOffline(true); for (const c of cuts.splice(0)) c(); };
  await p.goto(`/p/${id}`);
  await expect(p.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await cut();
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
  return { ada, ben, id, share, main, online, cut, done };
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

/** Whether closing the tab asks; it stays open. */
async function closeAsks(page: Page) {
  let asked = false;
  page.once('dialog', (d) => { asked = d.type() === 'beforeunload'; void d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked || page.isClosed()).toBe(true);
  return asked;
}
/** Whether closing would ask, for a page that has to stay open. */
const wouldAsk = (page: Page) => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const role = (s: Awaited<ReturnType<typeof benWaiting>>, to: string) => s.ada.page.request.put(`/api/projects/${s.id}/collaborators/${encodeURIComponent(s.ben.email)}`, { data: { role: to } });
const ROOT = path.join(__dirname, '..', '..', '..');
/** Takes the server its right to write main.tex and the collab snapshots, or gives it back. */
function diskWritable(id: string, yes: boolean) {
  const pending = path.join(ROOT, '.data-auth', '.pending-writes');
  fs.mkdirSync(pending, { recursive: true });
  for (const dir of [pending, path.join(ROOT, '.secrets-auth', 'yjs')]) fs.chmodSync(dir, yes ? 0o755 : 0o555);
  fs.chmodSync(path.join(ROOT, '.data-auth', 'projects', id, 'main.tex'), yes ? 0o644 : 0o444);
}
const TITLE = 'Your last edits to main.tex could not be saved';

for (const [to, ip] of [['review', 127], ['view', 129]] as const) {
  test(`someone who types offline and can only ${to} once back is offered the edits on screen, then sees the server's text`, async ({ browser }) => {
    const s = await benWaiting(browser, ip, false);
    const p = s.ben.page;
    try {
      expect((await role(s, to)).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
      await expect(p.getByTestId('dialog-message')).toHaveText('You can no longer edit this project. Your version is only in this tab. Download it to keep your edits.');
      // put off: the text stays, the page says so, and closing asks
      await p.keyboard.press('Escape');
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      await expect(p.getByTestId('unsent-edits')).toHaveText('Edits not saved…');
      await expect(p.locator('.cm-content')).toContainText('BEN-OFFLINE');
      expect(await closeAsks(p)).toBe(true);
      // also after a look at another file
      await p.getByTestId('file-tree').getByText('second.tex', { exact: true }).click();
      await expect(p.locator('.cm-content')).toContainText('Second file.');
      await p.getByTestId('file-tree').getByText('main.tex', { exact: true }).click();
      await expect(p.locator('.cm-content')).toContainText('First line.');
      await expect(p.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
      await p.getByTestId('unsent-edits').click();
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE);
      const download = p.waitForEvent('download');
      await p.getByTestId('dialog-confirm').click();
      expect(fs.readFileSync(await (await download).path(), 'utf8')).toBe('First line.\nBEN-OFFLINE ');
      await expect(p.getByTestId('unsent-edits')).toHaveCount(0);
      expect(await s.main()).toBe('First line.\n');
      expect(await closeAsks(p)).toBe(false);
    } finally { await s.done(); }
  });
}

test('edits on screen that are discarded leave it, and never reach the server when the rights come back', async ({ browser }) => {
  const s = await benWaiting(browser, 131, false);
  const p = s.ben.page;
  try {
    expect((await role(s, 'review')).ok()).toBeTruthy();
    await s.online();
    await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
    await p.getByRole('button', { name: 'Discard' }).click();
    await expect(p.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
    await expect(p.locator('.cm-content')).toContainText('First line.');
    await expect(p.getByTestId('sync-status')).toHaveCount(0);
    await expect(p.locator('.cm-content')).toBeFocused();
    expect((await role(s, 'edit')).ok()).toBeTruthy();
    await expect(p.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
    await p.locator('.cm-content').click();
    await p.keyboard.press('ControlOrMeta+Home');
    await p.keyboard.type('BACK ');
    await expect.poll(s.main, { timeout: 40_000 }).toBe('BACK First line.\n');
  } finally { await s.done(); }
});

for (const [answer, ip] of [['Discard', 147], ['Download my version', 149]] as const) {
  test(`"${answer}" while the connection is down again gives the edits up all the same`, async ({ browser }) => {
    const s = await benWaiting(browser, ip, false);
    const p = s.ben.page;
    try {
      expect((await role(s, 'review')).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
      await s.cut();
      await expect(p.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
      await p.getByRole('button', { name: answer }).click();
      await expect(p.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
      await s.online();
      await expect(p.locator('.cm-content')).toContainText('First line.', { timeout: 40_000 });
      await expect(p.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
      await expect(p.getByTestId('sync-status')).toHaveCount(0);
      expect(await wouldAsk(p)).toBe(false);
      expect((await role(s, 'edit')).ok()).toBeTruthy();
      await expect(p.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
      await p.locator('.cm-content').click();
      await p.keyboard.press('ControlOrMeta+Home');
      await p.keyboard.type('BACK ');
      await expect.poll(s.main, { timeout: 40_000 }).toBe('BACK First line.\n');
    } finally { await s.done(); }
  });
}

for (const [when, ip] of [['while the question is open', 151], ['after it was put off', 153]] as const) {
  test(`edits in a file left meanwhile arrive once when the rights are given back ${when}`, async ({ browser }) => {
    const s = await benWaiting(browser, ip);
    const p = s.ben.page;
    try {
      expect((await role(s, 'review')).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
      // the page knows by then as well
      await expect(p.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
      if (when.startsWith('after')) {
        await p.keyboard.press('Escape');
        await expect(p.getByTestId('unsent-edits')).toBeVisible();
      }
      expect((await role(s, 'edit')).ok()).toBeTruthy();
      await expect.poll(s.main, { timeout: 40_000 }).toBe('First line.\nBEN-OFFLINE ');
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      await expect(p.getByTestId('unsent-edits')).toHaveCount(0);
    } finally { await s.done(); }
  });
}

test('rights taken and given back again and again: the edits in a file left meanwhile arrive every time', async ({ browser }) => {
  const s = await benWaiting(browser, 155);
  const p = s.ben.page;
  const file = (name: string) => p.getByTestId('file-tree').getByText(name, { exact: true });
  try {
    let text = 'First line.\nBEN-OFFLINE ';
    for (let round = 1; round <= 4; round++) {
      if (round > 1) {
        await file('main.tex').click();
        await expect(p.locator('.cm-content')).toContainText('BEN-OFFLINE');
        await expect(p.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true');
        await s.cut();
        await expect(p.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
        await p.locator('.cm-content').click();
        await p.keyboard.press('ControlOrMeta+End');
        await p.keyboard.type(`R${round} `);
        text += `R${round} `;
        await file('second.tex').click();
      }
      expect((await role(s, 'review')).ok()).toBeTruthy();
      await s.online();
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
      await expect(p.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
      expect((await role(s, 'edit')).ok()).toBeTruthy();
      await expect.poll(s.main, { timeout: 40_000 }).toBe(text);
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      await expect(p.getByTestId('unsent-edits')).toHaveCount(0);
    }
  } finally { await s.done(); }
});

test('while the project does not answer, refused edits stay on screen as "Not saved", and are offered once it does', async ({ browser }) => {
  const s = await benWaiting(browser, 145, false);
  const p = s.ben.page;
  try {
    let shut = true;
    await p.route(new RegExp(`/api/projects/${s.id}$`), (r) => (shut && r.request().method() === 'GET'
      ? r.fulfill({ status: 503, json: { error: 'The project opens by itself once that is done.', code: 'project-shut' } }) : r.fallback()));
    const asked = p.waitForResponse((r) => r.status() === 503);
    expect((await role(s, 'view')).ok()).toBeTruthy();
    await s.online();
    await expect(p.getByTestId('sync-status')).toHaveText('Not saved', { timeout: 40_000 });
    await expect(p.getByTestId('sync-status').getByRole('button')).toHaveAttribute('data-tip', /the server did not take your latest edits/);
    await asked;
    await expect(p.getByTestId('dialog-title')).toHaveCount(0);
    await expect(p.locator('.cm-content')).toContainText('BEN-OFFLINE');
    expect(await closeAsks(p)).toBe(true);
    shut = false;
    await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 60_000 });
    await p.getByRole('button', { name: 'Discard' }).click();
    await expect(p.locator('.cm-content')).not.toContainText('BEN-OFFLINE');
  } finally { await s.done(); }
});

for (const [when, answer, ip] of [['before the question', null, 133], ['while the question is open', 'none', 135], ['after it was put off', 'Escape', 137]] as const) {
  test(`edits arrive once when the rights are given back ${when}`, async ({ browser }) => {
    const s = await benWaiting(browser, ip, false);
    const p = s.ben.page;
    try {
      expect((await role(s, 'review')).ok()).toBeTruthy();
      if (answer) {
        await s.online();
        await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
        if (answer === 'Escape') await p.keyboard.press(answer);
      }
      expect((await role(s, 'edit')).ok()).toBeTruthy();
      if (!answer) await s.online();
      await expect.poll(s.main, { timeout: 40_000 }).toBe('First line.\nBEN-OFFLINE ');
      await expect(p.getByTestId('dialog-title')).toHaveCount(0);
      await expect(p.getByTestId('unsent-edits')).toHaveCount(0);
      await expect(p.getByTestId('sync-status')).toHaveText('Saved');
      expect((await p.locator('.cm-content').innerText()).split('BEN-OFFLINE')).toHaveLength(2);
    } finally { await s.done(); }
  });
}

test('rights taken away while someone types: what the server did not take is offered', async ({ browser }) => {
  const s = await benWaiting(browser, 139, false);
  const p = s.ben.page;
  try {
    await s.online();
    await expect.poll(s.main, { timeout: 40_000 }).toContain('BEN-OFFLINE');
    await expect(p.getByTestId('sync-status')).toHaveText('Saved');
    await p.locator('.cm-content').click();
    await p.keyboard.press('ControlOrMeta+End');
    let on = true;
    const typing = (async () => { for (let i = 0; on && i < 400; i++) await p.keyboard.type(`k${i} `, { delay: 5 }); })();
    await expect(p.locator('.cm-content')).toContainText('k20 ');
    expect((await role(s, 'view')).ok()).toBeTruthy();
    await expect(p.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
    on = false;
    await typing;
    const shown = (await p.locator('.cm-content .cm-line').allTextContents()).join('\n');
    const kept = await s.main();
    // every key is on the server, or in what is offered
    if (shown === kept) await expect(p.getByTestId('dialog-title')).toHaveCount(0);
    else {
      expect(shown.startsWith(kept)).toBe(true);
      await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 20_000 });
      await p.getByRole('button', { name: 'Discard' }).click();
      await expect.poll(async () => (await p.locator('.cm-content .cm-line').allTextContents()).join('\n')).toBe(kept);
    }
  } finally { await s.done(); }
});

test('a guest whose link became view-only while they were offline is offered the edits', async ({ browser }) => {
  const s = await benWaiting(browser, 141, false);
  const guest = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-for': '203.0.113.143' } });
  try {
    const made = await (await s.ada.page.request.post(`/api/projects/${s.id}/links`, { data: { role: 'edit', guests: true } })).json();
    const link = made.link ?? made;
    const p = await guest.newPage();
    const joined = await p.request.post('/api/share-links/guest', { data: { project: s.id, token: made.token ?? link.token, name: 'Gus' } });
    expect(joined.ok(), await joined.text()).toBeTruthy();
    const cuts: Array<() => void> = [];
    let down = false;
    await p.routeWebSocket(/\/collab$/, (ws) => {
      if (down) { void ws.close(); return; }
      const server = ws.connectToServer();
      cuts.push(() => { void ws.close(); void server.close(); });
    });
    await p.goto(`/p/${s.id}`);
    await expect(p.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await expect(p.locator('.cm-content')).not.toHaveAttribute('aria-readonly', 'true');
    down = true;
    for (const cut of cuts.splice(0)) cut();
    await expect(p.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
    await p.locator('.cm-content').click();
    await p.keyboard.type('GUS-OFFLINE ');
    const patched = await s.ada.page.request.patch(`/api/projects/${s.id}/links/${link.id}`, { data: { role: 'view' } });
    expect(patched.ok(), await patched.text()).toBeTruthy();
    down = false;
    await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
    await expect(p.getByTestId('dialog-message')).toContainText('You can no longer edit this project.');
    await p.getByRole('button', { name: 'Discard' }).click();
    await expect(p.locator('.cm-content')).not.toContainText('GUS-OFFLINE');
    await expect(p.locator('.cm-content')).toContainText('First line.');
  } finally { await guest.close(); await s.done(); }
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

test('the disk is full and the author may only read by now: the edits stay "Not saved" until they are stored, and offline nothing is promised', async ({ browser }) => {
  test.skip(!!process.env.ALDINE_AUTH_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const s = await benWaiting(browser, 155, false);
  const p = s.ben.page;
  const status = p.getByTestId('sync-status');
  const file = path.join(ROOT, '.data-auth', 'projects', s.id, 'main.tex');
  const writable = (yes: boolean) => diskWritable(s.id, yes);
  try {
    await s.online();
    await expect.poll(s.main, { timeout: 40_000 }).toBe('First line.\nBEN-OFFLINE ');
    await expect(status).toHaveText('Saved');
    writable(false);
    await p.locator('.cm-content').click();
    await p.keyboard.type('IN-MEMORY ');
    await expect(status).toHaveText('Not saved', { timeout: 40_000 });
    expect((await role(s, 'view')).ok()).toBeTruthy();
    await expect(p.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true', { timeout: 40_000 });
    await p.waitForTimeout(3000); // the new connection has asked by now
    await expect(status).toHaveText('Not saved');
    expect(await closeAsks(p)).toBe(true);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('IN-MEMORY');
    writable(true);
    await expect(status).toHaveCount(0, { timeout: 40_000 });
    expect(fs.readFileSync(file, 'utf8')).toContain('IN-MEMORY');
    await s.cut();
    await expect(status).toHaveText('Offline');
    await expect(status).toHaveAttribute('data-tip', 'Changes by others show here once the connection is back.');
  } finally { writable(true); await s.done(); }
});

test('the disk was full, and what was typed after it is refused: the status stops blaming the disk once that works again', async ({ browser }) => {
  test.skip(!!process.env.ALDINE_AUTH_URL, 'needs the folders of the server this suite starts');
  test.skip(process.getuid?.() === 0, 'root may write everywhere');
  const s = await benWaiting(browser, 159, false);
  const p = s.ben.page;
  const status = p.getByTestId('sync-status');
  try {
    await s.online();
    await expect.poll(s.main, { timeout: 40_000 }).toBe('First line.\nBEN-OFFLINE ');
    await expect(status).toHaveText('Saved');
    diskWritable(s.id, false);
    await p.locator('.cm-content').click();
    await p.keyboard.type('IN-MEMORY ');
    await expect(status).toHaveText('Not saved', { timeout: 40_000 });
    await s.cut();
    await expect(status).toHaveAttribute('data-state', 'offline');
    await p.keyboard.type('REFUSED ');
    await status.getByRole('button').click();
    const why = p.getByTestId('toasts').getByText(/could not write to its disk before/);
    await expect(why).toBeVisible();
    expect((await role(s, 'view')).ok()).toBeTruthy();
    diskWritable(s.id, true);
    await expect.poll(s.main, { timeout: 40_000 }).toContain('IN-MEMORY');
    await s.online();
    await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
    await expect(why).toHaveCount(0);
    await p.keyboard.press('Escape');
    await expect(p.getByTestId('unsent-edits')).toBeVisible();
    await expect(status).toHaveCount(0);
  } finally { diskWritable(s.id, true); await s.done(); }
});

test('an explanation that promises saving goes once the edits are refused', async ({ browser }) => {
  const s = await benWaiting(browser, 161, false);
  const p = s.ben.page;
  try {
    await p.getByTestId('sync-status').getByRole('button', { name: /^Not saved/ }).click();
    const why = p.getByTestId('toasts').getByText(/saved once the connection is back/);
    await expect(why).toBeVisible();
    expect((await role(s, 'view')).ok()).toBeTruthy();
    await s.online();
    await expect(p.getByTestId('dialog-title')).toHaveText(TITLE, { timeout: 40_000 });
    await expect(why).toHaveCount(0);
  } finally { await s.done(); }
});
