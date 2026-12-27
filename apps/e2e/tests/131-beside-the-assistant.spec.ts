import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, openSidebarTab, cleanup } from './helpers';

/**
 * Working in the same text as an assistant: its edits can be taken back from
 * around one's own words, and they do not move the line being read.
 */

const MCP_TOKEN = process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp';
const BASE = process.env.ALDINE_URL || `http://localhost:${process.env.E2E_PORT || 3100}`;

async function connect(): Promise<Client> {
  const client = new Client({ name: 'aldine-e2e', version: '0.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { requestInit: { headers: { authorization: `Bearer ${MCP_TOKEN}` } } }));
  return client;
}
async function edit(client: Client, project: string, path: string, edits: Array<{ quote: string; replacement: string }>, message: string) {
  const res = await client.callTool({ name: 'edit_file', arguments: { project, path, edits, message } });
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
}
const put = (request: APIRequestContext, id: string, path: string, content: string) => request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } });
const read = async (request: APIRequestContext, id: string, path: string) => (await request.get(`/api/projects/${id}/file?branch=main&path=${path}`)).text();
const content = (page: Page) => page.locator('.cm-content');

const PAPER = [
  '\\documentclass{article}',
  '\\begin{document}',
  'The survey ran for two weeks. Response was low. We plan a second round.',
  '',
  'Heat rises in summer.',
  '\\end{document}',
  '',
].join('\n');

