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
const { lintFindings, lintDecisions, memoryWarnings } = await import('../src/memory-lint.ts');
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
eq(lintFindings('## F1\n- Holds: x\n- Evidence: (a file)\n').length, 1, 'a placeholder in parentheses is no evidence');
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

check(MEMORY_INSTRUCTIONS.includes('Keep refuted claims and dead ends, write a correction as a new entry, and leave a finding\'s Status at open or dead end: only a person sets checked or refuted.'), 'the instructions carry the one added sentence');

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
eq(h[1], { commit: h[1].commit, date: h[1].date, subject: 'Check F1', by: 'Ada' }, 'a person\'s commit has no assistant');
for (let i = 0; i < 12; i++) execFileSync('git', ['-c', 'user.name=Ben', '-c', 'user.email=ben@example.org', 'commit', '-q', '--allow-empty', '-m', `Step ${i}`], { cwd: wt });
r = await call('project_structure', { project: id });
eq(r.body.history.length, 10, 'at most ten');
eq(r.body.history[0].subject, 'Step 11', 'newest first');

await client.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Memory lint: ALL PASSED');
process.exit(0);
