/**
 * Memory lint (docs/PROJECT_MEMORY.md "Warnings in the editor"): findings
 * without evidence, decisions without a person, and a checked or refuted
 * status last set in an assistant's commit. project_structure returns the
 * last commits with the person and the assistant client.
 *
 * In-memory MCP transport against real stores; env is set before any src import.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-memory-lint-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'REMOTE_PROVIDERS', 'TEMPLATE_REPOS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const gitops = await import('../src/gitops.ts');
const { lintFindings, lintDecisions, memoryWarnings, personStatusLines } = await import('../src/memory-lint.ts');
const { historyRow } = await import('../src/mcp/tools.ts');
const { createMcpServer, MEMORY_INSTRUCTIONS } = await import('../src/mcp/server.ts');
const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');

// ---- findings, as text ----
const FINDINGS = [
  '# Findings', '',
  '## F1. (first finding)', '', '- **Holds:**', '- **Evidence:**', '- **Confidence:**', '- **Status:** open', '',
  '## F2. Eggs float in brine', '', '- **Holds:** an egg floats at 10% salt', '- **Evidence:**', '- **Status:** checked', '',
  '## F3. Old entry', '', '- **Holds:** written before Status existed', '- **Evidence:** fig2.pdf', '',
  '## F4. Shell thickness', '', '- **Holds:** thicker shells sink first', '- **Evidence:** table 1', '- **Status:** Refuted by F5', '',
  '```', '## F9. inside a code block', '- **Holds:** x', '```',
].join('\n');
const lineOf = (s) => FINDINGS.split('\n').indexOf(s) + 1;
let w = lintFindings(FINDINGS);
eq(w.map((x) => x.line), [FINDINGS.split('\n').indexOf('- **Evidence:**', lineOf('## F2. Eggs float in brine')) + 1], 'only F2 lacks evidence: the empty F1, an old entry and a code block are not flagged');
eq(w[0].message, 'This finding has no evidence: name the number, figure or file it rests on', 'the evidence message');
eq(lintFindings('## F1\n- Holds: x\n- Evidence: (fig. 2)\n').length, 0, 'a value in parentheses is a value');

// a value written as an indented list under its field
const LISTED = '## F1\n- **Holds:**\n  - eggs float\n- **Evidence:**\n  - fig1.pdf\n  - table 2\n- **Status:** checked\n';
eq(lintFindings(LISTED), [], 'evidence on the lines below its field counts');
eq(lintFindings(LISTED, () => ({ agent: true })).map((x) => x.line), [7], 'and the status is still checked when Holds is a list');
eq(lintFindings('## F1\n- **Holds:**\n  - eggs float\n- **Evidence:**\n- **Status:** open\n').map((x) => x.line), [4], 'a listed Holds with no evidence is flagged');
eq(lintFindings('## F1\n- **Status:** refuted\n', () => ({ agent: true })).length, 1, 'the status check does not wait for Holds');

// markup around the status
for (const v of ['`checked`', '**checked**', '_refuted_', '*Checked*', '`refuted` by F3']) {
  eq(lintFindings(`## F1\n- Holds: x\n- Evidence: y\n- Status: ${v}\n`, () => ({ agent: true })).length, 1, `${v} reads as a person's status`);
}
eq(personStatusLines('## F1\n- Status: open\n## F2\n- Status: dead end\n'), [], 'no blame needed without checked or refuted');
eq(personStatusLines('## F1\n- Status: open\n## F2\n- Status: **checked**\n'), [4], 'only the checked line needs it');

// fences: ``` inside ~~~ does not end the block
eq(lintFindings('~~~\n```\n~~~x\n## F9\n- Holds: x\n~~~\n## F1\n- Holds: y\n- Evidence: z\n'), [], 'a heading inside a ~~~ fence with ``` in it is not a finding');

// long lines stay linear
for (const line of [' '.repeat(200_000), `- ${'a '.repeat(100_000)}`, `|${' '.repeat(200_000)}x`, `| -- |${' '.repeat(200_000)}`]) {
  const t0 = performance.now();
  lintFindings(`## F1\n${line}\n`);
  lintDecisions(`| Date | By |\n${line}\n|---|---|\n${line}\n`);
  const ms = performance.now() - t0;
  check(ms < 50, `a 200k-character line lints in under 50 ms (took ${ms.toFixed(1)} ms)`);
}
eq(lintFindings('## F1\n- **Holds**: x\n- **Evidence**: y\n').length, 0, 'the colon may sit outside the bold');

const byAssistant = (n) => (n === lineOf('- **Status:** checked') || n === lineOf('- **Status:** Refuted by F5') ? { agent: true, hash: 'abcdef1234567', client: 'Claude Code' } : { agent: false });
w = lintFindings(FINDINGS, byAssistant).filter((x) => x.message.startsWith('Status'));
eq(w.map((x) => x.line), [lineOf('- **Status:** checked'), lineOf('- **Status:** Refuted by F5')], 'checked and refuted set by an assistant are flagged');
eq(w[0].message, 'Status “checked” was set by an assistant (Claude Code) in abcdef1; only a person marks a finding checked or refuted', 'the status message names the client and the commit');
eq(w[1].message.slice(0, 18), 'Status “refuted” w', 'refuted reads in lower case');
eq(lintFindings(FINDINGS, () => ({ agent: false })).filter((x) => x.message.startsWith('Status')).length, 0, 'a person setting them is fine');
eq(lintFindings('## F1\n- Holds: x\n- Evidence: y\n- Status: dead end\n', () => ({ agent: true })).length, 0, 'an assistant may record a dead end');

// ---- decisions, as text ----
const DECISIONS = [
  '# Decisions', '', '| Date | Decision | Why | By |', '|---|---|---|---|',
  '| 2026-11-20 | Use brine | cheaper | Ada |',
  '| 2026-11-21 | Drop fig 3 | unclear | |',
  '| 2026-11-22 | Rename F2 | clearer | Assistant |',
  '| | | | |',
  '| 2026-11-23 | a \\| b | | Ben |',
  '', '## D4. Submit to JEB', '- **Decision:** submit in March', '- **By:**',
  '', '## D5. Keep the title', '- **Decision:** as is', '- **By:** Ben',
].join('\n');
const dl = DECISIONS.split('\n');
w = lintDecisions(DECISIONS);
eq(w.map((x) => x.line), [dl.indexOf('| 2026-11-21 | Drop fig 3 | unclear | |') + 1, dl.indexOf('| 2026-11-22 | Rename F2 | clearer | Assistant |') + 1, dl.indexOf('- **By:**') + 1], 'an empty By, an assistant as By, and a section without a person');
eq(w[0].message, 'This decision names no person: say who decided it', 'the decision message');
eq(lintDecisions('# Decisions\n\n| Date | Decision | Why | By |\n|---|---|---|---|\n').length, 0, 'the empty template table is fine');

// ---- through the server: blame tells an assistant's status from a person's ----
const ada = await auth.register('ada@example.com', 'password123', 'Ada');
const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
await createMcpServer({ user: { id: ada.id, email: ada.email, name: ada.name }, tokenScope: { tokenId: 't-ada', projectIds: null, clientName: 'Claude Code' } }, '').connect(serverSide);
const client = new Client({ name: 'memory-lint-test', version: '0.0.0' });
await client.connect(clientSide);
const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content[0].text;
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  return { isError: !!res.isError, body };
};

check(MEMORY_INSTRUCTIONS.includes('Keep refuted claims and dead ends and write a correction as a new entry; never set a finding\'s Status to checked or refuted: only a person does.'), 'the instructions carry the one added sentence');
const tools = await client.listTools();
check(/only a person sets a finding's Status to checked or refuted/.test(tools.tools.find((t) => t.name === 'project_structure').description), 'and the project_structure description carries the rule');

// ---- history rows: no addresses, assistant labels from combined commits ----
const H = { hash: 'abcdef1234567890abcdef1234567890abcdef12', date: '2026-11-29T10:00:00+01:00', message: 'x' };
eq(historyRow({ ...H, author: 'Assistant', onBehalfOf: 'ada@example.com', client: 'ChatGPT' }).by, 'ada', 'an email On-behalf-of shows its local part only');
eq(historyRow({ ...H, author: 'Ben', coAuthors: ['ChatGPT (for Ada)', 'Claude Code (for eve@example.org)', 'Assistant', 'Cy'] }),
  { commit: 'abcdef1', date: '2026-11-29', subject: 'x', by: 'Ben, Ada, eve, Cy', assistant: 'ChatGPT, Claude Code, Assistant' }, 'co-author labels of assistants go to assistant, their people to by');
eq(historyRow({ ...H, author: 'Aldine' }), { commit: 'abcdef1', date: '2026-11-29', subject: 'x' }, 'the server identity names nobody');

let r = await call('create_project', { name: 'Egg paper', template: 'article-memory' });
const id = r.body.id;
const seeded = fs.readFileSync(path.join(await gitops.ensureWorktree(id, 'main'), 'FINDINGS.md'), 'utf8');
check(/- \*\*Status:\*\* open/.test(seeded) && /\*\*Kind:\*\*/.test(seeded) && /dead end/.test(seeded), 'the template has Status and Kind');
eq(await memoryWarnings(id, 'main'), [], 'a fresh project from the template has no warnings');

