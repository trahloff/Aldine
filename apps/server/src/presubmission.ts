import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { flushBranchDocs, refreshBranchDocsFromDisk, signalCommitted, docView } from './collab.js';
import { isHiddenPath } from './util.js';
import { lintWarnings } from './results-lint.js';
import { checkView } from './refcheck-run.js';
import { FENCE, closesFence, cells, isSeparator } from './memory-lint.js';
import { MARKS_FILE, parseMarks, withMarkLine, markLineText, countingItemMarks, notCountedReason, type Mark, type MarkAction, type MarkLine } from './presubmission-marks.js';
import { attestationTrailer, parseTrailers, verifyTrailers, keyId } from './attestation.js';
import { attestedLines, attesterName, type LineWitness } from './attestation-read.js';
import { scanHiddenText, SCANNED_FILE, MAX_FILE_BYTES, MAX_FILES, type HiddenKind, type ScanResult } from './hidden-text.js';
import { pdfCheckView, type PdfCheckView } from './pdfcheck.js';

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

export type Section = 'references' | 'memory' | 'hidden' | 'pdf';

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
  /** A hidden-text mark that no longer counts because the project changed since it was made (for the PDF: or the PDF did). */
  projectChanged?: true;
  /** Typeset PDF: the page (1-based) and the words' box in pt from the page's top left. `file` and `line` are SyncTeX's, '' and 0 when it gives no line in the project. */
  page?: number;
  box?: [number, number, number, number];
  /** Typeset PDF: SyncTeX gave no source line in the project (an included PDF, a package, the class). */
  noSource?: true;
  /** A typeset-PDF item and a source-scan item on the same line: each names the other. */
  alsoFlagged?: string;
}

export interface SignOff {
  venue: string; line: number; text: string; by: string; hash: string;
  /** Committer time of the sign-off, ISO. */
  at: string;
  /** Commits on the branch since it, and files changed since it (the record files left out). */
  since?: { commits: number; files: number };
}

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
  /** The check of the typeset PDF (pdfcheck.ts). */
  pdf: PdfCheckView;
  signOff: {
    latest: SignOff | null;
    ignored: Array<{ venue: string; line: number; reason: string }>;
    /** Attested sign-offs newer than the latest one whose row is no longer in DECISIONS.md. */
    removed: Array<{ venue: string; by: string; at: string; hash: string }>;
  };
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
  return countingItemMarks(lines, await attestedLines(projectId, branch, MARKS_FILE, text, lines.map((l) => l.line)));
}

// ---------------------------------------------------------------------------
// Sign-off in DECISIONS.md
// ---------------------------------------------------------------------------

