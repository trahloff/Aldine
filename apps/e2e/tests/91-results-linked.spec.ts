import crypto from 'node:crypto';
import { test, expect } from '../fixtures';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createProject, openProject, cleanup } from './helpers';

/**
 * Results linked to the text (docs/RESULTS.md): the editor flags a figure
 * without a RESULTS.md row under main.tex, and an output an assistant changed
 * (and that no longer matches its Output SHA-256) under RESULTS.md, with the
 * blind spot said in the panel. Visual mode draws \result{key} as its value,
 * or ??key, and touring it changes no byte.
 */
const CSV = 'egg,floats\n1,yes\n';
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const MAIN = [
  '\\documentclass{article}',
  '\\usepackage{graphicx}',
  '\\usepackage{aldine-results}',
  '\\begin{document}',
  'Eggs float at \\result{salt} salt.',
  '\\includegraphics{figures/brine}',
  'The rest is prose. Missing: \\result{gone}.',
  '\\end{document}',
  '',
].join('\n');
const RESULTS = [
  '# Results', '',
  '| Output | Output SHA-256 | Made by | Inputs | Raw data (location, SHA-256) |',
  '|---|---|---|---|---|',
  `| \`tables/eggs.csv\` | ${sha(CSV)} | count.py | lab notes | |`,
  '',
].join('\n');
const VALUES = '\\resultdef{salt}{10\\,\\%}\n';

async function seed(request: Parameters<typeof createProject>[0], name: string) {
  const id = await createProject(request, name);
  for (const [path, content] of [['main.tex', MAIN], ['RESULTS.md', RESULTS], ['results/values.tex', VALUES], ['tables/eggs.csv', CSV], ['figures/brine.png', 'png']]) {
    expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
  }
  expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Paper and results', author: 'Ada' } })).ok()).toBeTruthy();
  return id;
}

test.describe('results linked to the text', () => {
  test('a figure without a RESULTS row and an output an assistant changed are flagged', async ({ page, request, baseURL }) => {
    const id = await seed(request, 'Results e2e');
    const client = new Client({ name: 'aldine-e2e-results', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp'}` } },
    }));
    try {
      const res = await client.callTool({ name: 'write_file', arguments: { project: id, path: 'tables/eggs.csv', content: `${CSV}2,yes\n`, message: 'Add egg 2' } });
      expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    } finally {
      await client.close().catch(() => {});
    }

    await openProject(page, id);
    await page.getByTestId('file-main.tex').click();
    const panel = page.getByTestId('memory-warnings');
    await expect(panel).toContainText('Results: 2 warnings');
    const rows = panel.getByTestId('memory-warning');
    await expect(rows.nth(0)).toContainText('line 6');
    await expect(rows.nth(0)).toContainText('Figure figures/brine.png has no row in RESULTS.md: add the script or command that makes it');
    await expect(rows.nth(1)).toContainText('line 7');
    await expect(rows.nth(1)).toContainText('Result “gone” is not defined in results/values.tex: run the script that writes it, or check the key');
    await expect(page.getByTestId('results-blind-spot')).toHaveCount(0);
    await rows.nth(0).click();
    await expect(page.locator('.cm-activeLine')).toContainText('\\includegraphics{figures/brine}');

    await page.getByTestId('file-RESULTS.md').click();
    await expect(panel).toContainText('Results: 2 warnings');
    await expect(rows.nth(0)).toContainText('line 5');
    await expect(rows.nth(0)).toContainText('tables/eggs.csv no longer matches its Output SHA-256');
    await expect(rows.nth(1)).toContainText(/tables\/eggs\.csv was last changed by an assistant in [0-9a-f]{7}: check it came from its script/);
    await expect(page.getByTestId('results-blind-spot')).toHaveText('Only assistants connected to Aldine are seen here: an assistant running on your own computer commits under your name.');

    // the person adds the figure's row: its warning goes, nothing in the text changed
    await page.locator('.cm-line', { hasText: 'count.py' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type('\n| `figures/brine.png` | | plot.py | eggs.csv | |');
    await page.getByTestId('file-main.tex').click();
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows.nth(0)).toContainText('Result “gone”');
    expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(MAIN);

    await cleanup(request, id);
  });

  test('visual mode draws \\result{key} as its value and a tour over it changes no byte', async ({ page, request }) => {
    await page.addInitScript(() => window.localStorage.setItem('aldine.editorMode', 'visual'));
    const id = await seed(request, 'Results visual e2e');
    try {
      await openProject(page, id);
      await page.locator('.cm-line', { hasText: 'The rest is prose.' }).click({ position: { x: 4, y: 4 } });
      const chips = page.getByTestId('vis-chip-result');
      await expect(chips).toHaveCount(2);
      await expect(chips.nth(0)).toHaveText('Result: 10\u2009%');
      await expect(chips.nth(0)).toHaveAttribute('data-state', 'value');
      await expect(chips.nth(1)).toHaveText('Result: ??gone');
      await expect(chips.nth(1)).toHaveAttribute('data-state', 'missing');

      // a click shows the source with the caret on the key
      await chips.nth(0).click();
      await expect(page.locator('.cm-activeLine')).toContainText('\\result{salt}');
      await expect(chips).toHaveCount(1);
      for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight');
      for (let i = 0; i < 16; i++) await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Home');
      await expect(chips).toHaveCount(2);
      await page.waitForTimeout(3000);
      expect(await (await request.get(`/api/projects/${id}/file?branch=main&path=main.tex`)).text()).toBe(MAIN);
    } finally {
      await cleanup(request, id);
    }
  });
});
