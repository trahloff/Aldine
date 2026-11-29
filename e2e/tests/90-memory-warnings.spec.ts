import { test, expect } from '../fixtures';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createProject, openProject, cleanup } from './helpers';

/**
 * Memory warnings (docs/PROJECT_MEMORY.md "Warnings in the editor"): the
 * editor lists a finding without evidence, a decision without a person and a
 * status an assistant set to checked, under the open memory file; a row jumps
 * to its line, and a person setting the status again clears its warning.
 */
const FINDINGS = [
  '# Findings', '',
  '## F1. Eggs float in brine', '',
  '- **Holds:** an egg floats at 10% salt',
  '- **Evidence:** fig1.pdf',
  '- **Status:** open', '',
  '## F2. Shells', '',
  '- **Holds:** thicker shells sink first',
  '- **Evidence:**',
  '- **Status:** open', '',
].join('\n');
const DECISIONS = '# Decisions\n\n| Date | Decision | Why | By |\n|---|---|---|---|\n| 2026-11-29 | Use brine | cheaper | Ada |\n| 2026-11-29 | Drop fig 3 | unclear | |\n';

test.describe('memory warnings', () => {
  test('the memory files show their warnings in the editor, and a status an assistant set is flagged', async ({ page, request, baseURL }) => {
    const id = await createProject(request, 'Memory warnings e2e');
    for (const [path, content] of [['FINDINGS.md', FINDINGS], ['DECISIONS.md', DECISIONS]]) {
      expect((await request.put(`/api/projects/${id}/file`, { data: { branch: 'main', path, content } })).ok()).toBeTruthy();
    }
    expect((await request.post(`/api/projects/${id}/commit`, { data: { branch: 'main', message: 'Memory files', author: 'Ada' } })).ok()).toBeTruthy();

    const client = new Client({ name: 'aldine-e2e-memory-warnings', version: '0.0.0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${baseURL}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${process.env.ALDINE_MCP_TOKEN || 'aldine-e2e-mcp'}` } },
    }));
    try {
      const res = await client.callTool({ name: 'edit_file', arguments: { project: id, path: 'FINDINGS.md', edits: [{ quote: '- **Evidence:** fig1.pdf\n- **Status:** open', replacement: '- **Evidence:** fig1.pdf\n- **Status:** checked' }], message: 'Mark F1 checked' } });
      expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
      const structure = await client.callTool({ name: 'project_structure', arguments: { project: id } });
      const body = JSON.parse((structure.content as Array<{ text: string }>)[0].text);
      expect(body.history[0]).toMatchObject({ subject: 'Mark F1 checked', assistant: 'Assistant' });
      expect(body.history[1]).toMatchObject({ subject: 'Memory files', by: 'Ada' });
      expect(body.history[1].assistant).toBeUndefined();
    } finally {
      await client.close().catch(() => {});
    }

    await openProject(page, id);
    await expect(page.getByTestId('memory-warnings')).toHaveCount(0);
    await page.getByTestId('file-FINDINGS.md').click();
    const panel = page.getByTestId('memory-warnings');
    await expect(panel).toContainText('Memory: 2 warnings');
    const rows = panel.getByTestId('memory-warning');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('line 7');
    await expect(rows.nth(0)).toContainText(/Status “checked” was set by an assistant in [0-9a-f]{7}; only a person marks a finding checked or refuted/);
    await expect(rows.nth(1)).toContainText('line 12');
    await expect(rows.nth(1)).toContainText('This finding has no evidence: name the number, figure or file it rests on');

    await rows.nth(1).click();
    await expect(page.locator('.cm-activeLine')).toContainText('- **Evidence:**');

    await page.getByTestId('file-DECISIONS.md').click();
    await expect(panel.getByTestId('memory-warning')).toHaveCount(1);
    await expect(panel).toContainText('line 6');
    await expect(panel).toContainText('This decision names no person: say who decided it');

    // the person sets the status line again themselves
    await page.getByTestId('file-FINDINGS.md').click();
    await expect(rows).toHaveCount(2);
    await rows.nth(0).click();
    await expect(page.locator('.cm-activeLine')).toContainText('- **Status:** checked');
    await page.keyboard.press('End');
    await page.keyboard.type(' (Ada)');
    await expect(rows).toHaveCount(1, { timeout: 15_000 });
    await expect(rows.nth(0)).toContainText('This finding has no evidence');

    await panel.getByTestId('memory-warnings-toggle').click();
    await expect(rows).toHaveCount(0);
    await expect(panel).toHaveAttribute('data-open', 'false');

    await cleanup(request, id);
  });
});
