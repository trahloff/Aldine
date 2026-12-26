import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '../fixtures';
import type { APIRequestContext, Page } from '@playwright/test';
import { createProject, openProject, cleanup } from './helpers';

/**
 * Edits typed while the connection is down, in a file left before it is back:
 * they reach the server once it is, and a file that went away meanwhile does
 * not come back with them.
 */

/** The page's connection to the server, collab sockets and requests alike. */
async function link(page: Page) {
  const state = { down: false, open: 0, msPerMessage: 0, mute: '' };
  const cuts = new Set<() => void>();
  await page.routeWebSocket(/\/collab$/, (ws) => {
    if (state.down) { void ws.close(); return; }
    const server = ws.connectToServer();
    state.open++;
    // one message after the other, as over a thin line
    let line = Promise.resolve();
    ws.onMessage((m) => {
      if (state.mute && m.toString().includes(state.mute)) return;
      if (!state.msPerMessage) { server.send(m); return; }
      line = line.then(async () => {
        await new Promise((f) => { setTimeout(f, state.msPerMessage); });
        if (cuts.has(cut)) server.send(m);
      });
    });
    const cut = () => { if (!cuts.delete(cut)) return; state.open--; void ws.close(); void server.close(); };
    cuts.add(cut);
    ws.onClose(cut);
  });
  await page.route(/\/api\//, (r) => (state.down ? r.abort() : r.continue()));
  return {
    state,
    async cut() {
      state.down = true;
      for (const c of [...cuts]) c();
      await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'offline');
    },
    restore() { state.down = false; },
  };
}

const put = (request: APIRequestContext, id: string, path: string, content: string, branch = 'main') =>
  request.put(`/api/projects/${id}/file`, { data: { branch, path, content } });
const get = (request: APIRequestContext, id: string, path: string, branch = 'main') =>
  request.get(`/api/projects/${id}/file`, { params: { branch, path } });
const read = async (request: APIRequestContext, id: string, path: string, branch = 'main') => (await get(request, id, path, branch)).text();
const newBranch = (request: APIRequestContext, id: string) => request.post(`/api/projects/${id}/branches`, { data: { name: 'revision', from: 'main' } });

