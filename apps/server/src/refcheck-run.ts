import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import * as store from './store.js';
import * as gitops from './gitops.js';
import { betweenRewrites, readSettled } from './rewriting.js';
import * as comments from './comments.js';
import { texSources, loadedBibFiles, bibFormatOf } from './bibload.js';
import { anchorFrom } from './commentPlaces.js';
import { flushBranchDocs, refreshBranchDocsFromDisk, signalCommitted, bumpCommentsSignal, docView } from './collab.js';
import { isHiddenPath } from './util.js';
import { outsideOff } from './outside.js';
import {
  parseBibliography, inheritFields, newMacros, scanCitations, entryView, entryHash, cannotCheck, findDuplicates,
  parseVerified, withVerifiedLine, verifiedLineText, countingMarks, replacementEntry, VERIFIED_FILE,
  type RefEntry, type BibParseError, type CitationScan, type CheckClass, type TrailStep, type Service, type DuplicateGroup, type VerifiedLine, type WorkRecord,
} from './refcheck.js';
import { Lookups, checkEntry, type EntryOutcome } from './refcheck-lookup.js';
import { attestationTrailer, keyId } from './attestation.js';
import { attestedLines } from './attestation-read.js';

/** ALDINE_REFERENCE_CHECK (and ALDINE_OUTSIDE_SERVICES): lookups on (default) or off for the whole instance; the local checks run either way. */
export function lookupsEnabled(): boolean {
  return !outsideOff() && !/^(off|0|false|no)$/i.test((process.env.ALDINE_REFERENCE_CHECK ?? 'on').trim());
}

/** The services a run may ask, in the order the consent line names them. */
export const SERVICES: Service[] = ['Crossref', 'OpenAlex', 'DBLP', 'doi.org', 'arXiv'];

const MAX_LOOKUPS = () => Math.max(1, Number(process.env.ALDINE_REFERENCE_CHECK_MAX_LOOKUPS || 2000));
/** Wall-clock limit of one run; what is left after it is "not checked". */
const MAX_MINUTES = () => Math.max(0.05, Number(process.env.ALDINE_REFERENCE_CHECK_MAX_MINUTES || 10));
/** A .bib past this is not read: listed as too large, not checked. */
const BIB_BYTES = 8 * 1024 * 1024;
/** Runs at once on this server; the indexes' etiquette is per client, and this server is one. */
const MAX_RUNS = 2;

export interface FlagView {
  key: string;
  file: string;
  line: number;
  type: string;
  cls: CheckClass;
  reasons: string[];
  /** entryHash at the time of the run. */
  hash: string;
  entry: { title: string; author: string; year: number | null; venue: string; doi: string | null; arxiv: string | null };
  match: { source: Service; title: string; authors: string; year: number | null; venue: string; url: string } | null;
  trail: TrailStep[];
  /** A person's name, "Assistant (for Ada)", '' when the commit names nobody, null when the entry is not committed yet. */
  addedBy: string | null;
  /** The entry rewritten from the matched record, for "Replace with the matched record". */
  replacement: string | null;
  /** Why no replacement is offered although a record matched. */
  replacementNote?: string;
}

export interface CheckResult {
  branch: string;
  startedAt: string;
  finishedAt: string;
  by: string;
  lookups: { state: 'done' | 'partial' | 'failed' | 'off' | 'project-off'; message?: string };
  files: { loaded: string[]; notLoaded: string[]; missing: string[] };
  parseErrors: BibParseError[];
  counts: { entries: number; checked: number; ok: number; cannotCheck: number; notChecked: number; flagged: number };
  flags: FlagView[];
  missingKeys: Array<{ key: string; file: string; line: number }>;
  duplicates: DuplicateGroup[];
  /** null with \nocite{*}: every entry is printed. */
  uncited: Array<{ key: string; file: string; line: number }> | null;
}

// ---------------------------------------------------------------------------
// Reading the project
// ---------------------------------------------------------------------------

