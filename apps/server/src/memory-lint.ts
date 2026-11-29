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

/** Lines past this are not read as fields or table rows: prose, not an entry. */
const MAX_LINE = 500;
/** `- **Name:** value` at the start of a line, also without the bullet or the
 *  bold; an indented line belongs to the field above it. */
const FIELD = /^ ?(?:[-*+] +)?(?:\*\*|__)?([A-Za-z]+(?: [A-Za-z]+){0,4})(?:\*\*|__)? *: *(?:\*\*|__)? *(.*)$/;
const HEADING = /^#{2,6}\s+\S/;
export const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** A fence closes only with its own character, at least as long, and nothing after it. */
export const closesFence = (l: string, f: RegExpExecArray | null, open: string) =>
  !!f && f[1][0] === open[0] && f[1].length >= open.length && !l.slice(f[0].length).trim();
/** A status only a person may set (R15.2), once markup around it is gone. */
const PERSON_STATUS = /^(checked|refuted)\b/i;
const bare = (v: string) => v.trim().replace(/^[`*_]+/, '').replace(/[`*_]+$/, '').trim();
const filled = (v: string) => v.trim() !== '';
export const tooLong = (l: string) => l.length > MAX_LINE;

interface Field { line: number; value: string }
interface Section { line: number; fields: Map<string, Field> }

/** Each field's value is its line's rest plus the lines below it up to the
 *  next field or heading (a value written as an indented list). */
function sections(lines: string[]): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  let field: Field | null = null;
  let fence: string | null = null;
  lines.forEach((l, i) => {
    const f = FENCE.exec(l);
    if (fence) {
      if (closesFence(l, f, fence)) fence = null;
      return;
    }
    if (f) { fence = f[1]; field = null; return; }
    if (HEADING.test(l)) { cur = { line: i + 1, fields: new Map() }; out.push(cur); field = null; return; }
    if (!cur || tooLong(l)) return;
    const m = FIELD.exec(l);
    if (m) {
      const name = m[1].toLowerCase();
      field = { line: i + 1, value: m[2].trim() };
      if (!cur.fields.has(name)) cur.fields.set(name, field);
      return;
    }
    if (field) field.value = `${field.value}\n${l.trim().replace(/^[-*+] +/, '')}`.trim();
  });
  return out;
}

/** The status lines whose author decides a warning: the only lines blame is needed for. */
export function personStatusLines(text: string): number[] {
  return sections(text.split('\n')).flatMap((s) => {
    const status = s.fields.get('status');
    return status && PERSON_STATUS.test(bare(status.value.split('\n')[0])) ? [status.line] : [];
  });
}

export function lintFindings(text: string, author: LineAuthor = () => undefined): Omit<MemoryWarning, 'path'>[] {
  const out: Omit<MemoryWarning, 'path'>[] = [];
  for (const s of sections(text.split('\n'))) {
    const holds = s.fields.get('holds');
    // a heading with nothing under Holds yet (the template's F1) claims nothing to back
    if (holds && filled(holds.value)) {
      const evidence = s.fields.get('evidence');
      if (!evidence || !filled(evidence.value)) out.push({ line: evidence?.line ?? s.line, message: 'This finding has no evidence: name the number, figure or file it rests on' });
    }
    const status = s.fields.get('status');
    const set = status && PERSON_STATUS.exec(bare(status.value.split('\n')[0]));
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

/** Table cells, split on the pipes that are not escaped (`\|` stays in a cell). */
export const cells = (row: string) => row.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim());
const SEPARATOR_CELL = /^:?-+:?$/;
export const isSeparator = (row: string) => /^\s*\|/.test(row) && cells(row).every((c) => SEPARATOR_CELL.test(c));

export function lintDecisions(text: string): Omit<MemoryWarning, 'path'>[] {
  const out: Omit<MemoryWarning, 'path'>[] = [];
  const lines = text.split('\n');
  const unnamed = (v: string | undefined) => !v || !filled(v) || gitops.isAgentAuthor(v.trim());
  const NO_PERSON = 'This decision names no person: say who decided it';
  let byCol = -1;
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; continue; }
    if (f) { fence = f[1]; byCol = -1; continue; }
    if (tooLong(l) || !/^\s*\|/.test(l)) { byCol = -1; continue; }
    if (isSeparator(l)) continue;
    const row = cells(l);
    if (byCol < 0 && i + 1 < lines.length && !tooLong(lines[i + 1]) && isSeparator(lines[i + 1])) { byCol = row.findIndex((c) => /^by$/i.test(c)); continue; }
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

/** The warnings for the memory files at the branch root, in file order. Flushes open documents unless `flush` is false. */
export async function memoryWarnings(projectId: string, branch: string, { flush = true }: { flush?: boolean } = {}): Promise<MemoryWarning[]> {
  if (flush) flushBranchDocs(projectId, branch);
  const out: MemoryWarning[] = [];
  for (const file of LINTED_MEMORY_FILES) {
    if (!store.fileExists(projectId, branch, file)) continue;
    let text: string;
    try { text = docView(utf8.decode(store.readFile(projectId, branch, file))).text; } catch { continue; }
    if (file === 'DECISIONS.md') { out.push(...lintDecisions(text).map((w) => ({ path: file, ...w }))); continue; }
    // blame only when a status needs its author; -w -M so reindenting or
    // moving an entry does not hand its lines to whoever did that
    const blame = personStatusLines(text).length
      ? await gitops.blameFile(projectId, branch, file, text.split('\n').length, { ignoreMoves: true })
      : [];
    out.push(...lintFindings(text, (n) => {
      const b = blame[n - 1];
      return b && b.committed ? { agent: gitops.isAgentAuthor(b.author), hash: b.hash, ...(b.client ? { client: b.client } : {}) } : undefined;
    }).map((w) => ({ path: file, ...w })));
  }
  return out;
}