async function typeHere(page: Page, text: string) {
  await page.locator('.cm-content').click();
  await page.keyboard.type(text);
}
async function openFile(page: Page, path: string) {
  await page.getByTestId('file-tree').getByText(path, { exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveAttribute('aria-label', `Text of ${path}`);
}
async function toBranch(page: Page, name: string) {
  await page.getByTestId('branch-menu').click();
  await page.getByTestId(`branch-${name}`).click();
  await expect(page.getByTestId('branch-menu')).toContainText(name);
}
/** Whether closing the tab would ask. */
const asksOnClose = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
const count = (text: string, part: string) => text.split(part).length - 1;

for (const to of ['branch', 'file'] as const) {
  test(`edits made while the connection is down survive a switch to another ${to}`, async ({ page, request }) => {
    const id = await createProject(request, 'Unsent Switch');
    try {
      await put(request, id, 'second.tex', 'Second file.\n');
      await newBranch(request, id);
      const net = await link(page);
      await openProject(page, id);
      await net.cut();
      await typeHere(page, 'TYPED-OFFLINE ');
      if (to === 'branch') await toBranch(page, 'revision'); else await openFile(page, 'second.tex');
      expect(await asksOnClose(page)).toBe(true);
      net.restore();
      await expect.poll(() => read(request, id, 'main.tex'), { timeout: 40_000 }).toContain('TYPED-OFFLINE');
      const text = await read(request, id, 'main.tex');
      expect(count(text, 'TYPED-OFFLINE')).toBe(1);
      expect(count(text, '\\documentclass')).toBe(1);
      expect(await read(request, id, 'main.tex', 'revision')).not.toContain('TYPED-OFFLINE');
      expect(await read(request, id, 'second.tex')).toBe('Second file.\n');
      await expect.poll(() => asksOnClose(page)).toBe(false);
    } finally { await cleanup(request, id); }
  });
}

const GONE = {
  'deleted, back at once': { wait: 0, change: (r: APIRequestContext, id: string) => r.delete(`/api/projects/${id}/file`, { params: { branch: 'main', path: 'a.tex' } }) },
  // past the 5 s the server refuses a deleted file's documents
  'deleted, back later': { wait: 6000, change: (r: APIRequestContext, id: string) => r.delete(`/api/projects/${id}/file`, { params: { branch: 'main', path: 'a.tex' } }) },
} as const;
for (const [what, { wait, change }] of Object.entries(GONE)) for (const to of ['branch', 'file'] as const) {
  test(`a file someone else ${what}, stays gone, and the edits are offered as a download (${to} switch)`, async ({ page, request }) => {
    const id = await createProject(request, 'Unsent Gone');
    try {
      await newBranch(request, id);
      await put(request, id, 'a.tex', 'Alpha.\n');
      const net = await link(page);
      await openProject(page, id);
      await openFile(page, 'a.tex');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await net.cut();
      await typeHere(page, 'MINE ');
      if (to === 'branch') await toBranch(page, 'revision'); else await openFile(page, 'main.tex');
      expect((await change(request, id)).ok()).toBeTruthy();
      await page.waitForTimeout(wait);
      net.restore();
      await expect(page.getByTestId('dialog-title')).toHaveText('Your last edits to a.tex could not be saved', { timeout: 20_000 });
      const download = page.waitForEvent('download');
      await page.getByTestId('dialog-confirm').click();
      const file = await download;
      expect(file.suggestedFilename()).toBe('a.tex');
      expect(fs.readFileSync(await file.path(), 'utf8')).toContain('MINE');
      await page.waitForTimeout(8000);
      await expect(page.getByTestId('app-dialog')).toHaveCount(0); // asked once
      expect((await get(request, id, 'a.tex')).status()).toBe(404);
      expect(await asksOnClose(page)).toBe(false);
    } finally { await cleanup(request, id); }
  });
}

const ALPHA = 'Alpha, the first paragraph of the file.\n';
/** Leaves a.tex with `MINE` typed offline, and has `change` run before the connection is back. */
async function leaveWaiting(page: Page, request: APIRequestContext, id: string, change: () => Promise<unknown>, fromHome = false) {
  await put(request, id, 'a.tex', ALPHA);
  const net = await link(page);
  if (fromHome) {
    await page.goto('/');
    await page.locator(`a[href^="/p/${id}"]`).first().click();
  } else await openProject(page, id);
  await openFile(page, 'a.tex');
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  await net.cut();
  await typeHere(page, 'MINE ');
  await openFile(page, 'main.tex');
  await change();
  net.restore();
}
for (const wait of [0, 6000]) test(`edits left in a file that someone else renames go into it under its new name, once (back after ${wait} ms)`, async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Renamed');
  try {
    await leaveWaiting(page, request, id, async () => {
      expect((await request.post(`/api/projects/${id}/file/rename`, { data: { branch: 'main', from: 'a.tex', to: 'b.tex' } })).ok()).toBeTruthy();
      await page.waitForTimeout(wait);
    });
    await expect.poll(() => read(request, id, 'b.tex'), { timeout: 40_000 }).toContain('MINE ');
    expect((await read(request, id, 'b.tex')).replace('MINE ', '')).toBe(ALPHA);
    expect((await get(request, id, 'a.tex')).status()).toBe(404);
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);
    await expect.poll(() => asksOnClose(page)).toBe(false);
  } finally { await cleanup(request, id); }
});
const removeA = (request: APIRequestContext, id: string) => request.delete(`/api/projects/${id}/file`, { params: { branch: 'main', path: 'a.tex' } });