interface Gathered {
  rootFile: string;
  loaded: string[];
  notLoaded: string[];
  missing: string[];
  texts: Map<string, string>;
  entries: RefEntry[];
  /** First definition of each key, as BibTeX resolves it. */
  byKey: Map<string, RefEntry>;
  errors: BibParseError[];
  scan: CitationScan;
  format: 'biblatex' | 'bibtex';
  /** The entries a run looks up: cited ones, or all with \nocite{*}. */
  toCheck: RefEntry[];
}

const utf8 = new TextDecoder('utf-8', { ignoreBOM: false });

/** The bibliography the paper loads on `branch`, from disk (callers flush open docs first when they need the live text). */
async function gather(projectId: string, branch: string): Promise<Gathered> {
  const meta = await store.readMeta(projectId);
  await gitops.ensureWorktree(projectId, branch);
  return betweenRewrites(projectId, () => gatherNow(projectId, branch, meta.rootFile));
}

function gatherNow(projectId: string, branch: string, rootFile: string): Gathered {
  const sources = texSources(projectId, branch);
  const listed = store.listFiles(projectId, branch).filter((f) => f.type === 'file');
  const sizes = new Map(listed.map((f) => [f.path, f.size ?? 0]));
  const files = listed.map((f) => f.path);
  const existing = new Set(files);
  const named = loadedBibFiles(sources, rootFile, existing).filter((p) => !isHiddenPath(p));
  const loaded = named.filter((p) => existing.has(p));
  const missing = named.filter((p) => !existing.has(p));
  const notLoaded = files.filter((p) => /\.bib$/i.test(p) && !loaded.includes(p) && !isHiddenPath(p));
  const macros = newMacros();
  const texts = new Map<string, string>();
  const entries: RefEntry[] = [];
  const errors: BibParseError[] = [];
  for (const file of loaded) {
    if ((sizes.get(file) ?? 0) > BIB_BYTES) {
      errors.push({ file, line: 1, message: `The file is larger than ${BIB_BYTES / 1024 / 1024} MB, so it was not read and its entries were not checked.` });
      continue;
    }
    let text: string;
    try { text = docView(utf8.decode(store.readFile(projectId, branch, file))).text; } catch { continue; }
    texts.set(file, text);
    const r = parseBibliography(text, file, macros);
    entries.push(...r.entries);
    errors.push(...r.errors);
  }
  inheritFields(entries);
  const byKey = new Map<string, RefEntry>();
  for (const e of entries) if (!byKey.has(e.key)) byKey.set(e.key, e);
  const scan = scanCitations(sources);
  const toCheck = [...byKey.values()].filter((e) => scan.nociteAll || scan.cited.has(e.key));
  return { rootFile, loaded, notLoaded, missing, texts, entries, byKey, errors, scan, format: bibFormatOf(sources), toCheck };
}

/** Entries a run would send out: the consent line's N. */
function sendable(g: Gathered): number {
  return g.toCheck.filter((e) => !cannotCheck(entryView(e))).length;
}

function localChecks(g: Gathered): Pick<CheckResult, 'missingKeys' | 'duplicates' | 'uncited'> {
  const broken = new Set(g.errors.map((e) => e.key).filter(Boolean));
  const missingKeys = [...g.scan.cited].filter(([k]) => !g.byKey.has(k) && !g.scan.bibitems.has(k) && !broken.has(k)).map(([key, at]) => ({ key, ...at }));
  const parents = new Set(g.entries.flatMap((e) => [e.own.crossref, ...(e.own.xdata ?? '').split(',')].map((k) => k?.trim()).filter(Boolean) as string[]));
  const uncited = g.scan.nociteAll ? null : [...g.byKey.values()]
    .filter((e) => !g.scan.cited.has(e.key) && !parents.has(e.key) && e.type !== 'xdata' && e.type !== 'set')
    .map((e) => ({ key: e.key, file: e.file, line: e.line }));
  return { missingKeys, duplicates: findDuplicates(g.entries), uncited };
}

// ---------------------------------------------------------------------------
// Stored result and running state
// ---------------------------------------------------------------------------

const resultDir = (projectId: string) => path.join(config.metaRoot, 'refcheck', projectId);
const resultFile = (projectId: string, branch: string) => path.join(resultDir(projectId), `${crypto.createHash('sha1').update(branch).digest('hex')}.json`);

