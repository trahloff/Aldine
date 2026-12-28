import { authorEmail, commitSafeName } from '../gitops.js';
import { cleanTag, normalizeTags, TAG_MAX_LENGTH, TAGS_MAX_PER_PROJECT } from '../projecttags.js';
import { isEmailAddress } from '../invites.js';
import { cleanCommitMessage, firstOf, invalidRootFile } from '../util.js';
import { MAX_LINK_MEMBERS } from '../sharelinks.js';
import type { ProjectMeta, ShareRole } from '../db/types.js';
import type { BsonDoc } from './bson.js';
import { tagName, type HistoryWriter, type Ident } from './gitwrite.js';
import { replay, type Contents, type ReplayResult, type Step } from './history.js';
import { Paths } from './names.js';
import type { People } from './people.js';
import { lines, review, type Kept, type Review } from './review.js';
import { blobHash, ids, iso, str, time, type Label, type OverleafSource } from './source.js';

/** One project of Overleaf in Aldine's terms. Reads only. */

/** What the report says about a project. `missing`: something did not come over that Overleaf had. */
export interface Note { kind: 'missing' | 'changed' | 'info'; text: string }

export interface Link { role: ShareRole; /** Overleaf ids */ members: string[]; /** The path of the old link. */ old: string }

export interface Project {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string | null;
  updatedBy: string | null;
  owner: string;
  rootFile: string;
  engine: ProjectMeta['engine'];
  /** Overleaf id to role. */
  members: Map<string, ShareRole>;
  links: Link[];
  invites: Array<{ email: string; role: ShareRole; from: string; createdAt: string; expiresAt: string }>;
  archivedBy: string[];
  trashedBy: string[];
  tags: Map<string, string[]>;
  files: Map<string, Contents>;
  folders: string[];
  paths: Paths;
  labels: Label[];
  historyId: string | null;
  /** Without `places`, for counting: the anchors hold no text. */
  review(branch: string, places?: boolean): Promise<Review>;
  /** A document's text as the editor holds it. */
  text(file: string): string | undefined;
  notes: Note[];
  kept: Kept[];
  /** What could not be read, by hash or part of the history: another run may find it. */
  unread: string[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cleanName = (s: string) => firstOf(s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim(), 200);
const ROLE: Record<string, ShareRole> = { readAndWrite: 'edit', readOnly: 'view', review: 'review' };
/** A Mongo id begins with the second it was made in. */
export const objectIdTime = (id: string) => new Date(parseInt(id.slice(0, 8), 16) * 1000).toISOString();
const textContents = (text: string): Contents => {
  const data = Buffer.from(text, 'utf8');
  return { hash: blobHash(data), bytes: () => data };
};

export function readProject(source: OverleafSource, id: string, people: People): Project {
  const p: BsonDoc = source.project(id);
  const notes: Note[] = [];
  const kept: Kept[] = [];
  const note = (kind: Note['kind'], text: string) => { notes.push({ kind, text }); };

  // ---- files ----
  const tree = source.tree(p);
  const all = [...tree.files, ...tree.refused];
  const paths = new Paths();
  const to = paths.current(all.map((f) => f.path));
  const docs = source.docs(id);
  const historyId = source.historyId(p);
  const files = new Map<string, Contents>();
  const placed: Array<{ doc: NonNullable<ReturnType<typeof docs.get>>; path: string | null }> = [];
  all.forEach((f, k) => {
    if (f.kind === 'doc') {
      const doc = docs.get(f.id);
      if (!doc?.lines) { files.set(to[k], { hash: `lost text ${f.id}`, bytes: () => { throw new Error('its text is not in the database dump'); } }); return; }
      files.set(to[k], textContents(doc.lines.join('\n')));
      placed.push({ doc, path: to[k] });
    } else {
      files.set(to[k], f.hash && historyId ? { hash: f.hash, bytes: () => source.upload(id, historyId, f) } : lazily(() => source.upload(id, historyId, f), f.id));
      if (f.linked) kept.push({ what: 'Where a file was linked from', why: 'The file came over as it is; Aldine does not refresh it from there.', file: to[k], text: f.linked });
    }
  });
  for (const c of paths.changed) note('changed', `“${c.from}” is called “${c.to}” here: ${c.twin ? 'another file or folder in the same place has that name.' : 'Aldine does not accept the name it has in Overleaf.'}`);
  if (tree.empty) note('info', `${plural(tree.empty, 'empty entry', 'empty entries')} in Overleaf's list of files ${tree.empty === 1 ? 'was' : 'were'} left out. There is no file behind ${tree.empty === 1 ? 'it' : 'them'}.`);
  const inUse = new Set<string>();
  for (const f of files.keys()) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) inUse.add(f.slice(0, i));
  const folders = tree.folders.map((f) => Paths.plain(f)).filter((f) => !inUse.has(f));

  // ---- typesetting ----
  const root = all.findIndex((f) => f.kind === 'doc' && f.id === String(p.rootDoc_id ?? ''));
  let rootFile = root >= 0 ? to[root] : '';
  if (rootFile && invalidRootFile(rootFile)) { note('missing', `“${rootFile}” cannot be the main document here: ${invalidRootFile(rootFile)}. Rename it, then choose it as the main document.`); rootFile = ''; }
  if (!rootFile) {
    const tex = [...files.keys()].filter((f) => f.endsWith('.tex') && !invalidRootFile(f));
    rootFile = tex.includes('main.tex') ? 'main.tex' : tex[0] ?? '';
    if (rootFile && root < 0) note('info', `Overleaf had no main document set; it is “${rootFile}” here.`);
  }
  const compiler = str(p.compiler) || 'pdflatex';
  const engine = compiler === 'xelatex' ? 'xelatex' : compiler === 'lualatex' ? 'lualatex' : 'pdf';
  if (compiler === 'latex') note('changed', 'Overleaf typeset this project with LaTeX (DVI and PostScript). Aldine uses pdfLaTeX; pictures in EPS are converted, and PSTricks may need XeLaTeX.');
  const rc = all.findIndex((f) => /(^|\/)\.?latexmkrc$/i.test(f.path));
  if (rc >= 0) note('changed', `“${to[rc]}” came over and has no effect here: it is a program, and Aldine runs none that a project brings. A glossary may be missing in the PDF: docs/OVERLEAF_MOVE.md says what to write instead.`);
  if (p.imageName) kept.push({ what: 'TeX Live version', why: 'Every project here uses the TeX Live of the compiler image.', text: str(p.imageName) });

  // ---- people ----
  const owner = String(p.owner_ref ?? '');
  const members = new Map<string, ShareRole>();
  const rank = { view: 0, review: 1, edit: 2 };
  const give = (list: unknown, role: ShareRole) => {
    for (const u of ids(list)) {
      if (u === owner) continue;
      if (!people.usable(u)) {
        const why = people.accounts.get(u)?.note;
        note('missing', `${people.person(u).name} could ${role} the project and has no account that can be used here${why ? `: ${why}` : '.'}`);
        continue;
      }
      const had = members.get(u);
      if (!had || rank[role] > rank[had]) members.set(u, role);
    }
  };
  give(p.collaberator_refs, 'edit');
  give(p.manager_refs, 'edit');
  give(p.reviewer_refs, 'review');
  give(p.readOnly_refs, 'view');
  if (people.usable(owner)?.disabled) note('changed', `The account of the owner, ${people.person(owner).name}, is disabled here. ${members.size ? 'The people the project is shared with can open it.' : 'Nobody can open the project until an administrator enables the account.'}`);
  const links: Link[] = [];
  const access = str(p.publicAccesLevel);
  const joined = (list: unknown) => ids(list).filter((u) => u !== owner && !members.has(u) && people.usable(u));
  if (access === 'tokenBased') {
    if (str(p.tokens?.readAndWrite)) links.push({ role: 'edit', members: joined(p.tokenAccessReadAndWrite_refs), old: `/${p.tokens.readAndWrite}` });
    const editors = new Set(links[0]?.members);
    if (str(p.tokens?.readOnly)) links.push({ role: 'view', members: joined(p.tokenAccessReadOnly_refs).filter((u) => !editors.has(u)), old: `/read/${p.tokens.readOnly}` });
  } else if (access === 'readOnly' || access === 'readAndWrite') {
    note('missing', `Anybody who knew the project's address could ${access === 'readOnly' ? 'read' : 'edit'} it. Here only the people it is shared with can; make a share link if it should stay open.`);
  }
  const sharing = p.sharingLink?.privileges ?? source.oldSharingLink(id);
  if (sharing) {
    const role = ROLE[String(sharing)] ?? 'view';
    const low = new Set(ids(p.linkSharingMemberDowngraded_refs));
    const all = joined(p.linkSharingMember_refs);
    links.push({ role, members: all.filter((u) => !low.has(u) || role === 'view'), old: '' });
    if (role !== 'view') give(all.filter((u) => low.has(u)), 'view');
  }
  for (const l of links) for (const u of l.members.splice(MAX_LINK_MEMBERS)) members.set(u, l.role); // a link here lists no more
  if (p.workspace_ref) note('missing', 'The project belongs to a workspace. Aldine has none: share it with the people of the workspace by name.');
  const pending = [...ids(p.pendingEditor_refs), ...ids(p.pendingReviewer_refs)];
  if (pending.length) note('info', `${pending.map((u) => people.person(u).name).join(', ')} could only view in Overleaf because of its limit on collaborators, and can only view here. The owner can change that.`);
  const invites: Project['invites'] = [];
  for (const i of source.invites(id)) {
    const role = ROLE[i.role] ?? 'view';
    if (!isEmailAddress(i.email)) { note('missing', 'An open invitation has no complete email address.'); continue; }
    if (i.expires && Date.parse(i.expires) <= Date.now()) { note('info', `The invitation to ${i.email} had run out.`); continue; }
    invites.push({ email: i.email, role, from: i.from, createdAt: i.createdAt ?? new Date().toISOString(), expiresAt: i.expires ?? new Date(Date.now() + 14 * 864e5).toISOString() });
  }
  const archivedBy = p.archived === true ? [owner, ...members.keys()] : ids(p.archived);
  const trashedBy = ids(p.trashed);
  const tags = new Map<string, string[]>();
  for (const t of source.tags(id)) {
    if (!people.usable(t.userId)) continue;
    const list = tags.get(t.userId) ?? [];
    const tag = [...cleanTag(t.name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' '))].slice(0, TAG_MAX_LENGTH).join('').trim();
    if (tag !== cleanTag(t.name)) kept.push({ what: 'A tag\'s full name', why: `A tag here has at most ${TAG_MAX_LENGTH} characters.`, by: people.person(t.userId).name, text: t.name });
    list.push(tag);
    tags.set(t.userId, list);
  }
  for (const u of trashedBy) if (people.usable(u)) tags.set(u, ['Overleaf trash', ...(tags.get(u) ?? [])]);
  for (const [u, list] of tags) {
    const unique = [...new Map(list.filter(Boolean).map((t) => [t.toLocaleLowerCase('en'), t])).values()];
    for (const t of unique.slice(TAGS_MAX_PER_PROJECT)) kept.push({ what: 'A tag', why: `A project here has at most ${TAGS_MAX_PER_PROJECT} tags for each person.`, by: people.person(u).name, text: t });
    const ok = normalizeTags(unique.slice(0, TAGS_MAX_PER_PROJECT));
    tags.set(u, 'tags' in ok ? ok.tags : []);
  }
  if (str(p.description).trim()) kept.push({ what: 'Description', why: 'A project here has a name and no description.', text: str(p.description) });
  if (p.overleaf?.history?.otMigrationStage > 0) note('missing', 'This project uses Overleaf\'s new way of storing review marks. Its comments and tracked changes may be incomplete here: compare them by hand.');