async function typeAfter(page: Page, line: string, typed: string, back = 0) {
  await page.locator('.cm-line', { hasText: line }).click();
  await page.keyboard.press('End');
  for (let i = 0; i < back; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type(typed);
}
async function revertRecent(page: Page) {
  await page.getByTestId('palette-open').click();
  await page.getByTestId('palette-input').fill('review the assistant');
  await expect(page.getByTestId('palette-item-review-claude')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await page.getByTestId('agent-revert').click();
  await page.getByTestId('dialog-confirm').click();
}

test.describe('taking an assistant’s edits back from around one’s own', () => {
  test('a word typed in the same paragraph stays and the assistant’s change goes; Undo brings it back', async ({ page, request }) => {
    const id = await createProject(request, 'Revert Around Typing');
    const client = await connect();
    try {
      await put(request, id, 'main.tex', PAPER);
      await openProject(page, id);
      await edit(client, id, 'main.tex', [{ quote: 'Response was low.', replacement: 'Response was surprisingly high.' }], 'Correct the response');
      await expect(content(page)).toContainText('surprisingly high');
      await typeAfter(page, 'The survey ran', ' MY-WORDS.');
      await revertRecent(page);
      await expect(content(page)).toContainText('Response was low. We plan a second round. MY-WORDS.');
      await expect(page.getByTestId('revert-left')).toHaveCount(0);
      await page.getByTestId('agent-revert-undo').click();
      await expect(content(page)).toContainText('Response was surprisingly high. We plan a second round. MY-WORDS.');
    } finally {
      await client.close().catch(() => {});
      await cleanup(request, id);
    }
  });

  test('a passage edited since stays, is named and opens; the rest goes', async ({ page, request }) => {
    const id = await createProject(request, 'Revert Except');
    const client = await connect();
    try {
      await put(request, id, 'main.tex', PAPER);
      await put(request, id, 'other.tex', 'Old text.\n');
      await openProject(page, id);
      await edit(client, id, 'main.tex', [{ quote: 'Response was low.', replacement: 'Response was surprisingly high.' }, { quote: 'Heat rises', replacement: 'Heat climbs' }], 'Two changes');
      await edit(client, id, 'other.tex', [{ quote: 'Old text.', replacement: 'New text.' }], 'Another file');
      await expect(content(page)).toContainText('Heat climbs');
      await typeAfter(page, 'The survey ran', 'VERY ', 'high. We plan a second round.'.length);
      await expect(content(page)).toContainText('surprisingly VERY high');
      await revertRecent(page);

      await expect(page.getByTestId('revert-left-title')).toHaveText('The assistant’s edits are reverted, except in 1 place');
      const place = page.getByTestId('revert-left-place');
      await expect(place).toContainText('main.tex, line 3');
      await expect(place).toContainText('surprisingly VERY high');
      await expect(place).toContainText('Before the change: “low”');
      await expect(content(page)).toContainText('Heat rises in summer.');
      expect(await read(request, id, 'other.tex')).toBe('Old text.\n');
      await place.click();
      await expect(page.getByTestId('revert-left')).toHaveCount(0);
      // the caret is on the passage: what is typed now lands there
      await expect(content(page)).toBeFocused();
      await page.waitForTimeout(300);
      await page.keyboard.type('HERE ');
      await expect(content(page)).toContainText('Response was HERE surprisingly VERY high.');
    } finally {
      await client.close().catch(() => {});
      await cleanup(request, id);
    }
  });

  test('Undo this change in History keeps the words typed in the same paragraph', async ({ page, request }) => {
    const id = await createProject(request, 'Undo Around Typing');
    const client = await connect();
    try {
      await put(request, id, 'main.tex', PAPER);
      await openProject(page, id);
      await edit(client, id, 'main.tex', [{ quote: 'Response was low.', replacement: 'Response was surprisingly high.' }], 'Correct the response');
      await expect(content(page)).toContainText('surprisingly high');
      await typeAfter(page, 'The survey ran', ' MY-WORDS.');
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-panel').getByText('Correct the response').click();
      await page.getByTestId('diff-undo').click();
      await expect(content(page)).toContainText('Response was low. We plan a second round. MY-WORDS.');
    } finally {
      await client.close().catch(() => {});
      await cleanup(request, id);
    }
  });

  test('an undo from History that left a passage can be taken back from its list', async ({ page, request }) => {
    const id = await createProject(request, 'Undo The Undo');
    const client = await connect();
    try {
      await put(request, id, 'main.tex', PAPER);
      await openProject(page, id);
      await edit(client, id, 'main.tex', [{ quote: 'Response was low.', replacement: 'Response was surprisingly high.' }, { quote: 'Heat rises', replacement: 'Heat climbs' }], 'Two corrections');
      await expect(content(page)).toContainText('Heat climbs');
      await typeAfter(page, 'The survey ran', 'VERY ', 'high. We plan a second round.'.length);
      await openSidebarTab(page, 'history');
      await page.getByTestId('history-panel').getByText('Two corrections').click();
      await page.getByTestId('diff-undo').click();
      await expect(page.getByTestId('revert-left-title')).toHaveText('“Two corrections” is undone, except in 1 place');
      await expect(content(page)).toContainText('Heat rises');
      await page.getByTestId('revert-left-undo').click();
      await expect(page.getByTestId('revert-left')).toHaveCount(0);
      await expect(content(page)).toContainText('Heat climbs');
      await expect(content(page)).toContainText('surprisingly VERY high');
      await expect(page.getByTestId('history-redo')).toHaveCount(0);
    } finally {
      await client.close().catch(() => {});
      await cleanup(request, id);
    }
  });
});

const LONG = ['\\documentclass{article}', '\\begin{document}', 'Opening line.', '', ...Array.from({ length: 80 }, (_, i) => `Paragraph ${i} of the text, which says a little about its number.\n`), '\\end{document}', ''].join('\n');

for (const mode of ['source', 'visual'] as const) {
  test(`an assistant’s edit above the view leaves the line being read where it is (${mode})`, async ({ page, request }) => {
    const id = await createProject(request, `Steady ${mode}`);
    const client = await connect();
    try {
      await put(request, id, 'main.tex', LONG);
      await page.addInitScript((m) => window.localStorage.setItem('aldine.editorMode', m), mode);
      await openProject(page, id);
      await expect(content(page)).toContainText('Opening line.');
      const scroller = page.locator('.cm-scroller').first();
      const line = page.locator('.cm-line', { hasText: 'Paragraph 40 of' });
      await content(page).focus();
      await expect(async () => {
        await scroller.evaluate((el) => { el.scrollTop += 400; });
        await expect(line).toBeInViewport({ timeout: 200 });
      }).toPass();
      await page.waitForTimeout(800);
      const y = async () => (await line.boundingBox())!.y;
      const height = () => scroller.evaluate((el) => el.scrollHeight);
      for (const n of [1, 2, 3]) {
        const before = await y(), tall = await height();
        await edit(client, id, 'main.tex', [{ quote: 'Opening line.', replacement: `Opening line.\n\nAdded above ${n}.\n\nAnd one more ${n}.` }], `Add above ${n}`);
        await expect.poll(height).toBeGreaterThan(tall + 20);
        await page.waitForTimeout(400);
        expect(Math.abs((await y()) - before), `edit ${n} moved the line`).toBeLessThan(2);
      }
    } finally {
      await client.close().catch(() => {});
      await cleanup(request, id);
    }
  });
}