for (const where of ['on screen', 'left for another file'] as const) {
  test(`over a slow reconnect a file ${where} counts as saved only once all of it is`, async ({ page, request }) => {
    const id = await createProject(request, 'Unsent Slow');
    try {
      await put(request, id, 'second.tex', 'Second file.\n');
      const net = await link(page);
      await openProject(page, id);
      await net.cut();
      const typed = 'sixty characters typed one by one while the line was down 1234';
      await typeHere(page, typed);
      if (where !== 'on screen') await openFile(page, 'second.tex');
      net.state.msPerMessage = 150;
      net.restore();
      await expect.poll(() => asksOnClose(page), { timeout: 60_000, intervals: [20] }).toBe(false);
      await net.cut();
      expect(await read(request, id, 'main.tex')).toContain(typed);
    } finally { await cleanup(request, id); }
  });
}

test('a file opened again before the connection is back shows the waiting text to read, and says it is not saved', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Reopened');
  try {
    let net!: Awaited<ReturnType<typeof link>>;
    await put(request, id, 'a.tex', ALPHA);
    net = await link(page);
    await openProject(page, id);
    await openFile(page, 'a.tex');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await net.cut();
    await typeHere(page, 'MINE ');
    await openFile(page, 'main.tex');
    await openFile(page, 'a.tex');
    await expect(page.getByTestId('held-text')).toContainText('MINE');
    await expect(page.getByTestId('sync-status')).toContainText('Not saved');
    // "Saved" beside a text without the edits, however briefly
    await page.evaluate(() => {
      const w = window as unknown as { early: number };
      w.early = 0;
      setInterval(() => {
        const pane = document.querySelector('.code-pane')?.textContent ?? '';
        if (document.querySelector('[data-testid="sync-status"]')?.textContent?.startsWith('Saved') && !pane.includes('MINE')) w.early++;
      }, 20);
    });
    net.restore();
    await expect(page.locator('.cm-content')).toContainText('MINE', { timeout: 40_000 });
    await expect(page.getByTestId('sync-status')).toContainText('Saved');
    expect(await page.evaluate(() => (window as unknown as { early: number }).early)).toBe(0);
    await expect(page.getByTestId('held-text')).toHaveCount(0);
    expect((await read(request, id, 'a.tex')).replace('MINE ', '')).toBe(ALPHA);
  } finally { await cleanup(request, id); }
});

test('a proxy’s own 404 is no word that the file is gone', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Proxy');
  try {
    let answered = 0;
    await leaveWaiting(page, request, id, () => page.route(/\/files\?/, (r) => { answered++; return r.fulfill({ status: 404, contentType: 'text/html', body: '<h1>404</h1>' }); }));
    await expect.poll(() => answered, { timeout: 20_000 }).toBeGreaterThan(1);
    await expect(page.getByTestId('dialog-title')).toHaveCount(0);
    await page.unroute(/\/files\?/);
    await expect.poll(() => read(request, id, 'a.tex'), { timeout: 40_000 }).toContain('MINE');
  } finally { await cleanup(request, id); }
});

/** Several files with an edit waiting, one cut each; the file list answers 502 until `status` is 200. */
async function severalWaiting(page: Page, request: APIRequestContext, id: string, files: string[], fromHome = false) {
  for (const f of files) await put(request, id, f, `Text of ${f}.\n`);
  const net = await link(page);
  const list = { asked: 0, status: 502 };
  if (fromHome) {
    await page.goto('/');
    await page.locator(`a[href^="/p/${id}"]`).first().click();
  } else await openProject(page, id);
  await expect(page.getByTestId('file-tree').getByText(files[0], { exact: true })).toBeVisible();
  await page.route(/\/files\?/, (r) => { list.asked++; return list.status === 200 ? r.continue() : r.fulfill({ status: list.status, body: 'x' }); });
  for (const f of files) {
    await openFile(page, f);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true', { timeout: 40_000 });
    await net.cut();
    await typeHere(page, `EDIT-${f} `);
    net.restore();
  }
  await openFile(page, 'main.tex');
  return { list, net };
}