  if (source.historyFailed(id)) note('missing', 'Overleaf had trouble storing this project\'s history, and its last versions may be missing. The files are complete. Overleaf\'s own scripts can mend it before the move.');

  const deleted = [...docs.values()].filter((d) => d.deleted && ((d.ranges.comments?.length ?? 0) || (d.ranges.changes?.length ?? 0)));
  for (const d of deleted) if (d.ranges.changes?.length) kept.push({ what: `${plural(d.ranges.changes.length, 'tracked change')} in a deleted file`, why: 'The file was deleted in Overleaf.', file: d.name, data: d.ranges.changes });

  const name = cleanName(str(p.name));
  if (!name) note('changed', 'The project had no name in Overleaf. It is called “Untitled project” here.');

  return {
    id, name: name || 'Untitled project', createdAt: objectIdTime(id), updatedAt: iso(p.lastUpdated), updatedBy: p.lastUpdatedBy ? String(p.lastUpdatedBy) : null,
    owner, rootFile, engine, members, links, invites, archivedBy, trashedBy, tags, files, folders, paths,
    labels: source.labels(id), historyId, notes, kept, unread: [],
    review: (branch, places) => review(source.id, id, branch, placed, source.rooms(id), (u) => people.person(u), places),
    text: (file) => { const at = placed.find((x) => x.path === file); return at && lines((at.doc.lines ?? []).join('\n')).text; },
  };
}