const SIGN_OFF_CELL = /^checked for submission to\s{1,5}(\S.{0,200})$/i;
const SIGN_OFF_PROSE = /checked for submission to\s{1,5}(\S[^|\n]{0,200})/i;
const venueOf = (raw: string) => raw.replace(/[*_`]+/g, '').replace(/[\s.;:,]+$/, '').trim().slice(0, MAX_VENUE);

/** A line that reads as a sign-off; `row` when it is a row of the decisions table with the words in its Decision cell. */
export interface SignOffLine { line: number; venue: string; text: string; row: boolean }

/** "Checked for submission to <venue>" in DECISIONS.md, outside code blocks: table rows, and other lines that say it. */
export function signOffLines(text: string): SignOffLine[] {
  const out: SignOffLine[] = [];
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''));
  let fence: string | null = null;
  let col = -1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; continue; }
    if (f) { fence = f[1]; col = -1; continue; }
    if (l.length > MAX_LINE) { col = -1; continue; }
    const isRow = /^\s*\|/.test(l);
    if (!isRow) col = -1;
    if (isRow && i + 1 < lines.length && isSeparator(lines[i + 1])) { col = cells(l).findIndex((c) => /^decision$/i.test(c)); i++; continue; }
    if (isRow && col >= 0) {
      const m = SIGN_OFF_CELL.exec(cells(l)[col] ?? '');
      if (m && venueOf(m[1])) { out.push({ line: i + 1, venue: venueOf(m[1]), text: l.trim(), row: true }); continue; }
    }
    const p = SIGN_OFF_PROSE.exec(l);
    if (p && venueOf(p[1])) out.push({ line: i + 1, venue: venueOf(p[1]), text: l.trim(), row: false });
  }
  return out;
}

type Witness = (line: number) => (LineWitness & { hash: string; time: number }) | undefined;

/**
 * The newest sign-off by commit time whose row "Sign off for submission"
 * wrote under a person's account (a valid attestation), and the sign-off
 * lines not older than it that do not count, with why.
 */
export function latestSignOff(lines: SignOffLine[], witness: Witness): PresubmissionView['signOff'] {
  let latest: { s: SignOffLine; w: NonNullable<ReturnType<Witness>> } | null = null;
  for (const s of lines) {
    const w = witness(s.line);
    if (!s.row || !w?.committed || !w.attester) continue;
    if (!latest || w.time >= latest.w.time) latest = { s, w };
  }
  const ignored: PresubmissionView['signOff']['ignored'] = [];
  for (const s of lines) {
    if (latest && s === latest.s) continue;
    const w = witness(s.line);
    if (s.row && w?.committed && w.attester) continue;
    if (latest && (w?.time ?? Infinity) < latest.w.time) continue;
    ignored.push({ venue: s.venue, line: s.line, reason: !s.row
      ? 'Not a row of the decisions table: a sign-off counts only as the row “Sign off for submission” writes.'
      : notCountedReason(w, 'This sign-off', '“Sign off for submission”') });
  }
  return {
    latest: latest ? { venue: latest.s.venue, line: latest.s.line, text: latest.s.text, by: latest.w.attester!.name, hash: latest.w.hash, at: new Date(latest.w.time * 1000).toISOString() } : null,
    ignored,
    removed: [],
  };
}

/** Attested sign-off commits looked at for rows removed since; older ones are not listed. */
const REMOVED_LOOKBACK = 20;

async function readSignOff(projectId: string, branch: string): Promise<PresubmissionView['signOff']> {
  const text = store.fileExists(projectId, branch, DECISIONS_FILE) ? readText(projectId, branch, DECISIONS_FILE) : null;
  const lines = text ? signOffLines(text) : [];
  const witness = lines.length ? await attestedLines(projectId, branch, DECISIONS_FILE, text!, lines.map((l) => l.line)) : () => undefined;
  const out: PresubmissionView['signOff'] = lines.length ? latestSignOff(lines, witness) : { latest: null, ignored: [], removed: [] };
  if (out.latest) {
    const since = await gitops.changesSince(projectId, branch, out.latest.hash, [DECISIONS_FILE, MARKS_FILE, 'references.verified']);
    if (since) out.latest.since = since;
  }
  // a newer attested sign-off whose row is gone: deleting it must not quietly make an older one current
  // a row is still there only as a row of the table (the parser that decides what counts) that blames to the commit that wrote it
  const textLines = (text ?? '').split('\n').map((l) => l.replace(/\r$/, ''));
  const present = new Set(lines.filter((l) => l.row).map((l) => `${textLines[l.line - 1]}\0${witness(l.line)?.hash ?? ''}`));
  const after = out.latest ? Date.parse(out.latest.at) / 1000 : 0;
  const commits = (await gitops.attestedCommits(projectId, branch, DECISIONS_FILE, REMOVED_LOOKBACK)).filter((c) => c.time >= after && c.hash !== out.latest?.hash);
  if (commits.length) {
    const details = await gitops.commitDetails(projectId, commits.map((c) => c.hash));
    for (const c of commits) {
      const d = details.get(c.hash);
      if (!d) continue;
      const trailers = parseTrailers(d.message);
      for (const row of c.added) {
        if (present.has(`${row}\0${c.hash}`) || !/\|\s*checked for submission to\s/i.test(row)) continue;
        const v = verifyTrailers(trailers, { projectId, file: DECISIONS_FILE, line: row, tree: d.tree, parent: d.parent });
        if (!v || !('userId' in v)) continue;
        const venue = venueOf(/^Checked for submission to (.+)$/.exec(c.subject)?.[1] ?? '');
        out.removed.push({ venue, by: await attesterName(v.userId), at: new Date(c.time * 1000).toISOString(), hash: c.hash });
      }
    }
  }
  return out;
}

/**
 * DECISIONS.md with a sign-off added: a row in the decisions table (the
 * template's Date | Decision | Why | By, or whichever of those columns it
 * has), after its last row; without a table, a new one at the end. `row`
 * is the line added, as its attestation covers it.
 */
export function withSignOff(raw: string | null, s: { date: string; venue: string; why: string; by: string }): { text: string; row: string } {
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
    return { text: lines.join(eol), row };
  }
  const row = `| ${['Date', 'Decision', 'Why', 'By'].map(value).join(' | ')} |`;
  const block = ['| Date | Decision | Why | By |', '|---|---|---|---|', row];
  if (!text.trim()) return { text: ['# Decisions', '', ...block, ''].join('\n'), row };
  const gap = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
  return { text: text + gap + block.join(eol) + eol, row };
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

/** The scan of a branch, kept while its head and its scanned files' sizes and times stay the same. */
const scanCache = new Map<string, { sig: string; files: Map<string, string[]>; scan: ScanResult; skipped: Array<{ file: string; reason: string }> }>();
const SCAN_CACHE_MAX = 100;
/** Scans run, not served from the cache: the tests read it. */
export const scanRuns = { n: 0 };

/** The files to scan, read and scanned, or the cached scan when nothing changed. Callers flush open documents first. */
async function scanBranch(projectId: string, branch: string) {
  const all = store.listFiles(projectId, branch).filter((f) => f.type === 'file' && !isHiddenPath(f.path));
  const listed = all.filter((f) => SCANNED_FILE.test(f.path) && !f.binary).sort((a, b) => a.path.localeCompare(b.path));
  const key = `${projectId}\0${branch}`;
  const meta = await store.readMeta(projectId);
  // every file, not only the scanned ones: a finding covers the files its text reads in
  const sig = [await gitops.branchHead(projectId, branch), meta.rootFile, ...all.map((f) => `${f.path}:${f.mtime}:${f.size}`)].join('\n');
  const hit = scanCache.get(key);
  if (hit && hit.sig === sig) return hit;
  const files: Array<{ path: string; text: string }> = [];
  const skipped: Array<{ file: string; reason: string }> = [];
  let total = 0;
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
  scanRuns.n++;
  const entry = { sig, scan: scanHiddenText(files), skipped, files: new Map(files.map((f) => [f.path, f.text.split('\n')])) };
  scanCache.delete(key);
  if (scanCache.size >= SCAN_CACHE_MAX) scanCache.delete(scanCache.keys().next().value!);
  scanCache.set(key, entry);
  return entry;
}

/** Files a hidden-text mark does not depend on: the marks files, which no token or assistant can write (DECISIONS.md is in: TeX can read it). */
const SNAPSHOT_IGNORED = new Set([MARKS_FILE, 'references.verified']);
/** Content hashes by path, kept while a file's size, mtime and inode stay the same. */
const fileHashes = new Map<string, { sig: string; hash: string }>();
const FILE_HASHES_MAX = 50_000;

/**
 * One hash over every file of the branch, of any type and size (sorted by
 * path, a content hash each), the two marks files left out. A mark on
 * hidden text counts only while this is what it was: TeX can bring text in
 * from any file in ways no scan follows, so any change reopens it.
 */
export async function projectSnapshot(projectId: string, branch: string): Promise<string> {
  const base = store.branchDir(projectId, branch);
  const parts: string[] = [];
  const files = store.listFiles(projectId, branch).filter((f) => f.type === 'file' && !isHiddenPath(f.path) && !SNAPSHOT_IGNORED.has(f.path))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const f of files) {
    const abs = path.join(base, f.path);
    let st: fs.Stats;
    try { st = fs.statSync(abs); } catch { continue; }
    const key = `${projectId}\0${branch}\0${f.path}`;
    const sig = `${st.size}:${st.mtimeMs}:${st.ino}`;
    let hit = fileHashes.get(key);
    if (!hit || hit.sig !== sig) {
      const h = crypto.createHash('sha256');
      await new Promise<void>((resolve, reject) => fs.createReadStream(abs).on('data', (c) => h.update(c)).on('end', () => resolve()).on('error', reject)).catch(() => {});
      hit = { sig, hash: h.digest('hex') };
      if (fileHashes.size >= FILE_HASHES_MAX) fileHashes.delete(fileHashes.keys().next().value!);
      fileHashes.set(key, hit);
    }
    parts.push(`${f.path}\0${hit.hash}`);
  }
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

/** Every check's flagged items on `branch` with the marks applied, and what the view adds to them. Flushes open documents once. */
async function itemsOf(projectId: string, branch: string) {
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
  const scanned = await scanBranch(projectId, branch);
  // the id covers all of what is flagged (every line of the construct and the text it hides, the
  // macros and files it reads) and which copy it is among identical ones: a changed payload or a
  // pasted copy is a new item
  const copies = new Map<string, number>();
  for (const h of scanned.scan.findings) {
    const key = `${h.kind}\0${h.file}\0${h.extent}`;
    const n = copies.get(key) ?? 0;
    copies.set(key, n + 1);
    items.push({ id: itemId('hidden', h.kind, h.file, h.extent, String(n)), section: 'hidden', kind: h.kind as HiddenKind, file: h.file, line: h.line, message: h.message, snippet: h.snippet });
  }

  // the typeset PDF: the stored check, never a new one
  let snap: Promise<string> | null = null;
  const snapshotOnce = () => (snap ??= projectSnapshot(projectId, branch));
  const pdf = await pdfCheckView(projectId, branch, snapshotOnce);
  const sourceLines = new Map<string, CheckItem[]>();
  for (const i of items) if (i.section === 'hidden') sourceLines.set(`${i.file}\0${i.line}`, [...(sourceLines.get(`${i.file}\0${i.line}`) ?? []), i]);
  for (const p of pdf.items) {
    const src = p.source ?? null;
    const item: CheckItem = {
      id: p.id, section: 'pdf', kind: p.kind, file: src?.file ?? '', line: src?.line ?? 0, message: p.message, snippet: p.snippet,
      ...(p.page ? { page: p.page } : {}), ...(p.box ? { box: p.box } : {}), ...(p.page && !src ? { noSource: true as const } : {}),
    };
    const same = src ? sourceLines.get(`${src.file}\0${src.line}`) : undefined;
    if (same) { item.alsoFlagged = same[0].id; for (const h of same) h.alsoFlagged ??= p.id; }
    items.push(item);
  }

  // one item per id
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.id) ? false : (seen.add(i.id), true)));

  const { counting, ignored } = await readMarks(projectId, branch);
  const snapshot = unique.some((i) => (i.section === 'hidden' || i.section === 'pdf') && counting.has(i.id)) ? await snapshotOnce() : '';
  const pdfNow = pdf.view.pdf?.sha256 ?? '';
  for (const i of unique) {
    const m = counting.get(i.id);
    const done = m ? `${m.action === 'dismissed' ? 'dismissed' : 'checked'} (by ${m.person} on ${m.date})` : '';
    if (m && (i.section === 'hidden' || i.section === 'pdf') && m.snapshot !== snapshot) {
      i.markIgnored = `The project changed since this was ${done}; check it again.`;
      i.projectChanged = true;
    } else if (m && i.section === 'pdf' && m.pdf !== pdfNow) {
      i.markIgnored = `A new typeset changed the PDF since this was ${done}; check it again.`;
      i.projectChanged = true;
    } else if (m) i.mark = { action: m.action, person: m.person, date: m.date, reason: m.reason };
    else if (ignored.has(i.id)) i.markIgnored = ignored.get(i.id);
  }
  return { items: unique, rc, scanned, pdf: pdf.view };
}

/** The panel's view of `branch`. Reads only; starts no lookup. */
export async function presubmissionView(projectId: string, branch: string): Promise<PresubmissionView> {
  const { items, rc, scanned, pdf } = await itemsOf(projectId, branch);
  const r = rc.result;
  return {
    branch,
    items,
    references: {
      enabled: rc.enabled, consented: rc.project.consented, off: rc.project.off, pending: rc.pending, running: !!rc.running,
      ran: r ? {
        at: r.finishedAt, by: r.by, ...(r.lookups.message ? { message: r.lookups.message } : {}),
        checked: r.counts.checked, ok: r.counts.ok, cannotCheck: r.counts.cannotCheck, notChecked: r.counts.notChecked, verified: r.verified.length,
        changedSince: r.flags.some((f) => f.changed),
      } : null,
    },
    hidden: { scanned: scanned.scan.scanned, skipped: scanned.skipped, truncated: scanned.scan.truncated },
    pdf,
    signOff: await readSignOff(projectId, branch),
    notChecked: NOT_CHECKED,
  };
}

// ---------------------------------------------------------------------------
// Actions (a person's, never a token's, a guest's or an assistant's: the routes refuse those)
// ---------------------------------------------------------------------------

export class PresubmissionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Fails before anything is written when the attestation key cannot be read. */
function keyReadable(): void {
  try { keyId(); } catch { throw new PresubmissionError(503, 'The server cannot read its attestation key, so nothing can be marked; ask the administrator'); }
}

/** Who attests: the account id for the trailer, the name and identity for the commit. */
export interface Attester { id: string; author: gitops.CommitAuthor }

/**
 * Writes the line for item `id` to submission.checked (or removes it, for
 * `reopen`) and commits it as the person with an attestation of that line,
 * nothing else in the commit. The id must be an item flagged now, so no
 * line is written for text that is not.
 */
export async function markItem(projectId: string, branch: string, id: string, action: MarkAction | 'reopen', reason: string, who: Attester): Promise<{ id: string; commit: string | null }> {
  const person = gitops.authorName(who.author) ?? '';
  const why = safe(reason).slice(0, MAX_REASON);
  if (action === 'dismissed' && !why) throw new PresubmissionError(400, 'Say why you dismiss it');
  if (action !== 'reopen') keyReadable();
  const { items, pdf } = await itemsOf(projectId, branch);
  const item = items.find((i) => i.id === id);
  if (!item && action !== 'reopen') throw new PresubmissionError(404, 'This item is not flagged any more; check again');
  // a mark on the PDF covers the PDF it was found in, which must be the one on disk
  const pdfSha = item?.section === 'pdf' ? pdf.checked?.sha256 : undefined;
  if (action !== 'reopen' && item?.section === 'pdf' && (pdf.earlierPdf || !pdfSha)) throw new PresubmissionError(409, 'This item is from the check of an earlier typeset; check the typeset PDF again first');
  // the PDF must show the sources as they are: a mark on an older typeset would count for text it never saw
  if (action !== 'reopen' && item?.section === 'pdf' && pdf.projectChanged) throw new PresubmissionError(409, 'The project changed since this typeset: typeset again, then check, before marking a PDF item');
  const out = await gitops.withRepoLock(projectId, async () => {
    flushBranchDocs(projectId, branch);
    const snapshot = action !== 'reopen' && (item?.section === 'hidden' || item?.section === 'pdf') ? await projectSnapshot(projectId, branch) : undefined;
    const where = item?.section === 'pdf' ? `PDF page ${item.page ?? '-'}` : item ? `${item.file}:${item.line}` : '';
    const mark = action === 'reopen' ? null : { action, person, date: new Date().toISOString().slice(0, 10), reason: why, what: item ? `${where} ${item.message}` : '', ...(snapshot ? { snapshot } : {}), ...(pdfSha ? { pdf: pdfSha } : {}) };
    // Nothing is awaited from here to the refresh: the file may be open.
    flushBranchDocs(projectId, branch);
    let before: Buffer | null = null;
    try { before = store.readFile(projectId, branch, MARKS_FILE); } catch { /* first mark */ }
    const raw = before ? before.toString('utf8') : null;
    const after = withMarkLine(raw, id, mark);
    if (after === (raw ?? '')) return { id, commit: null };
    store.writeFile(projectId, branch, MARKS_FILE, after);
    refreshBranchDocsFromDisk(projectId, branch, [MARKS_FILE]);
    const subject = action === 'reopen' ? 'Reopen a pre-submission check item' : action === 'checked' ? 'Mark a pre-submission check item as checked by hand' : 'Dismiss a pre-submission check item';
    const line = mark ? markLineText(id, mark) : null;
    const r = await gitops.commitWriteHeld(projectId, branch, [{ path: MARKS_FILE, before, after }], subject, who.author,
      line ? { attest: (tree, parent) => attestationTrailer(who.id, { projectId, file: MARKS_FILE, line, tree, parent }) } : {});
    return { id, commit: r.hash ?? null };
  });
  signalCommitted(projectId, branch);
  return out;
}

/** Adds "Checked for submission to <venue>" as a decisions-table row and commits it as the person with an attestation of that row. */
export async function signOff(projectId: string, branch: string, venue: string, who: Attester): Promise<{ commit: string | null }> {
  const v = safe(venue).slice(0, MAX_VENUE);
  if (!v) throw new PresubmissionError(400, 'Name the venue');
  keyReadable();
  const person = gitops.authorName(who.author) ?? '';
  const { items, pdf } = await itemsOf(projectId, branch);
  const open = items.filter((i) => !i.mark).length;
  const openPdf = items.filter((i) => !i.mark && i.section === 'pdf').length;
  const pdfState = pdf.state === 'off' ? ''
    : pdf.earlierPdf || !pdf.checked || pdf.state === 'not-checked' || pdf.state === 'failed' || pdf.state === 'running' || pdf.state === 'no-pdf' ? 'the typeset PDF was not checked'
      : pdf.state === 'partial' ? 'the typeset PDF was checked only partly' : '';
  const notes = [
    openPdf ? `${openPdf} in the typeset PDF` : '',
    pdfState,
    pdf.state !== 'off' && pdf.projectChanged ? 'the typeset PDF is older than the project' : '',
  ].filter(Boolean);
  const why = `Pre-submission checks run; ${open ? `${open} item${open === 1 ? '' : 's'} left open` : 'no item left open'}${notes.length ? ` (${notes.join('; ')})` : ''}`;
  const out = await gitops.withRepoLock(projectId, async () => {
    flushBranchDocs(projectId, branch);
    let before: Buffer | null = null;
    try { before = store.readFile(projectId, branch, DECISIONS_FILE); } catch { /* no decisions yet */ }
    const { text: after, row } = withSignOff(before ? before.toString('utf8') : null, { date: new Date().toISOString().slice(0, 10), venue: v, why, by: person });
    store.writeFile(projectId, branch, DECISIONS_FILE, after);
    refreshBranchDocsFromDisk(projectId, branch, [DECISIONS_FILE]);
    const r = await gitops.commitWriteHeld(projectId, branch, [{ path: DECISIONS_FILE, before, after }], `Checked for submission to ${v}`, who.author,
      { attest: (tree, parent) => attestationTrailer(who.id, { projectId, file: DECISIONS_FILE, line: row, tree, parent }) });
    return { commit: r.hash ?? null };
  });
  signalCommitted(projectId, branch);
  return out;
}