test('while the server does not answer it is asked once a round, and less and less often', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Pause');
  try {
    const files = ['a.tex', 'b.tex', 'c.tex', 'd.tex'];
    const { list } = await severalWaiting(page, request, id, files);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true', { timeout: 40_000 });
    await page.waitForTimeout(1000);
    list.asked = 0;
    await page.waitForTimeout(15_000);
    expect(list.asked).toBeGreaterThan(0);
    expect(list.asked).toBeLessThanOrEqual(4);
    list.status = 200;
    for (const f of files) await expect.poll(() => read(request, id, f), { timeout: 40_000 }).toContain(`EDIT-${f}`);
  } finally { await cleanup(request, id); }
});

test('a file the server says nothing about holds up no other', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Silent');
  try {
    const { list, net } = await severalWaiting(page, request, id, ['a.tex', 'b.tex']);
    // the one left last is asked about first
    net.state.mute = 'b.tex';
    list.status = 200;
    await expect.poll(() => read(request, id, 'a.tex'), { timeout: 40_000 }).toContain('EDIT-a.tex');
    expect(await read(request, id, 'b.tex')).not.toContain('EDIT-b.tex');
    net.state.mute = '';
    await expect.poll(() => read(request, id, 'b.tex'), { timeout: 40_000 }).toContain('EDIT-b.tex');
  } finally { await cleanup(request, id); }
});

test('a download of a file the server does not open gives nothing up: the edits go in once it does', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Unopened');
  try {
    await put(request, id, 'a.tex', ALPHA);
    const net = await link(page);
    await openProject(page, id);
    await openFile(page, 'a.tex');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await net.cut();
    await typeHere(page, 'MINE ');
    await openFile(page, 'main.tex');
    net.state.mute = 'a.tex';
    net.restore();
    await page.getByTestId('unsent-edits').click({ timeout: 90_000 });
    await expect(page.getByTestId('dialog-message')).toContainText('The server does not open this file at the moment.');
    const download = page.waitForEvent('download');
    await page.getByTestId('dialog-confirm').click();
    expect(fs.readFileSync(await (await download).path(), 'utf8')).toContain('MINE');
    await page.waitForTimeout(8000);
    await expect(page.getByTestId('app-dialog')).toHaveCount(0);
    await expect(page.getByTestId('unsent-edits')).toBeVisible();
    expect(await asksOnClose(page)).toBe(true);
    net.state.mute = '';
    await expect.poll(() => read(request, id, 'a.tex'), { timeout: 60_000 }).toContain('MINE');
    await expect(page.getByTestId('sync-status')).toHaveText('Saved', { timeout: 30_000 });
    await expect(page.getByTestId('unsent-edits')).toHaveCount(0);
    expect(count(await read(request, id, 'a.tex'), 'MINE')).toBe(1);
    expect(await asksOnClose(page)).toBe(false);
  } finally { await cleanup(request, id); }
});

test('the question about a second file waits for the one that is open', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Two');
  try {
    const { list } = await severalWaiting(page, request, id, ['a.tex', 'b.tex'], true);
    for (const f of ['a.tex', 'b.tex']) await request.delete(`/api/projects/${id}/file`, { params: { branch: 'main', path: f } });
    list.status = 200;
    const dialog = page.getByTestId('dialog-title');
    await expect(dialog).toContainText('Your last edits to', { timeout: 40_000 });
    const first = await dialog.textContent();
    await page.evaluate(() => window.history.back());
    await expect(dialog).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.waitForTimeout(6000);
    await expect(dialog).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.getByTestId('dialog-cancel').click();
    await expect(dialog).toContainText('Your last edits to', { timeout: 10_000 });
    expect(await dialog.textContent()).not.toBe(first);
  } finally { await cleanup(request, id); }
});