function lazily(read: () => Buffer, id: string): Contents {
  let data: Buffer | null = null;
  // An upload without a hash in the database: read once to learn it.
  try { data = read(); } catch (err) { return { hash: `lost ${id}`, bytes: () => { throw err; } }; }
  const hash = blobHash(data);
  data = null;
  return { hash, bytes: read };
}

// ---- history ----

const RESTORED: Record<string, string> = { 'file-restore': 'Restore: ', 'project-restore': 'Restore the project: ', 'history-resync': 'Overleaf repaired its history: ', 'history-migration': 'Overleaf moved its history: ' };

function subject(s: Step, path: (p: string) => string): string {
  const parts: string[] = [];
  const list = (verb: string, names: Iterable<string>) => {
    const n = [...names];
    if (n.length) parts.push(`${verb} ${n.slice(0, 3).join(', ')}${n.length > 3 ? ` and ${n.length - 3} more` : ''}`);
  };
  list('add', [...s.added].map(path));
  list('edit', [...s.edited].filter((p) => !s.added.has(p)).map(path));
  list('rename', s.renamed.map(([a, b]) => `${path(a)} to ${path(b)}`));
  list('delete', [...s.removed].map(path));
  const text = `${RESTORED[s.origin ?? ''] ?? ''}${parts.join(', ') || 'change nothing in the files'}`;
  return cleanCommitMessage(text[0].toUpperCase() + text.slice(1), 'Edit in Overleaf').replace(/\n/g, ' ');
}