r = await call('edit_file', { project: id, path: 'FINDINGS.md', edits: [{ quote: '## F1. (first finding)\n\n- **Holds:**\n- **Evidence:**', replacement: '## F1. Eggs float in brine\n\n- **Holds:** an egg floats at 10% salt\n- **Evidence:** fig1.pdf' }, { quote: '- **Status:** open', replacement: '- **Status:** checked' }], message: 'Record F1' });
check(!r.isError, `the assistant records a finding (got ${JSON.stringify(r.body)})`);
w = await memoryWarnings(id, 'main');
eq(w.length, 1, `one warning (got ${JSON.stringify(w)})`);
eq([w[0].path, w[0].line], ['FINDINGS.md', seeded.split('\n').indexOf('- **Status:** open') + 1], 'on the status line of FINDINGS.md');
check(/^Status “checked” was set by an assistant \(Claude Code\) in [0-9a-f]{7}; only a person/.test(w[0].message), `naming the client (got ${w[0].message})`);

// a person sets the same line again: no warning
const wt = await gitops.ensureWorktree(id, 'main');
const file = path.join(wt, 'FINDINGS.md');
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- **Status:** checked', '- **Status:** checked (Ada)'));
execFileSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', 'commit', '-qam', 'Check F1'], { cwd: wt });
eq(await memoryWarnings(id, 'main'), [], 'once a person sets it, the warning goes');
r = await call('edit_file', { project: id, path: 'FINDINGS.md', edits: [{ quote: '- **Status:** checked (Ada)', replacement: '-   **Status:**  checked (Ada)' }], message: 'Respace F1' });
check(!r.isError, 'the assistant only respaces the status line');
eq(await memoryWarnings(id, 'main'), [], 'a whitespace change by an assistant does not make the status its own');