test('a question that replaces another one leaves neither dead', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Questions');
  try {
    await leaveWaiting(page, request, id, () => removeA(request, id), true);
    const dialog = page.getByTestId('dialog-title');
    const download = 'Your last edits to a.tex could not be saved';
    await expect(dialog).toHaveText(download, { timeout: 20_000 });
    await page.evaluate(() => window.history.back());
    await expect(dialog).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.getByTestId('dialog-cancel').click();
    await page.getByTestId('unsent-edits').click();
    await expect(dialog).toHaveText(download);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.history.back());
    await expect(dialog).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.getByTestId('editor-shell')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

/** What the server keeps of a deleted file's document for a day (keptDocs.ts); past that a file of the same name starts afresh. */
const KEPT = path.resolve(__dirname, '../../../.secrets-e2e/kept-docs');
const AGAIN = [
  { what: 'another file, the same day', content: 'Something else entirely.\n', forget: false },
  { what: 'an empty file, the same day', content: '', forget: false },
  { what: 'another file, days later', content: 'Something else entirely.\n', forget: true },
  { what: 'the same text, days later', content: ALPHA, forget: true },
];
for (const { what, content, forget } of AGAIN) {
  test(`edits are never merged into a file made again under the same name: ${what}`, async ({ page, request }) => {
    test.skip(forget && !!process.env.ALDINE_URL, 'needs the server’s META_DIR');
    const id = await createProject(request, 'Unsent Recreated');
    try {
      await leaveWaiting(page, request, id, async () => {
        await removeA(request, id);
        await page.waitForTimeout(5500);
        if (forget) fs.rmSync(path.join(KEPT, id), { recursive: true });
        expect((await put(request, id, 'a.tex', content)).ok()).toBeTruthy();
      });
      await expect(page.getByTestId('dialog-message')).toContainText('another file with the same name', { timeout: 30_000 });
      await page.keyboard.press('Escape');
      // opening the new file does not bring them in either
      await openFile(page, 'a.tex');
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true', { timeout: 30_000 });
      await typeHere(page, 'NEW ');
      await expect.poll(() => read(request, id, 'a.tex')).toContain('NEW');
      await page.waitForTimeout(5000);
      expect((await read(request, id, 'a.tex')).replace('NEW ', '')).toBe(content);
      await page.getByTestId('unsent-edits').click();
      const download = page.waitForEvent('download');
      await page.getByTestId('dialog-confirm').click();
      expect(fs.readFileSync(await (await download).path(), 'utf8').replace('MINE ', '')).toBe(ALPHA);
      await expect(page.getByTestId('unsent-edits')).toHaveCount(0);
    } finally { await cleanup(request, id); }
  });
}

test('a deletion undone meanwhile brings back the same file, and the edits arrive once', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Restored');
  try {
    await leaveWaiting(page, request, id, async () => {
      const { commit } = await (await removeA(request, id)).json();
      expect(commit).toBeTruthy();
      await page.waitForTimeout(5500);
      const back = await request.post(`/api/projects/${id}/revert`, { data: { branch: 'main', hashes: [commit] } });
      expect(back.ok(), await back.text()).toBeTruthy();
    });
    await expect.poll(() => read(request, id, 'a.tex'), { timeout: 40_000 }).toContain('MINE ');
    expect((await read(request, id, 'a.tex')).replace('MINE ', '')).toBe(ALPHA);
    await expect(page.getByTestId('dialog-title')).toHaveCount(0);
  } finally { await cleanup(request, id); }
});

test('Escape and a click outside keep the edits, which the status offers again; only Discard drops them', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Escape');
  try {
    await leaveWaiting(page, request, id, () => removeA(request, id));
    const dialog = page.getByTestId('dialog-title');
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('app-dialog')).toBeFocused(); // no button: a key meant for the text answers nothing
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    const status = page.getByTestId('unsent-edits');
    await expect(status).toBeVisible();
    await page.waitForTimeout(4000);
    await expect(dialog).toHaveCount(0); // not asked again by itself
    expect(await asksOnClose(page)).toBe(true);
    await status.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog).toHaveCount(0);
    await page.getByTestId('back-to-projects').click();
    await expect(dialog).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.getByTestId('dialog-cancel').click();
    await status.click();
    await page.getByTestId('dialog-cancel').click();
    await expect(status).toHaveCount(0);
    expect(await asksOnClose(page)).toBe(false);
  } finally { await cleanup(request, id); }
});