export function readStored(projectId: string, branch: string): CheckResult | null {
  try { return JSON.parse(fs.readFileSync(resultFile(projectId, branch), 'utf8')) as CheckResult; } catch { return null; }
}

function writeStored(projectId: string, branch: string, r: CheckResult): void {
  fs.mkdirSync(resultDir(projectId), { recursive: true, mode: 0o700 });
  const file = resultFile(projectId, branch);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(r), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/** Removes a project's stored results (project purge). */
export function forgetResults(projectId: string): void {
  fs.rmSync(resultDir(projectId), { recursive: true, force: true });
}

const running = new Map<string, { done: number; total: number; startedAt: string }>();
/** One run per project and one per person at a time. */
const runningProjects = new Set<string>();
const runningPeople = new Set<string>();
const runKey = (projectId: string, branch: string) => `${projectId}::${branch}`;

/** Test hook: resolves when no run is in progress. */
export async function idle(): Promise<void> {
  while (running.size) await new Promise((r) => setTimeout(r, 20));
}

// ---------------------------------------------------------------------------
// Who added an entry
// ---------------------------------------------------------------------------

/** A blamed line's author as the results show it: the person, or "Assistant (for Ada)"; '' for a commit that names nobody, null for a line not committed yet. */
export function addedByLabel(b: gitops.BlameLine | undefined): string | null {
  if (!b || !b.committed) return null;
  if (!b.author || b.author === 'Aldine') return '';
  if (gitops.isAgentAuthor(b.author)) return b.onBehalfOf ? `Assistant (for ${b.onBehalfOf})` : 'Assistant';
  return b.author;
}

// ---------------------------------------------------------------------------
// A run
// ---------------------------------------------------------------------------

export type StartResult = { started: true } | { started: false; reason: 'running' | 'project' | 'person' | 'busy' };

/**
 * Starts a check of `branch` in the background; `lookups` false runs only
 * the local checks. Flushes open documents first, so the run reads what
 * people see.
 */
export function startCheck(projectId: string, branch: string, by: string, lookups: boolean, deps: { lookups?: Lookups; person?: string } = {}): StartResult {
  const k = runKey(projectId, branch);
  if (running.has(k)) return { started: false, reason: 'running' };
  if (runningProjects.has(projectId)) return { started: false, reason: 'project' };
  const person = deps.person ?? by;
  if (runningPeople.has(person)) return { started: false, reason: 'person' };
  if (running.size >= MAX_RUNS) return { started: false, reason: 'busy' };
  const state = { done: 0, total: 0, startedAt: new Date().toISOString() };
  running.set(k, state);
  runningProjects.add(projectId);
  runningPeople.add(person);
  const deadline = Date.now() + MAX_MINUTES() * 60_000;
  void (async () => {
    try {
      flushBranchDocs(projectId, branch);
      const result = await runCheck(projectId, branch, by, lookups, state, deps.lookups ?? new Lookups(MAX_LOOKUPS(), { deadline }), deadline);
      if (await projectStillThere(projectId)) writeStored(projectId, branch, result);
    } catch (err) {
      console.error(`[refcheck] ${projectId}: the check failed`, (err as Error)?.message || err);
    } finally {
      running.delete(k);
      runningProjects.delete(projectId);
      runningPeople.delete(person);
    }
  })();
  return { started: true };
}

/** A run that outlived its project (trashed or purged meanwhile) stores nothing. */
async function projectStillThere(projectId: string): Promise<boolean> {
  try { return !(await store.readMeta(projectId)).deletedAt && fs.existsSync(store.repoDir(projectId)); } catch { return false; }
}

async function runCheck(projectId: string, branch: string, by: string, lookups: boolean, state: { done: number; total: number; startedAt: string }, L: Lookups, deadline = Infinity): Promise<CheckResult> {
  const meta = await store.readMeta(projectId);
  const g = await gather(projectId, branch);
  state.total = g.toCheck.length;
  const projectOff = !!meta.referenceCheck?.off;
  const allowed = lookups && lookupsEnabled() && !projectOff;
  const outcomes = new Map<string, EntryOutcome>();
  let dead = false;
  let outOfTime = false;
  for (const e of g.toCheck) {
    const v = entryView(e);
    const why = cannotCheck(v);
    outOfTime ||= Date.now() >= deadline;
    if (why) outcomes.set(e.key, { cls: 'cannot be checked', reasons: [why], match: null, trail: [] });
    else if (!allowed || dead || outOfTime) outcomes.set(e.key, { cls: 'not checked', reasons: outOfTime ? ['The run reached its time limit before this entry.'] : [], match: null, trail: [] });
    else {
      outcomes.set(e.key, await checkEntry(v, L));
      // with neither general index answering, every further lookup would fail the same way
      dead = L.unavailable.has('Crossref') && L.unavailable.has('OpenAlex');
    }
    state.done++;
  }

  const counts = { entries: g.byKey.size, checked: g.toCheck.length, ok: 0, cannotCheck: 0, notChecked: 0, flagged: 0 };
  const flagged: Array<{ e: RefEntry; o: EntryOutcome }> = [];
  for (const e of g.toCheck) {
    const o = outcomes.get(e.key)!;
    if (o.cls === 'ok') counts.ok++;
    else if (o.cls === 'cannot be checked') counts.cannotCheck++;
    else if (o.cls === 'not checked') counts.notChecked++;
    else { counts.flagged++; flagged.push({ e, o }); }
  }

  const blames = new Map<string, gitops.BlameLine[]>();
  for (const file of new Set(flagged.map((f) => f.e.file))) {
    blames.set(file, await gitops.blameFile(projectId, branch, file, (g.texts.get(file) ?? '').split('\n').length));
  }
  const flags: FlagView[] = flagged.map(({ e, o }) => {
    const v = entryView(e);
    const tooLong = e.end - e.start > comments.MAX_QUOTE;
    const offerReplacement = !!o.match && o.cls !== 'retracted' && !tooLong;
    return {
      key: e.key, file: e.file, line: e.line, type: e.type, cls: o.cls as CheckClass, reasons: o.reasons, hash: entryHash(e),
      entry: { title: v.title, author: v.authorText, year: v.year, venue: v.venue, doi: v.doi, arxiv: v.arxiv },
      match: o.match ? matchView(o.match) : null,
      trail: o.trail,
      addedBy: addedByLabel(blames.get(e.file)?.[e.line - 1]),
      replacement: offerReplacement ? replacementEntry(e, o.match!, g.format, o.reasons, { doiMissing: o.doiMissing }) : null,
      ...(o.match && tooLong ? { replacementNote: `The entry is longer than ${comments.MAX_QUOTE} characters, too long for a review suggestion; edit it by hand.` } : {}),
    };
  });

  let lookupState: CheckResult['lookups'];
  const down = [...L.unavailable].map(([s, why]) => `${s} ${why === 'down' ? 'could not be reached' : 'refused further requests'}`);
  if (!lookupsEnabled()) lookupState = { state: 'off', message: 'Lookups are switched off on this server, so only the local checks ran.' };
  else if (projectOff) lookupState = { state: 'project-off', message: 'Lookups are off for this project, so only the local checks ran.' };
  else if (!lookups) lookupState = { state: 'off', message: 'Only the local checks ran.' };
  else if (outOfTime) lookupState = { state: 'partial', message: `The run reached its ${MAX_MINUTES()}-minute limit; ${counts.notChecked} ${counts.notChecked === 1 ? 'entry was' : 'entries were'} not checked.` };
  else if (dead) lookupState = { state: 'failed', message: `${down.join('; ')}. Only the local checks ran for the entries not looked up yet.` };
  else if (counts.notChecked) lookupState = { state: 'partial', message: `${counts.notChecked} ${counts.notChecked === 1 ? 'entry' : 'entries'} could not be checked${down.length ? `: ${down.join('; ')}` : ''}.` };
  else lookupState = { state: 'done' };

  return {
    branch, startedAt: state.startedAt, finishedAt: new Date().toISOString(), by,
    lookups: lookupState,
    files: { loaded: g.loaded, notLoaded: g.notLoaded, missing: g.missing },
    parseErrors: g.errors,
    counts,
    flags,
    ...localChecks(g),
  };
}

export function matchView(r: WorkRecord): NonNullable<FlagView['match']> {
  const names = r.authors.slice(0, 4).map((a) => [a.given, a.family].filter(Boolean).join(' '));
  return {
    source: r.source,
    title: r.title.replace(/<[^>]+>/g, ''),
    authors: names.join(', ') + (r.authors.length > 4 ? ', et al.' : ''),
    year: r.years[0] ?? null,
    venue: r.venues[0] ?? '',
    // only web links reach the panel: an index's record could name any scheme
    url: /^https?:\/\//i.test(r.url) ? r.url : '',
  };
}

// ---------------------------------------------------------------------------
// What a reader sees
// ---------------------------------------------------------------------------

/** The marks in references.verified that count now (refcheck.countingMarks). */
async function currentMarks(projectId: string, branch: string, g: Gathered): Promise<Map<string, VerifiedLine & { by: string }>> {
  if (!store.fileExists(projectId, branch, VERIFIED_FILE)) return new Map();
  let text: string;
  try { text = docView(utf8.decode(store.readFile(projectId, branch, VERIFIED_FILE))).text; } catch { return new Map(); }
  const lines = parseVerified(text);
  if (!lines.length) return new Map();
  return countingMarks(lines, await attestedLines(projectId, branch, VERIFIED_FILE, text, lines.map((l) => l.line)), (key) => {
    const e = g.byKey.get(key);
    return e ? entryHash(e) : undefined;
  });
}

export interface CheckView {
  /** Lookups allowed on this server (ALDINE_REFERENCE_CHECK). */
  enabled: boolean;
  project: { consented: boolean; off: boolean };
  /** Entries a run would send out now. */
  pending: number;
  services: Service[];
  running: { done: number; total: number; startedAt: string } | null;
  result: (Omit<CheckResult, 'flags'> & {
    flags: Array<FlagView & { changed: boolean }>;
    verified: Array<{ key: string; person: string; date: string }>;
  }) | null;
}

/** What a view reads, kept while the branch's files, head and root file stay the same: the panel polls it. */
const viewCache = new Map<string, { sig: string; g: Gathered; marks: Map<string, VerifiedLine & { by: string }> }>();
const VIEW_CACHE_MAX = 200;

const viewInputs = (projectId: string, branch: string, rootFile: string) => readSettled(projectId, branch, () => readInputs(projectId, branch, rootFile));

async function readInputs(projectId: string, branch: string, rootFile: string): Promise<{ g: Gathered; marks: Map<string, VerifiedLine & { by: string }> }> {
  await gitops.ensureWorktree(projectId, branch);
  const files = store.listFiles(projectId, branch).filter((f) => f.type === 'file' && /\.(tex|bib|verified)$/i.test(f.path));
  const sig = [rootFile, await gitops.branchHead(projectId, branch), ...files.map((f) => `${f.path}:${f.mtime}:${f.size}`)].join('\n');
  const k = runKey(projectId, branch);
  const hit = viewCache.get(k);
  if (hit && hit.sig === sig) return hit;
  const g = await gather(projectId, branch);
  const marks = await currentMarks(projectId, branch, g);
  if (viewCache.size >= VIEW_CACHE_MAX) viewCache.delete(viewCache.keys().next().value!);
  viewCache.set(k, { sig, g, marks });
  return { g, marks };
}

/** The last stored result with today's marks applied: a flag a counting mark covers moves to `verified`. Reads disk only; starts no lookup. */
export async function checkView(projectId: string, branch: string): Promise<CheckView> {
  const meta = await store.readMeta(projectId);
  const { g, marks } = await viewInputs(projectId, branch, meta.rootFile);
  const stored = readStored(projectId, branch);
  let result: CheckView['result'] = null;
  if (stored) {
    const verified: Array<{ key: string; person: string; date: string }> = [];
    const flags: Array<FlagView & { changed: boolean }> = [];
    for (const f of stored.flags) {
      const mark = marks.get(f.key);
      if (mark) { verified.push({ key: f.key, person: mark.by, date: mark.date }); continue; }
      const e = g.byKey.get(f.key);
      flags.push({ ...f, changed: !e || entryHash(e) !== f.hash });
    }
    result = { ...stored, flags, verified };
  }
  return {
    enabled: lookupsEnabled(),
    project: { consented: !!meta.referenceCheck?.consentedAt, off: !!meta.referenceCheck?.off },
    pending: sendable(g),
    services: SERVICES,
    running: running.get(runKey(projectId, branch)) ?? null,
    result,
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export class RefCheckError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/**
 * Writes the "verified by hand" line for `key` to references.verified and
 * commits it as `author`, nothing else in the commit, with an attestation
 * of that line by `attesterId` (attestation.ts), which is what makes it
 * count. The .bib is not touched.
 */
export async function markVerified(projectId: string, branch: string, key: string, author: gitops.CommitAuthor, attesterId: string): Promise<{ key: string; hash: string; commit: string | null }> {
  const person = gitops.authorName(author) ?? '';
  try { keyId(); } catch { throw new RefCheckError(503, 'The server cannot read its attestation key, so nothing can be marked; ask the administrator'); }
  const out = await gitops.withRepoLock(projectId, async () => {
    flushBranchDocs(projectId, branch);
    const g = await gather(projectId, branch);
    const e = g.byKey.get(key);
    if (!e) throw new RefCheckError(404, `No entry ${key} in the .bib files the paper loads`);
    const hash = entryHash(e);
    let before: Buffer | null = null;
    try { before = store.readFile(projectId, branch, VERIFIED_FILE); } catch { /* first mark */ }
    const mark = { key, hash, person, date: new Date().toISOString().slice(0, 10) };
    const after = withVerifiedLine(before ? before.toString('utf8') : null, mark);
    store.writeFile(projectId, branch, VERIFIED_FILE, after);
    refreshBranchDocsFromDisk(projectId, branch, [VERIFIED_FILE]);
    const line = verifiedLineText(mark);
    const r = await gitops.commitWriteHeld(projectId, branch, [{ path: VERIFIED_FILE, before, after }], `Mark ${key} as verified by hand`, author,
      { attest: (tree, parent) => attestationTrailer(attesterId, { projectId, file: VERIFIED_FILE, line, tree, parent }) });
    return { key, hash, commit: r.hash ?? null };
  });
  signalCommitted(projectId, branch);
  return out;
}

/**
 * A review suggestion on the flagged entry that replaces it with the
 * matched record; the .bib changes only when someone accepts it.
 */
export async function suggestReplacement(projectId: string, branch: string, key: string, by: { name: string; id?: string }): Promise<comments.Comment> {
  const stored = readStored(projectId, branch);
  const flag = stored?.flags.find((f) => f.key === key);
  if (!flag?.replacement || !flag.match) throw new RefCheckError(404, `The last check has no matched record for ${key}`);
  flushBranchDocs(projectId, branch);
  const g = await gather(projectId, branch);
  const e = g.entries.find((x) => x.key === key && x.file === flag.file);
  if (!e || entryHash(e) !== flag.hash) throw new RefCheckError(409, `${key} changed since the check; run the check again`);
  const text = g.texts.get(e.file)!;
  const quote = text.slice(e.start, e.end);
  let anchor;
  try { anchor = anchorFrom(projectId, branch, e.file, { from: e.start, to: e.end, quote }); } catch { throw new RefCheckError(409, `${key} changed since the check; run the check again`); }
  const added = await comments.addComment(projectId, {
    branch,
    file: e.file,
    anchor,
    author: by.name,
    ...(by.id ? { authorId: by.id } : {}),
    body: `Reference check: ${flag.cls}. ${flag.reasons.join(' ')} Suggested from ${flag.match.source}: ${flag.match.url}`.trim(),
    suggestion: flag.replacement,
  });
  bumpCommentsSignal(projectId, branch);
  return added;
}
