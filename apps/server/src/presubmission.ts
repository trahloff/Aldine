import crypto from 'node:crypto';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { flushBranchDocs, refreshBranchDocsFromDisk, signalCommitted, docView } from './collab.js';
import { isHiddenPath } from './util.js';
import { lintWarnings } from './results-lint.js';
import { checkView } from './refcheck-run.js';
import { FENCE, closesFence, cells, isSeparator } from './memory-lint.js';
import { MARKS_FILE, parseMarks, withMarkLine, countingItemMarks, type Mark, type MarkAction, type MarkLine, type LineAuthor } from './presubmission-marks.js';
import { scanHiddenText, SCANNED_FILE, MAX_FILE_BYTES, MAX_FILES, type HiddenKind } from './hidden-text.js';

/**
 * "Check before submission" (docs/PRESUBMISSION.md): the reference check's
 * last result, the memory and results warnings and the hidden-text scan in
 * one list, with what a person marked checked by hand or dismissed
 * (submission.checked, committed) and the latest sign-off in DECISIONS.md.
 * Reading starts no lookup and changes nothing; nothing here blocks.
 */

export { MARKS_FILE, isMarksPath, type Mark, type MarkAction } from './presubmission-marks.js';
export const DECISIONS_FILE = 'DECISIONS.md';
const safe = (x: string) => x.replace(/[\t\r\n]+/g, ' ').trim();
/** Read across all scanned files; past it the rest are listed as not scanned. */
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_REASON = 300;
const MAX_VENUE = 120;
const MAX_LINE = 500;

/** What the panel says it does not check (R17.4). */
export const NOT_CHECKED = [
  'Whether each claim is supported by the sources it cites.',
  'The quality of the science: design, analysis, and whether the conclusions follow.',
];

export type Section = 'references' | 'memory' | 'hidden';

export interface CheckItem {
  id: string;
  section: Section;
  kind: string;
  file: string;
  line: number;
  message: string;
  snippet?: string;
  /** The bibliography key, for a reference flag ("Checked by hand" there is the reference check's own mark). */
  refKey?: string;
  /** A counting mark: the item is done. */
  mark?: Mark;
  /** A line in submission.checked for this item that does not count, and why. */
  markIgnored?: string;
}

export interface SignOff { venue: string; line: number; text: string; by: string; hash: string }

export interface PresubmissionView {
  branch: string;
  items: CheckItem[];
  references: {
    /** Lookups allowed on this server, and this project's consent and off switch. */
    enabled: boolean; consented: boolean; off: boolean;
    /** Entries a run would send out now. */
    pending: number;
    running: boolean;
    ran: { at: string; by: string; message?: string; checked: number; ok: number; cannotCheck: number; notChecked: number; verified: number; changedSince: boolean } | null;
  };
  hidden: { scanned: number; skipped: Array<{ file: string; reason: string }>; truncated: boolean };
  signOff: { latest: SignOff | null; ignored: Array<{ venue: string; line: number; reason: string }> };
  notChecked: string[];
}

const utf8 = new TextDecoder();
const readText = (projectId: string, branch: string, rel: string): string | null => {
  try { return docView(utf8.decode(store.readFile(projectId, branch, rel))).text; } catch { return null; }
};

/** An item's id: from what it flags, never its line number, so it survives lines added above it. */
export const itemId = (...parts: string[]) => crypto.createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 16);

// ---------------------------------------------------------------------------
// submission.checked
// ---------------------------------------------------------------------------

async function readMarks(projectId: string, branch: string) {
  const text = store.fileExists(projectId, branch, MARKS_FILE) ? readText(projectId, branch, MARKS_FILE) : null;
  if (!text) return { counting: new Map<string, MarkLine>(), ignored: new Map<string, string>() };
  const lines = parseMarks(text);
  if (!lines.length) return { counting: new Map<string, MarkLine>(), ignored: new Map<string, string>() };
  const blame = await gitops.blameFile(projectId, branch, MARKS_FILE, text.split('\n').length);
  return countingItemMarks(lines, (n) => {
    const b = blame[n - 1];
    return b && { committed: b.committed, author: b.author, agent: gitops.isAgentAuthor(b.author) };
  });
}

// ---------------------------------------------------------------------------
// Sign-off in DECISIONS.md
// ---------------------------------------------------------------------------

const SIGN_OFF = /checked for submission to\s{1,5}(\S[^|\n]{0,200})/i;