test('edits waiting on a branch that is merged go to that branch only; on one that is deleted they are offered as a download', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Branch');
  try {
    await newBranch(request, id);
    const net = await link(page);
    await openProject(page, id, 'revision');
    await net.cut();
    await typeHere(page, 'ON-REVISION ');
    await toBranch(page, 'main');
    await put(request, id, 'new.tex', 'x\n', 'revision');
    expect((await request.post(`/api/projects/${id}/merge`, { data: { from: 'revision', into: 'main' } })).ok()).toBeTruthy();
    net.restore();
    await expect.poll(() => read(request, id, 'main.tex', 'revision'), { timeout: 40_000 }).toContain('ON-REVISION');
    expect(await read(request, id, 'main.tex')).not.toContain('ON-REVISION');

    await toBranch(page, 'revision');
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await net.cut();
    await typeHere(page, 'TOO-LATE ');
    await toBranch(page, 'main');
    expect((await request.delete(`/api/projects/${id}/branches`, { params: { name: 'revision' } })).ok()).toBeTruthy();
    net.restore();
    await expect(page.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved', { timeout: 20_000 });
    await page.getByTestId('dialog-cancel').click();
    await page.waitForTimeout(4000);
    const names = (await (await request.get(`/api/projects/${id}/branches`)).json()).map((b: { name: string }) => b.name);
    expect(names).toEqual(['main']);
    expect(await read(request, id, 'main.tex')).not.toContain('TOO-LATE');
  } finally { await cleanup(request, id); }
});

test('leaving the project asks while edits in another file wait, and Leave closes every connection', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Leave');
  try {
    await put(request, id, 'second.tex', 'Second file.\n');
    const net = await link(page);
    await openProject(page, id);
    await net.cut();
    await typeHere(page, 'LEFT-BEHIND ');
    await openFile(page, 'second.tex');
    await page.getByTestId('back-to-projects').click();
    await expect(page.getByTestId('dialog-title')).toHaveText('Some edits aren’t saved yet. Leave anyway?');
    await page.getByTestId('dialog-confirm').click();
    await expect(page.getByTestId('editor-shell')).toHaveCount(0);
    net.restore();
    await page.waitForTimeout(8000);
    expect(net.state.open).toBe(0);
    expect(await asksOnClose(page)).toBe(false);
    expect(await read(request, id, 'main.tex')).not.toContain('LEFT-BEHIND');
  } finally { await cleanup(request, id); }
});

test('ten files edited offline all arrive once, and their connections close', async ({ page, request }) => {
  const id = await createProject(request, 'Unsent Ten');
  try {
    const files = Array.from({ length: 10 }, (_, i) => `f${i}.tex`);
    for (const f of files) await put(request, id, f, `Text of ${f}.\n`);
    const net = await link(page);
    await openProject(page, id);
    // each opened online first: a file never loaded takes no typing. The tab
    // keeps five of them, so the edits are made one cut at a time.
    for (const f of files) {
      await openFile(page, f);
      await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
      await net.cut();
      await typeHere(page, `EDIT-${f} `);
      await openFile(page, 'main.tex');
      net.restore();
      if (f !== files[9]) await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true', { timeout: 40_000 });
    }
    for (const f of files) {
      await expect.poll(() => read(request, id, f), { timeout: 60_000 }).toContain(`EDIT-${f}`);
      const text = await read(request, id, f);
      expect(count(text, `EDIT-${f}`)).toBe(1);
      expect(count(text, `Text of ${f}.`)).toBe(1);
    }
    await expect.poll(() => asksOnClose(page)).toBe(false);
    // the open file, the five kept ones and the project's own two channels
    await expect.poll(() => net.state.open, { timeout: 20_000 }).toBeLessThanOrEqual(8);
  } finally { await cleanup(request, id); }
});
