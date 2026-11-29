import * as store from './store.js';
import * as gitops from './gitops.js';
import { flushBranchDocs, docView } from './collab.js';

/**
 * Read-only checks of the project memory files (docs/PROJECT_MEMORY.md),
 * shown as warnings in the editor. Nothing here writes, commits or blocks:
 * the files stay text people and assistants edit freely.
 */

export interface MemoryWarning { path: string; line: number; message: string }

/** Who last changed a line (1-based), as blame reads it; undefined when unknown. */
export type LineAuthor = (line: number) => { agent: boolean; hash?: string; client?: string } | undefined;

export const LINTED_MEMORY_FILES = ['FINDINGS.md', 'DECISIONS.md'] as const;

/** `- **Name:** value`, also without the bullet or the bold. */
const FIELD = /^\s*(?:[-*+]\s+)?(?:\*\*|__)?([A-Za-z][A-Za-z ]*?)(?:\*\*|__)?\s*:\s*(?:\*\*|__)?\s*(.*)$/;
const HEADING = /^#{2,6}\s+\S/;
/** A status only a person may set (R15.2). */
const PERSON_STATUS = /^(checked|refuted)\b/i;
/** The template's placeholder text in parentheses is not a value. */
const filled = (v: string) => v.replace(/^\(.*\)$/, '').trim() !== '';

interface Section { line: number; fields: Map<string, { line: number; value: string }> }

function sections(lines: string[]): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence;
    if (fence) return;
    if (HEADING.test(l)) { cur = { line: i + 1, fields: new Map() }; out.push(cur); return; }
    const m = cur && FIELD.exec(l);
    if (m && cur && !cur.fields.has(m[1].toLowerCase())) cur.fields.set(m[1].toLowerCase(), { line: i + 1, value: m[2].trim() });
  });
  return out;
}

export function lintFindings(text: string, author: LineAuthor = () => undefined): Omit<MemoryWarning, 'path'>[] {
  const out: Omit<MemoryWarning, 'path'>[] = [];
  for (const s of sections(text.split('\n'))) {
    const holds = s.fields.get('holds');
    // a heading with nothing under it yet (the template's F1) is not a finding
    if (!holds || !filled(holds.value)) continue;
    const evidence = s.fields.get('evidence');
    if (!evidence || !filled(evidence.value)) out.push({ line: evidence?.line ?? s.line, message: 'This finding has no evidence: name the number, figure or file it rests on' });
    const status = s.fields.get('status');
    const set = status && PERSON_STATUS.exec(status.value);
    if (status && set) {
      const by = author(status.line);
      if (by?.agent) {
        const who = by.client ? `an assistant (${by.client})` : 'an assistant';
        out.push({ line: status.line, message: `Status “${set[1].toLowerCase()}” was set by ${who}${by.hash ? ` in ${by.hash.slice(0, 7)}` : ''}; only a person marks a finding checked or refuted` });
      }
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isSeparator = (row: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(row);

export function lintDecisions(text: string): Omit<MemoryWarning, 'path'>[] {
  const out: Omit<MemoryWarning, 'path'>[] = [];
  const lines = text.split('\n');
  const unnamed = (v: string | undefined) => !v || !filled(v) || gitops.isAgentAuthor(v.trim());
  const NO_PERSON = 'This decision names no person: say who decided it';
  let byCol = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!/^\s*\|/.test(l)) { byCol = -1; continue; }
    if (isSeparator(l)) continue;
    const row = cells(l);
    if (byCol < 0 && i + 1 < lines.length && isSeparator(lines[i + 1])) { byCol = row.findIndex((c) => /^by$/i.test(c)); continue; }
    if (byCol < 0 || row.every((c) => !c)) continue;
    if (unnamed(row[byCol])) out.push({ line: i + 1, message: NO_PERSON });
  }
  // decisions kept as sections (## …, - **By:** …) instead of table rows
  for (const s of sections(lines)) {
    if (!s.fields.has('decision') && !s.fields.has('by')) continue;
    const by = s.fields.get('by');
    if (unnamed(by?.value)) out.push({ line: by?.line ?? s.line, message: NO_PERSON });
  }
  return out.sort((a, b) => a.line - b.line);
}

const utf8 = new TextDecoder();

/** The warnings for the memory files at the branch root, in file order. */
export async function memoryWarnings(projectId: string, branch: string): Promise<MemoryWarning[]> {
  flushBranchDocs(projectId, branch);
  const out: MemoryWarning[] = [];
  for (const file of LINTED_MEMORY_FILES) {
    if (!store.fileExists(projectId, branch, file)) continue;
    let text: string;
    try { text = docView(utf8.decode(store.readFile(projectId, branch, file))).text; } catch { continue; }
    if (file === 'DECISIONS.md') { out.push(...lintDecisions(text).map((w) => ({ path: file, ...w }))); continue; }
    const blame = await gitops.blameFile(projectId, branch, file, text.split('\n').length);
    out.push(...lintFindings(text, (n) => {
      const b = blame[n - 1];
      return b && b.committed ? { agent: gitops.isAgentAuthor(b.author), hash: b.hash, ...(b.client ? { client: b.client } : {}) } : undefined;
    }).map((w) => ({ path: file, ...w })));
  }
  return out;
}