/** The sign-off lines in a DECISIONS.md: "Checked for submission to <venue>", outside code blocks. */
export function signOffLines(text: string): Array<{ line: number; venue: string; text: string }> {
  const out: Array<{ line: number; venue: string; text: string }> = [];
  let fence: string | null = null;
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/\r$/, '');
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; return; }
    if (f) { fence = f[1]; return; }
    if (l.length > MAX_LINE) return;
    const m = SIGN_OFF.exec(l);
    if (!m) return;
    const venue = m[1].replace(/[*_`]+/g, '').replace(/[\s.;:,]+$/, '').trim().slice(0, MAX_VENUE);
    if (venue) out.push({ line: i + 1, venue, text: l.trim() });
  });
  return out;
}

/** The latest sign-off a person committed, newest last as the file keeps them, and the later lines that do not count. */
export function latestSignOff(lines: Array<{ line: number; venue: string; text: string }>, blame: (line: number) => (LineAuthor & { hash: string }) | undefined): PresubmissionView['signOff'] {
  const ignored: PresubmissionView['signOff']['ignored'] = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const s = lines[i];
    const who = blame(s.line);
    if (!who || !who.committed) { ignored.unshift({ venue: s.venue, line: s.line, reason: 'Not committed yet: it counts once it is committed.' }); continue; }
    if (who.agent) { ignored.unshift({ venue: s.venue, line: s.line, reason: 'Written by an assistant: a sign-off counts only from a person.' }); continue; }
    if (!who.author.trim() || who.author.trim() === 'Aldine') { ignored.unshift({ venue: s.venue, line: s.line, reason: 'Committed without a person\'s name: a sign-off counts only from a person.' }); continue; }
    return { latest: { venue: s.venue, line: s.line, text: s.text, by: who.author.trim(), hash: who.hash }, ignored };
  }
  return { latest: null, ignored };
}

async function readSignOff(projectId: string, branch: string): Promise<PresubmissionView['signOff']> {
  const text = store.fileExists(projectId, branch, DECISIONS_FILE) ? readText(projectId, branch, DECISIONS_FILE) : null;
  const lines = text ? signOffLines(text) : [];
  if (!lines.length) return { latest: null, ignored: [] };
  const blame = await gitops.blameFile(projectId, branch, DECISIONS_FILE, text!.split('\n').length, { ignoreMoves: true });
  return latestSignOff(lines, (n) => {
    const b = blame[n - 1];
    return b && { committed: b.committed, author: b.author, agent: gitops.isAgentAuthor(b.author), hash: b.hash };
  });
}

/**
 * DECISIONS.md with a sign-off added: a row in the decisions table (the
 * template's Date | Decision | Why | By, or whichever of those columns it
 * has), after its last row; without a table, a new one at the end.
 */
export function withSignOff(raw: string | null, s: { date: string; venue: string; why: string; by: string }): string {
  const cell = (x: string) => safe(x).replace(/\|/g, '/');
  const decision = `Checked for submission to ${cell(s.venue)}`;
  const value = (name: string) => {
    const n = name.toLowerCase();
    if (n === 'date') return s.date;
    if (n === 'decision') return decision;
    if (n === 'why') return cell(s.why);
    if (n === 'by') return cell(s.by);
    return '';
  };
  const text = raw ?? '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let fence: string | null = null;
  let table: { header: string[]; last: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; continue; }
    if (f) { fence = f[1]; continue; }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && isSeparator(lines[i + 1]) && cells(l).some((c) => /^decision$/i.test(c))) {
      let last = i + 1;
      while (last + 1 < lines.length && /^\s*\|/.test(lines[last + 1])) last++;
      table = { header: cells(l), last };
    }
  }
  if (table) {
    const row = `| ${table.header.map(value).join(' | ')} |`;
    lines.splice(table.last + 1, 0, row);
    return lines.join(eol);
  }
  const block = ['| Date | Decision | Why | By |', '|---|---|---|---|', `| ${['Date', 'Decision', 'Why', 'By'].map(value).join(' | ')} |`];
  if (!text.trim()) return ['# Decisions', '', ...block, ''].join('\n');
  const gap = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
  return text + gap + block.join(eol) + eol;
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/** The .tex and .bib files to scan, with what is left out and why. */
function scanFiles(projectId: string, branch: string) {
  const files: Array<{ path: string; text: string }> = [];
  const skipped: Array<{ file: string; reason: string }> = [];
  let total = 0;
  const listed = store.listFiles(projectId, branch).filter((f) => f.type === 'file' && SCANNED_FILE.test(f.path) && !isHiddenPath(f.path) && !f.binary)
    .sort((a, b) => a.path.localeCompare(b.path));
  for (const f of listed) {
    const size = f.size ?? 0;
    if (files.length >= MAX_FILES) { skipped.push({ file: f.path, reason: `more than ${MAX_FILES} files` }); continue; }
    if (size > MAX_FILE_BYTES) { skipped.push({ file: f.path, reason: `larger than ${MAX_FILE_BYTES / 1024 / 1024} MB` }); continue; }
    if (total + size > MAX_TOTAL_BYTES) { skipped.push({ file: f.path, reason: `the files before it already came to ${MAX_TOTAL_BYTES / 1024 / 1024} MB` }); continue; }
    const text = readText(projectId, branch, f.path);
    if (text === null) continue;
    total += size;
    files.push({ path: f.path, text });
  }
  return { files, skipped };
}

/** Every check's flagged items on `branch`, with the marks applied. Flushes open documents once; reads only. */
export async function presubmissionView(projectId: string, branch: string): Promise<PresubmissionView> {
  await gitops.ensureWorktree(projectId, branch);
  // lintWarnings flushes the open documents for everything read below
  const warnings = await lintWarnings(projectId, branch);
  const items: CheckItem[] = [];

  // the reference check: its last stored result, never a new run
  const rc = await checkView(projectId, branch);
  const r = rc.result;
  if (r) {
    for (const f of r.flags) {
      items.push({
        id: itemId('ref', f.key, f.hash, f.cls), section: 'references', kind: f.cls, file: f.file, line: f.line, refKey: f.key,
        message: `${f.key}: ${f.cls}. ${f.reasons.join(' ')}${f.changed ? ' The entry changed since the check.' : ''}`.trim(),
        ...(f.match ? { snippet: `Found: ${f.match.title}${f.match.authors ? ` — ${f.match.authors}` : ''}${f.match.year ? ` (${f.match.year})` : ''}, ${f.match.source}` } : {}),
      });
    }
    for (const m of r.missingKeys) items.push({ id: itemId('ref-missing', m.key), section: 'references', kind: 'missing key', file: m.file, line: m.line, message: `\\cite{${m.key}}: no entry ${m.key} in the bibliography the paper loads` });
    for (const d of r.duplicates) items.push({ id: itemId('ref-duplicate', d.reason, ...[...d.keys].sort()), section: 'references', kind: 'duplicate', file: d.files[0] ?? '', line: 1, message: `Duplicate entries (${d.reason}): ${d.keys.join(', ')}` });
    for (const e of r.parseErrors) items.push({ id: itemId('ref-parse', e.file, e.key ?? '', e.message), section: 'references', kind: 'parse error', file: e.file, line: e.line, message: e.message });
  }

  // memory and results warnings
  const texts = new Map<string, string[]>();
  const lineText = (file: string, line: number) => {
    if (!texts.has(file)) texts.set(file, (readText(projectId, branch, file) ?? '').split('\n'));
    return (texts.get(file)![line - 1] ?? '').replace(/\r$/, '').trim();
  };
  for (const w of warnings) {
    items.push({ id: itemId('memory', w.path, w.message, lineText(w.path, w.line)), section: 'memory', kind: 'warning', file: w.path, line: w.line, message: w.message });
  }

  // hidden text
  const { files, skipped } = scanFiles(projectId, branch);
  const scan = scanHiddenText(files);
  const lineOf = new Map(files.map((f) => [f.path, f.text.split('\n')]));
  for (const h of scan.findings) {
    const text = (lineOf.get(h.file)?.[h.line - 1] ?? '').replace(/\r$/, '');
    items.push({ id: itemId('hidden', h.kind, h.file, text), section: 'hidden', kind: h.kind as HiddenKind, file: h.file, line: h.line, message: h.message, snippet: h.snippet });
  }

  // one item per id: two identical flagged lines are one decision
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));

  const { counting, ignored } = await readMarks(projectId, branch);
  for (const i of unique) {
    const m = counting.get(i.id);
    if (m) i.mark = { action: m.action, person: m.person, date: m.date, reason: m.reason };
    else if (ignored.has(i.id)) i.markIgnored = ignored.get(i.id);
  }

  return {
    branch,
    items: unique,
    references: {
      enabled: rc.enabled, consented: rc.project.consented, off: rc.project.off, pending: rc.pending, running: !!rc.running,
      ran: r ? {
        at: r.finishedAt, by: r.by, ...(r.lookups.message ? { message: r.lookups.message } : {}),
        checked: r.counts.checked, ok: r.counts.ok, cannotCheck: r.counts.cannotCheck, notChecked: r.counts.notChecked, verified: r.verified.length,
        changedSince: r.flags.some((f) => f.changed),
      } : null,
    },
    hidden: { scanned: scan.scanned, skipped, truncated: scan.truncated },
    signOff: await readSignOff(projectId, branch),
    notChecked: NOT_CHECKED,
  };
}

// ---------------------------------------------------------------------------
// Actions (a person's, never a token's: the routes refuse those)
// ---------------------------------------------------------------------------

export class PresubmissionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Writes the line for item `id` to submission.checked (or removes it, for
 * `reopen`) and commits it as `author`, nothing else in the commit. The id
 * must be an item flagged now, so no line is written for text that is not.
 */
export async function markItem(projectId: string, branch: string, id: string, action: MarkAction | 'reopen', reason: string, author: gitops.CommitAuthor): Promise<{ id: string; commit: string | null }> {
  const person = gitops.authorName(author) ?? '';
  const why = safe(reason).slice(0, MAX_REASON);
  if (action === 'dismissed' && !why) throw new PresubmissionError(400, 'Say why you dismiss it');
  const view = await presubmissionView(projectId, branch);
  const item = view.items.find((i) => i.id === id);
  if (!item && action !== 'reopen') throw new PresubmissionError(404, 'This item is not flagged any more; check again');
  const out = await gitops.withRepoLock(projectId, async () => {
    flushBranchDocs(projectId, branch);
    let before: Buffer | null = null;
    try { before = store.readFile(projectId, branch, MARKS_FILE); } catch { /* first mark */ }
    const raw = before ? before.toString('utf8') : null;
    const what = item ? `${item.file}:${item.line} ${item.message}` : '';
    const after = withMarkLine(raw, id, action === 'reopen' ? null : { action, person, date: new Date().toISOString().slice(0, 10), reason: why, what });
    if (after === (raw ?? '')) return { id, commit: null };
    store.writeFile(projectId, branch, MARKS_FILE, after);
    refreshBranchDocsFromDisk(projectId, branch, [MARKS_FILE]);
    const subject = action === 'reopen' ? 'Reopen a pre-submission check item' : action === 'checked' ? 'Mark a pre-submission check item as checked by hand' : 'Dismiss a pre-submission check item';
    const r = await gitops.commitWriteHeld(projectId, branch, [{ path: MARKS_FILE, before, after }], subject, author);
    return { id, commit: r.hash ?? null };
  });
  signalCommitted(projectId, branch);
  return out;
}

/** Adds "Checked for submission to <venue>" to DECISIONS.md and commits it as `author`. */
export async function signOff(projectId: string, branch: string, venue: string, author: gitops.CommitAuthor): Promise<{ commit: string | null; line: number }> {
  const v = safe(venue).slice(0, MAX_VENUE);
  if (!v) throw new PresubmissionError(400, 'Name the venue');
  const person = gitops.authorName(author) ?? '';
  const view = await presubmissionView(projectId, branch);
  const open = view.items.filter((i) => !i.mark).length;
  const why = open ? `Pre-submission checks run; ${open} item${open === 1 ? '' : 's'} left open` : 'Pre-submission checks run; no item left open';
  const out = await gitops.withRepoLock(projectId, async () => {
    flushBranchDocs(projectId, branch);
    let before: Buffer | null = null;
    try { before = store.readFile(projectId, branch, DECISIONS_FILE); } catch { /* no decisions yet */ }
    const after = withSignOff(before ? before.toString('utf8') : null, { date: new Date().toISOString().slice(0, 10), venue: v, why, by: person });
    store.writeFile(projectId, branch, DECISIONS_FILE, after);
    refreshBranchDocsFromDisk(projectId, branch, [DECISIONS_FILE]);
    const r = await gitops.commitWriteHeld(projectId, branch, [{ path: DECISIONS_FILE, before, after }], `Checked for submission to ${v}`, author);
    const lines = signOffLines(after);
    return { commit: r.hash ?? null, line: lines[lines.length - 1]?.line ?? 0 };
  });
  signalCommitted(projectId, branch);
  return out;
}