// a decision the assistant wrote without a person
r = await call('edit_file', { project: id, path: 'DECISIONS.md', edits: [{ quote: '|---|---|---|---|', replacement: '|---|---|---|---|\n| 2026-11-29 | Use brine | cheaper | |' }], message: 'Record a decision' });
check(!r.isError, 'the assistant adds a decision row');
w = await memoryWarnings(id, 'main');
eq(w.map((x) => [x.path, x.message]), [['DECISIONS.md', 'This decision names no person: say who decided it']], 'the row without a person is flagged');

// ---- project_structure: the last commits, with the person and the client ----
r = await call('project_structure', { project: id });
const h = r.body.history;
check(Array.isArray(h) && h.length >= 3 && h.length <= 10, `history lists the recent commits (got ${JSON.stringify(h)})`);
eq(h[0], { commit: h[0].commit, date: h[0].date, subject: 'Record a decision', by: 'Ada', assistant: 'Claude Code' }, 'an assistant commit names the person and the client');
check(/^[0-9a-f]{7}$/.test(h[0].commit) && /^\d{4}-\d{2}-\d{2}$/.test(h[0].date), 'with a short hash and the date');
eq(h[2], { commit: h[2].commit, date: h[2].date, subject: 'Check F1', by: 'Ada' }, 'a person\'s commit has no assistant');
for (let i = 0; i < 12; i++) execFileSync('git', ['-c', 'user.name=Ben', '-c', 'user.email=ben@example.org', 'commit', '-q', '--allow-empty', '-m', `Step ${i}`], { cwd: wt });
r = await call('project_structure', { project: id });
eq(r.body.history.length, 10, 'at most ten');
eq(r.body.history[0].subject, 'Step 11', 'newest first');

await client.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Memory lint: ALL PASSED');
process.exit(0);
