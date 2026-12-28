import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, cleanup } from './helpers';

/** What the page says of a revert: while it runs, wherever the person is when the answer comes, and when it fails. */

const MCP_TOKEN = process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp';
const BASE = process.env.ALDINE_URL || `http://localhost:${process.env.E2E_PORT || 3100}`;
const PAPER = '\\documentclass{article}\n\\begin{document}\nThe survey ran for two weeks. Response was low. We plan a second round.\n\nHeat rises in summer.\n\\end{document}\n';
const content = (page: Page) => page.locator('.cm-content');
const left = (page: Page) => page.getByTestId('revert-left');
const toasts = (page: Page) => page.getByTestId('toasts');
const BUSY = { status: 429, json: { error: 'Could not revert yet — the server is busy comparing other reverts with later edits. Try again in a moment' } };

/** A project in which the assistant made one commit of two changes. */
async function withEdits(page: Page, request: APIRequestContext, name: string, run: (id: string) => Promise<void>) {
  const id = await createProject(request, name);
  try {
    await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path: 'main.tex', content: PAPER } });
    await openProject(page, id);
    const client = new Client({ name: 'aldine-e2e', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${MCP_TOKEN}` } } }));
    const edits = [{ quote: 'Response was low.', replacement: 'Response was surprisingly high.' }, { quote: 'Heat rises', replacement: 'Heat climbs' }];
    const res = await client.callTool({ name: 'edit_file', arguments: { project: id, path: 'main.tex', edits, message: 'Two corrections' } });
    await client.close().catch(() => {});
    expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    await expect(content(page)).toContainText('Heat climbs');
    await run(id);
  } finally {
    await cleanup(request, id);
  }
}
async function typeIn(page: Page, line: string, typed: string, before: string) {
  await page.locator('.cm-line', { hasText: line }).click();
  await page.keyboard.press('End');
  for (let i = 0; i < before.length; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type(typed);
}
const typeOver = (page: Page) => typeIn(page, 'The survey ran', 'VERY ', 'high. We plan a second round.');
async function openReview(page: Page) {
  await page.getByTestId('palette-open').click();
  await page.getByTestId('palette-input').fill('review the assistant');
  await expect(page.getByTestId('palette-item-review-claude')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
}
async function revertRecent(page: Page) {
  await openReview(page);
  await page.getByTestId('agent-revert').click();
  await page.getByTestId('dialog-confirm').click();
}
async function openChange(page: Page) {
  await openSidebarTab(page, 'history');
  await page.getByTestId('history-panel').getByText('Two corrections', { exact: true }).first().click();
}

test('a redo that leaves a passage shows it on whatever tab the person is', async ({ page, request }) => {
  await withEdits(page, request, 'Redo Elsewhere', async () => {
    await openChange(page);
    await page.getByTestId('diff-undo').click();
    await expect(content(page)).toContainText('Heat rises');
    await openSidebarTab(page, 'files');
    await page.getByTestId('history-redo').hover();
    await typeIn(page, 'The survey ran', 'VERY ', 'w. We plan a second round.');
    await page.getByTestId('history-redo').click();
    await expect(page.getByTestId('revert-left-title')).toHaveText('“Two corrections” is back, except in 1 place');
    await expect(left(page)).toBeVisible();
    await expect(left(page)).toContainText('Everything else was brought back.');
    await expect(page.getByTestId('revert-left-place')).toContainText('Before the revert: “surprisingly high”');
    await page.keyboard.press('Escape');
    await expect(left(page)).toHaveCount(0);
    await page.getByTestId('palette-open').click();
    await expect(page.getByTestId('palette-input')).toBeVisible();
  });
});

test('a deleted file that is not put back is named, and does not open', async ({ page, request }) => {
  await withEdits(page, request, 'Not Put Back', async (id) => {
    await page.route('**/revert', (r) => r.fulfill({ json: { ok: true, hash: 'abcdef1234', left: [{ file: 'intro.tex', line: 1, text: '', back: '', why: 'not-back', missing: true }] } }));
    await revertRecent(page);
    const place = page.getByTestId('revert-left-place');
    await expect(place).toContainText('This file was deleted and is not put back: its text, or something very like it,');
    await place.click();
    await expect(left(page)).toBeVisible();
    await expect(left(page).locator('button[data-testid="revert-left-place"]')).toHaveCount(0);
    await page.getByTestId('revert-left-close').click();
    await expect(content(page)).toContainText('The survey ran');
    expect((await request.get(`/api/projects/${id}/file?branch=main&path=intro.tex`)).status()).toBe(404);
  });
});

test('a revert that takes long says so, and a second one cannot start', async ({ page, request }) => {
  await withEdits(page, request, 'Slow Revert', async () => {
    await typeOver(page);
    let calls = 0, go = () => {};
    await page.route('**/revert', async (r) => { calls++; await new Promise<void>((f) => { go = f; }); await r.continue(); });
    await revertRecent(page);
    const button = page.getByTestId('agent-revert');
    await expect(button).toHaveText('Reverting…');
    await expect(button).toHaveAttribute('aria-disabled', 'true');
    // the notifications are a live region: this is what a screen reader says
    await expect(toasts(page)).toContainText('Reverting…');
    await button.click({ force: true });
    await expect(page.getByTestId('dialog-confirm')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(toasts(page)).toContainText('Reverting…');
    await openChange(page);
    await expect(page.getByTestId('diff-undo')).toHaveText('Reverting…');
    await page.getByTestId('diff-undo').click({ force: true });
    await page.waitForTimeout(300);
    expect(calls).toBe(1);
    go();
    await expect(page.getByTestId('revert-left-title')).toHaveText('The assistant’s edits are reverted, except in 1 place');
    await expect(toasts(page)).not.toContainText('Reverting…');

    const undo = page.getByTestId('revert-left-undo');
    await undo.click();
    await expect(undo).toHaveText('Bringing back…');
    await undo.click({ force: true });
    await page.waitForTimeout(300);
    expect(calls).toBe(2);
    go();
    await expect(left(page)).toHaveCount(0);
    await expect(content(page)).toContainText('Heat climbs');
  });
});

test('an answer that comes after a branch switch names its branch and shows no list', async ({ page, request }) => {
  await withEdits(page, request, 'Switched Away', async (id) => {
    await typeOver(page);
    await request.post(`/api/projects/${id}/branches`, { data: { name: 'side', from: 'main' } });
    let go = () => {};
    await page.route('**/revert', async (r) => { await new Promise<void>((f) => { go = f; }); await r.continue(); });
    await revertRecent(page);
    await expect(page.getByTestId('agent-revert')).toHaveText('Reverting…');
    await page.keyboard.press('Escape');
    await page.evaluate((u) => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, `/p/${id}?branch=side`);
    await expect(page.getByTestId('code-pane')).toHaveAttribute('data-loaded', 'true');
    await page.waitForTimeout(500);
    go();
    await expect(toasts(page)).toContainText('On main: The assistant’s edits are reverted, except in 1 place edited or moved since');
    await expect(left(page)).toHaveCount(0);
  });
});

test('undoing the revert can be tried again after the server was busy', async ({ page, request }) => {
  await withEdits(page, request, 'Busy Undo', async () => {
    await typeOver(page);
    let busy = false;
    await page.route('**/revert', (r) => (busy ? r.fulfill(BUSY) : r.continue()));
    await revertRecent(page);
    await expect(left(page)).toBeVisible();
    busy = true;
    await page.getByTestId('revert-left-undo').click();
    await expect(toasts(page)).toContainText('the server is busy');
    await expect(left(page)).toBeVisible();
    await expect(page.getByTestId('revert-left-undo')).toHaveText('Undo the revert');
    // from the notification as well, once the list is closed
    await page.getByTestId('revert-left-close').click();
    await page.getByTestId('agent-revert-undo').click();
    await expect(toasts(page)).toContainText('the server is busy');
    busy = false;
    await expect(page.getByTestId('agent-revert-undo')).toHaveText('Try again');
    await page.getByTestId('agent-revert-undo').click();
    await expect(content(page)).toContainText('Heat climbs');
    await expect(page.getByTestId('agent-revert-undo')).toHaveCount(0);
  });
});

test('on a phone the focus is back on the page when the list closes', async ({ browser, request }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  try {
    await withEdits(page, request, 'Phone Focus', async () => {
      await page.route('**/revert', (r) => r.fulfill({ json: { ok: true, hash: 'abcdef1234', left: [{ file: 'main.tex', line: 3, text: 'high', back: 'low', why: 'edited' }] } }));
      await page.getByTestId('agent-session-review').click({ timeout: 60_000 });
      await page.getByTestId('agent-revert').click();
      await page.getByTestId('dialog-confirm').click();
      await expect(left(page)).toBeVisible();
      await expect(page.getByTestId('agent-review-modal')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(left(page)).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(false);
    });
  } finally {
    await context.close();
  }
});