export function ident(people: People, id: string | null): Ident {
  const name = commitSafeName(people.person(id).name) || 'Overleaf user';
  return { name, email: (id && people.accounts.get(id)?.commitEmail) || authorEmail(name) };
}

const AUTHORLESS: Ident = { name: 'Overleaf', email: 'overleaf@aldine.local' };
export const FINAL_SUBJECT = 'State of the project when it was moved from Overleaf';

/** `unread`: versions of Overleaf's that could not be read. `extra`: 1 when the history did not end in the current files. `older`: it is there in the form of before version 3.5 only. */
export interface HistoryCounts { version: number; unread: number; changes: number; commits: number; labels: number; extra: number; older?: true }

/** A pause between two edits that ends a commit; Overleaf's own history list uses the same. */
const GAP_MS = 5 * 60_000;
const SPAN_MS = 60 * 60_000;

/** Writes the versions after `after` (all of them for -1) and then the files as they are now. */
export async function writeHistory(source: OverleafSource, p: Project, people: People, sink: HistoryWriter, opts: { after: number; labels: Label[]; takenTags: Set<string>; continues: boolean }): Promise<HistoryCounts> {
  const counts: HistoryCounts = { version: Math.max(0, opts.after), unread: 0, changes: 0, commits: 0, labels: 0, extra: 0 };
  const label = async (l: Label, exact = true) => {
    const name = tagName(l.text, opts.takenTags);
    await sink.tag(name, ident(people, l.userId || null), time(l.at) ?? 0, `${l.text}\n\nOverleaf-version: ${l.version}\n`);
    counts.labels++;
    if (name !== l.text) {
      const why = `It is called “${name}” here: git allows no spaces and some signs in such a name, and some names are taken. The full text is stored with it.`;
      p.kept.push({ what: 'A version label\'s full text', why, by: people.person(l.userId).name, at: l.at, text: l.text });
    }
    if (!exact) p.notes.push({ kind: 'changed', text: `The version label “${l.text}” stands on the newest version: Overleaf's history does not reach the version it was put on.` });
  };
  let result: ReplayResult | null = null;
  // Versions that left every file as it was, or were undone at once, go into the next commit.
  let first = 0;
  let waiting: Array<string | null> = [];
  let undone: { author: Ident; at: number; message: string; tree: Map<string, Contents> } | null = null;
  const mapped = (files: Map<string, Contents>) => new Map([...files].map(([f, c]): [string, Contents] => [p.paths.past(f), c]));
  if (p.historyId) {
    result = await replay(source, p.historyId, { after: opts.after, gapMs: GAP_MS, spanMs: SPAN_MS, labels: opts.labels }, async (s, tree) => {
      first ||= s.first;
      const all = [...new Set([...s.authors, ...waiting])];
      const named = all.some((a) => a !== null) ? all.filter((a) => a !== null) : all;
      const who = named.map((a) => ident(people, a));
      const author = who[0] ?? AUTHORLESS;
      const others = [...new Set(who.slice(1).map((w) => `${w.name} <${w.email}>`))].filter((w) => w !== `${author.name} <${author.email}>`);
      const touched = s.added.size + s.edited.size + s.removed.size + s.renamed.length > 0;
      const always = s.labels.length > 0 && (touched || !!undone || (!sink.commits && !opts.continues));
      const message = `${subject(s, (f) => p.paths.past(f))}\n\nOverleaf-versions: ${first}-${s.last}\n${others.map((o) => `Co-authored-by: ${o}\n`).join('')}`;
      const next = { author, at: s.at, message, tree: mapped(tree()) };
      if (await sink.commit(next, always)) { counts.commits++; first = 0; waiting = []; undone = null; } else { waiting = all; if (touched || undone) undone = next; }
      for (const l of s.labels) await label(l);
    });
    if (undone && await sink.commit(undone, true)) counts.commits++;
    counts.version = result.version;
    counts.unread = result.unread;
    counts.changes = result.changes;
    p.unread.push(...result.broken);
    for (const d of result.damage) p.notes.push({ kind: 'missing', text: d });
  }
  // A text the dump lacks may still be in the history.
  const past = result ? mapped(result.tree()) : new Map<string, Contents>();
  for (const [f, c] of p.files) {
    if (!c.hash.startsWith('lost ')) continue;
    const other = past.get(f);
    if (other) { p.files.set(f, other); p.notes.push({ kind: 'info', text: `“${f}” comes from Overleaf's history: the database dump does not hold it.` }); }
  }
  const last = { author: AUTHORLESS, at: time(p.updatedAt) ?? time(p.createdAt) ?? 0, message: `${FINAL_SUBJECT}\n`, tree: p.files };
  const older = source.olderHistory(source.project(p.id));
  if (older) {
    counts.older = true;
    p.notes.push({ kind: 'missing', text: 'Overleaf has this project\'s older versions in the form of before version 3.5, which is not read. They are not here. docs/OVERLEAF_MOVE.md says how to bring them.' });
  }
  if (await sink.commit(last, !sink.commits && !opts.continues)) {
    counts.extra = 1;
    if (counts.commits) p.notes.push({ kind: 'info', text: 'Overleaf\'s history does not end in the current files. One more version, by “Overleaf”, holds them.' });
    else if (!opts.continues && p.files.size && !counts.unread && !older) p.notes.push({ kind: 'missing', text: 'Overleaf\'s history of this project is empty. It begins here with its current files.' });
  }
  for (const l of result ? result.labels : opts.labels) await label(l, false);
  return counts;
}
