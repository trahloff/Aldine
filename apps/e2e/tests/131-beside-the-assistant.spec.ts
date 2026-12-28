import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { APIRequestContext, Page } from '@playwright/test';
import { test, expect } from '../fixtures';
import { createProject, openProject, cleanup } from './helpers';

/**
 * Working in the same text as an assistant: its edits do not move the line
 * being read.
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
const content = (page: Page) => page.locator('.cm-content');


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
