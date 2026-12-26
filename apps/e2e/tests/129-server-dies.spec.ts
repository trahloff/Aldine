import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Browser, Page } from '@playwright/test';
import { test, expect, tourSeen } from '../fixtures';

/**
 * A confirmed edit is in the server's memory for up to 8 s before it is on the
 * disk. The tab knows it, and says so once the connection breaks in between.
 * Each test has a server of its own to kill (it serves the web build of the suite's).
 */
const SERVER = path.join(__dirname, '..', '..', 'server');
const DOC = '\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\\end{document}\n';

async function ownServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-dies-'));
  const port = await new Promise<number>((r) => { const s = net.createServer().listen(0, () => { const p = (s.address() as net.AddressInfo).port; s.close(() => r(p)); }); });
  const base = `http://localhost:${port}`;
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), DATA_DIR: `${dir}/data`, META_DIR: `${dir}/meta`, CACHE_DIR: `${dir}/cache` };
  for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'BASE_PATH', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN', 'REMOTE_PROVIDERS', 'NODE_OPTIONS']) delete env[k];
  let child: ChildProcess;
  const start = async (more: NodeJS.ProcessEnv = {}) => {
    child = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: SERVER, env: { ...env, ...more }, stdio: 'ignore' });
    await expect.poll(() => fetch(`${base}/api/health`).then((r) => r.ok, () => false), { timeout: 60_000 }).toBe(true);
  };
  const stop = (signal: 'SIGKILL' | 'SIGTERM') => new Promise<void>((r) => {
    if (child.exitCode !== null || child.signalCode !== null) { r(); return; }
    child.once('exit', () => r());
    child.kill(signal);
  });
  await start();
  const { id } = await (await fetch(`${base}/api/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Dies', files: { 'main.tex': DOC, 'other.tex': 'Other file.\n' } }) })).json() as { id: string };
  return {
    base, id, start, stop,
    file: () => fs.readFileSync(path.join(dir, 'data', 'projects', id, 'main.tex'), 'utf8'),
    end: async () => { await stop('SIGKILL'); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}
type Server = Awaited<ReturnType<typeof ownServer>>;

async function open(browser: Browser, s: Server) {
  const context = await browser.newContext({ storageState: tourSeen(s.base) });
  const page = await context.newPage();
  await page.goto(`${s.base}/p/${s.id}`);
  await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
  return page;
}

async function type(page: Page, text: string) {
  await page.locator('.cm-line', { hasText: 'First paragraph.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(text);
}

/** Types, and kills the server once it has the text and before it has stored it. */
async function typeAndKill(page: Page, s: Server) {
  for (let i = 1; ; i++) {
    const word = ` Word${i}.`;
    await type(page, word);
    await expect(page.getByTestId('sync-status')).toHaveAttribute('data-unsynced', 'false');
    await s.stop('SIGKILL');
    if (!s.file().includes(word)) return word;
    expect(i, 'the server stored the text each time before it was killed').toBeLessThan(5);
    await s.start();
    await expect(page.getByTestId('sync-status')).toHaveText('Saved', { timeout: 40_000 });
  }
}

/** Closing the tab as a person does: whether it asked. It stays open if it did. */
async function closeAsks(page: Page) {
  let asked = false;
  page.once('dialog', (d) => { asked = true; void d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked || page.isClosed()).toBe(true);
  return asked;
}

const times = (text: string, word: string) => text.split(word).length - 1;

test.describe('the server dies before it has stored the last edits', () => {
  test.skip(!!process.env.ALDINE_URL, 'starts and kills servers of its own');

  test('the status line says that they may not be saved, closing asks, and they are stored once it is back', async ({ browser }) => {
    const s = await ownServer();
    try {
      const page = await open(browser, s);
      const status = page.getByTestId('sync-status');
      const word = await typeAndKill(page, s);
      await expect(status).toHaveText('Maybe not saved · reconnecting');
      await expect(status).toHaveAttribute('data-tip', /before the server had saved your last few seconds of typing.*Keep the tab open/);
      expect(await closeAsks(page)).toBe(true);
      await page.getByTestId('back-to-projects').click();
      await expect(page.getByTestId('dialog-title')).toHaveText('Your last edits may not be saved. Leave anyway?');
      await page.getByTestId('dialog-cancel').click();
      await s.start();
      await expect(status).toHaveText('Saved', { timeout: 40_000 });
      expect(times(s.file(), word)).toBe(1);
      expect(times(await page.locator('.cm-content').innerText(), word)).toBe(1);
      expect(await closeAsks(page)).toBe(false);
    } finally { await s.end(); }
  });

  test('a file left meanwhile keeps them until they are stored', async ({ browser }) => {
    const s = await ownServer();
    try {
      const page = await open(browser, s);
      const word = await typeAndKill(page, s);
      await expect(page.getByTestId('sync-status')).toHaveText('Maybe not saved · reconnecting');
      await page.getByTestId('file-tree').getByText('other.tex', { exact: true }).click();
      expect(await closeAsks(page)).toBe(true);
      await s.start();
      await expect.poll(() => times(s.file(), word), { timeout: 60_000 }).toBe(1);
      await expect(page.getByTestId('sync-status')).toHaveText('Saved', { timeout: 40_000 });
      await expect(page.getByTestId('app-dialog')).toHaveCount(0);
      expect(await closeAsks(page)).toBe(false);
    } finally { await s.end(); }
  });

  test('a project that is read-only once the server is back: they are offered, and the page shows what the server has', async ({ browser }) => {
    const s = await ownServer();
    try {
      const page = await open(browser, s);
      const word = await typeAndKill(page, s);
      await expect(page.getByTestId('sync-status')).toHaveText('Maybe not saved · reconnecting');
      await s.start({ ALDINE_PROTECTED_PROJECTS: s.id });
      await expect(page.getByTestId('dialog-title')).toHaveText('Your last edits to main.tex could not be saved', { timeout: 40_000 });
      await expect(page.getByTestId('dialog-message')).toContainText('This project can no longer be edited.');
      const download = page.waitForEvent('download');
      await page.getByTestId('dialog-confirm').click();
      expect(fs.readFileSync(await (await download).path(), 'utf8')).toContain(word);
      await expect(page.locator('.cm-content')).toContainText('First paragraph.');
      await expect(page.locator('.cm-content')).not.toContainText(word.trim());
      await expect(page.locator('.cm-content')).toHaveAttribute('aria-readonly', 'true');
      expect(await closeAsks(page)).toBe(false);
    } finally { await s.end(); }
  });

  test('an ordinary restart leaves no alarm, and the line stays at "Saved" while typing', async ({ browser }) => {
    const s = await ownServer();
    try {
      const page = await open(browser, s);
      const status = page.getByTestId('sync-status');
      await expect(status).toHaveText('Saved');
      await page.evaluate(() => {
        const seen = new Set<string>(), tips = new Set<string>();
        Object.assign(window, { seen, tips });
        const el = document.querySelector('[data-testid="sync-status"]')!;
        const look = () => { seen.add(el.textContent!); tips.add(el.getAttribute('data-tip')!); };
        new MutationObserver(look).observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
      });
      for (let i = 0; i < 12; i++) await type(page, ` w${i}`);
      await expect(status).toHaveAttribute('data-tip', 'Every edit made here is saved on the server.');
      expect(times(s.file(), ' w11')).toBe(1);
      const seen = await page.evaluate(() => { const w = window as unknown as { seen: Set<string>; tips: Set<string> }; return { texts: [...w.seen], tips: [...w.tips] }; });
      expect(seen.texts).toEqual(['Saved']);
      expect(seen.tips).toContain('Your latest edits are being saved. This takes a few seconds.');

      await type(page, ' Right before the restart.');
      await expect(status).toHaveAttribute('data-unsynced', 'false');
      await s.stop('SIGTERM');
      expect(times(s.file(), 'Right before the restart.')).toBe(1);
      await expect(status).toHaveAttribute('data-state', 'offline');
      await s.start();
      await expect(status).toHaveText('Saved', { timeout: 40_000 });
      expect(times(s.file(), 'Right before the restart.')).toBe(1);
      expect(await closeAsks(page)).toBe(false);
    } finally { await s.end(); }
  });
});
