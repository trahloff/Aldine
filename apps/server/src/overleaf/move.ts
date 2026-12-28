import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config, projectsDir } from '../config.js';
import { db } from '../db/index.js';
import type { Comment, Invitation, ProjectMeta, ShareLink, ShareRole, User } from '../db/types.js';
import { replaceFileDurable } from '../durable.js';
import { ADMIN_EMAILS, cleanName, disableAccount } from '../auth.js';
import { newInvitationId } from '../invites.js';
import { MAX_LINK_MEMBERS, newLinkId, newLinkToken } from '../sharelinks.js';
import { newProjectMeta } from '../store.js';
import { newId, safeJoin } from '../util.js';
import { Stop } from './errors.js';
import { blobHash } from './source.js';
import { filesAt, git, HistoryWriter, initRepo } from './gitwrite.js';
import type { Contents } from './history.js';
import type { Known, People } from './people.js';
import { objectIdTime, readProject, writeHistory, type HistoryCounts, type Link, type Note, type Project } from './project.js';
import { nameCharacters } from './characters.js';
import type { Kept, Review } from './review.js';
import type { OverleafSource } from './source.js';

/** What a finished run knows of a project, so that the next one brings only what is new. */
export interface ProjectState {
  overleafId: string;
  id: string;
  name: string;
  /** `files`: the repository is being made. `records`: it is in place, the rest is being written. `update`: a later run is at work. */
  stage: 'files' | 'records' | 'done' | 'update';
  fingerprint: string;
  /** The commit that holds Overleaf's newest version. */
  head: string;
  branch: string;
  historyId: string | null;
  version: number;
  history: HistoryCounts;
  /** What could not be read. A later run looks whether it can be now. */
  unread: string[];
  /** What Aldine was given, for telling its people's changes from Overleaf's. */
  base: { owner: string; name: string; rootFile: string; engine: ProjectMeta['engine']; members: Record<string, ShareRole>; tags: Record<string, string[]>; archivedBy: string[] };
  threads: Record<string, { messages: number; resolved: boolean }>;
  labels: string[];
  invites: Record<string, Invitation>;
  links: Array<{ old: string; id: string; link: string; role: ShareRole; members: string[] }>;
  counts: Review['counts'] & { files: number; bytes: number; people: number };
  /** Of an unfinished later run: the git tags from before it, the links it makes, and whether it makes the whole history anew. */
  under?: { tags: string[]; links: Record<string, ShareLink>; anew?: true };
  notes: Note[];
  kept: number;
  seconds: number;
  at: string;
}

export type Outcome = 'moved' | 'updated' | 'unchanged' | 'not moved';
export interface Result { overleafId: string; name: string; outcome: Outcome; state?: ProjectState; why?: string }

export interface MoveOptions {
  signIn: 'sso' | 'password';
  provider: string;
  /** Nobody has a project open: Aldine is stopped. */
  stopped: boolean;
  /** Overleaf id of who gets the projects whose owner has no account. */
  orphansTo?: string;
  /** Bytes that stay free on the disk. */
  reserve: number;
}

const invitation = (i: Project['invites'][number], s: ProjectState, people: People, otherwise: string): Invitation => ({
  id: newInvitationId(), projectId: s.id, to: i.email, invitedBy: people.usable(i.from)?.id ?? otherwise,
  createdAt: i.createdAt, expiresAt: i.expiresAt, status: 'pending', respondedAt: null, emailedAt: null,
});

/** The name of a share link that stands for one of Overleaf's. */
export const LINK_LABEL = 'From Overleaf';

/** The state holds share links and the kept things people's words. */
const PRIVATE = { mode: 0o600 };
const json = (v: unknown) => `${JSON.stringify(v, null, 1)}\n`;
const branchName = (taken: Set<string>) => {
  const base = `overleaf-${new Date().toISOString().slice(0, 10)}`;
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}-${n}`;
  return name;
};

/** The id of a tracked change's newer form, where the older one has to stay. */
export const laterId = (c: Comment) => crypto.createHash('sha256').update(`${c.id} ${c.createdAt}`).digest('base64url').slice(0, c.id.length);
const linkKey = (l: Link) => `${l.role} ${l.old}`;

export interface Built { history: HistoryCounts; head: string; files: number; bytes: number }

/** The repository of a project and its files, in the new folder `dir`. */
export async function build(source: OverleafSource, dir: string, p: Project, people: People, takenTags = new Set<string>()): Promise<Built> {
  await initRepo(dir);
  const writer = writerFor(p, dir);
  let history: HistoryCounts;
  try {
    history = await writeHistory(source, p, people, writer, { after: -1, labels: p.labels, takenTags, continues: false });
    await writer.finish();
  } catch (err) { await writer.abandon(); throw err; }
  const out: Built = { history, head: (await git(dir, ['rev-parse', 'refs/heads/main'])).trim(), files: 0, bytes: 0 };
  for (const f of writer.files.keys()) {
    const data = p.files.get(f)!.bytes();
    const abs = safeJoin(dir, f);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, data, { flag: 'wx' });
    out.files++;
    out.bytes += data.length;
  }
  for (const f of p.folders) fs.mkdirSync(safeJoin(dir, f), { recursive: true });
  await git(dir, ['reset', '--quiet', '--mixed', 'refs/heads/main']);
  return out;
}

/** The writer for a project's history. A file is left out of each version whose content of it cannot be read. */
export function writerFor(p: Project, dir: string | null, ref = 'refs/heads/main', from: string | null = null, before = new Map<string, string>()): HistoryWriter {
  const now = new Map([...p.files.values()].map((c): [string, Contents] => [c.hash, c]));
  return new HistoryWriter(dir, ref, from, before, (f, err, hash) => {
    p.notes.push({
      kind: 'missing',
      text: p.files.get(f)?.hash === hash
        ? `“${f}” could not be read: ${err.message}.${p.historyId && !hash.startsWith('lost ') ? ' It is not in the history here either.' : ''}`
        : `An older version of “${f}” could not be read: ${err.message}. The history here is without it.`,
    });
    // A text the dump lacks is not in the data folder either.
    if (!hash.startsWith('lost text ')) p.unread.push(hash);
  }, now);
}

/** Whether something that could not be read at the last run can be read now. Goes through the history once, and only for a project with such a gap. */
export async function readsMore(source: OverleafSource, s: ProjectState, people: People): Promise<boolean> {
  if (s.historyId === null && source.historyId(source.project(s.overleafId))) return true; // Overleaf has migrated it since
  if (!s.unread.length) return false;
  const p = readProject(source, s.overleafId, people);
  await writeHistory(source, p, people, writerFor(p, null), { after: -1, labels: p.labels, takenTags: new Set(), continues: false });
  return s.unread.some((x) => !p.unread.includes(x));
}

/** Where a later run got to: the commit with Overleaf's newest version, its files, and what is new in the history. */
interface Next { head: string; files: ReadonlyMap<string, string>; history: HistoryCounts }

export class Mover {
  private readonly states: string;
  private readonly work: string;
  private readonly lock: string;
  private beat: NodeJS.Timeout | null = null;

  /** `root`: META_DIR/overleaf-import/<source>, outside what the compiler can read. */
  constructor(private source: OverleafSource, readonly root: string, private opts: MoveOptions) {
    this.states = path.join(root, 'projects');
    // Beside the projects, so that a finished repository is moved in by a rename.
    this.work = path.join(config.dataDir, 'overleaf-import');
    this.lock = path.join(root, 'lock');
    fs.mkdirSync(this.states, { recursive: true, mode: 0o700 });
  }

  /** One run at a time. A run that was killed leaves its lock, which counts for a minute. */
  async begin(say: (s: string) => void): Promise<void> {
    for (let told = false; ; told = true) {
      try { fs.writeFileSync(this.lock, `${process.pid}\n`, { flag: 'wx' }); break; } catch (err: any) { if (err?.code !== 'EEXIST') throw err; }
      let age = Infinity;
      try { age = Date.now() - fs.statSync(this.lock).mtimeMs; } catch { continue; }
      if (age > 60_000) { fs.rmSync(this.lock, { force: true }); continue; }
      if (!told) say('Another run is at work, or one was cut off within the last minute. Waiting for up to a minute …');
      else if (age < 6_000) throw new Stop('Another run of the move is at work. Wait for it to end.');
      await new Promise((r) => setTimeout(r, 7_000));
    }
    this.beat = setInterval(() => { try { const t = new Date(); fs.utimesSync(this.lock, t, t); } catch { /* the next run waits less */ } }, 3_000);
    this.beat.unref();
    fs.rmSync(this.work, { recursive: true, force: true });
    fs.mkdirSync(this.work, { recursive: true });
  }

  end(): void {
    if (this.beat) clearInterval(this.beat);
    fs.rmSync(this.work, { recursive: true, force: true });
    fs.rmSync(this.lock, { force: true });
  }

  private file(id: string): string { return path.join(this.states, `${id}.json`); }
  state(id: string): ProjectState | null {
    try { return JSON.parse(fs.readFileSync(this.file(id), 'utf8')) as ProjectState; } catch (err: any) {
      if (err?.code === 'ENOENT') return null;
      throw new Stop(`${this.file(id)} cannot be read: ${err.message}. It says what was moved already; restore it from a backup before you go on.`);
    }
  }
  /** Whether an earlier run brought it, in full or in part. */
  done(id: string): boolean { return fs.existsSync(this.file(id)); }
  private save(s: ProjectState): void { replaceFileDurable(this.file(s.overleafId), json(s), PRIVATE); }

  /** The folder of the runs so far: the one that knows people or projects of this dump, whose ids no other Overleaf has. Else a new one. */
  static folder(metaRoot: string, source: OverleafSource): string {
    const base = path.join(metaRoot, 'overleaf-import');
    const names = (dir: string) => { try { return fs.readdirSync(dir); } catch (err: any) { if (err?.code === 'ENOENT') return []; throw err; } };
    const here = new Set([...source.users.keys(), ...source.projectIds()]);
    let most = 0;
    for (const name of names(base).filter((n) => /^[0-9a-f]{12}$/.test(n)).sort()) {
      const root = path.join(base, name);
      const shared = [...Object.keys(Mover.known(root)), ...names(path.join(root, 'projects')).map((f) => f.slice(0, 24))].filter((id) => here.has(id)).length;
      if (shared > most) { most = shared; source.id = name; }
    }
    return path.join(base, source.id);
  }

  // ---- accounts ----

  /** By Overleaf id, the accounts here that the runs so far found or made. */
  static known(root: string): Record<string, Known> {
    try { return JSON.parse(fs.readFileSync(path.join(root, 'people.json'), 'utf8')); } catch (err: any) {
      if (err?.code === 'ENOENT') return {};
      throw new Stop(`${path.join(root, 'people.json')} cannot be read: ${err.message}. Restore it from a backup before you go on.`);
    }
  }

  /** Makes the missing accounts. No password comes over: Overleaf's hashes are of another kind than Aldine's. */
  async accounts(people: People, only?: Set<string>): Promise<number> {
    const known = Mover.known(this.root);
    const put = () => replaceFileDurable(path.join(this.root, 'people.json'), json(known), PRIVATE);
    const others = new Map(Object.values(known).filter((k) => k.made).map((k) => [k.id, k]));
    const fresh = [...people.accounts.values()].filter((a) => a.state === 'new' && (!only || only.has(a.overleaf.id)));
    for (const a of people.accounts.values()) {
      if (a.state !== 'existing') continue;
      // Who signed up in Overleaf again has a new id there and the account the move made for the old one.
      const { planned: _p, ...was } = known[a.overleaf.id] ?? others.get(a.id!) ?? {};
      known[a.overleaf.id] = { ...was, id: a.id! };
    }
    // Written down first: after a crash an account made here is known from one a stranger opened.
    for (const a of fresh) known[a.overleaf.id] = { id: crypto.randomBytes(9).toString('base64url'), planned: true, made: true };
    put();
    for (const a of fresh) {
      const createdAt = a.overleaf.signedUp ?? objectIdTime(a.overleaf.id);
      const user: User = {
        id: known[a.overleaf.id].id, email: a.email, name: cleanName(a.name) || cleanName(a.email.split('@')[0]),
        salt: crypto.randomBytes(16).toString('hex'), hash: '', createdAt,
        // Not the time it was made: that would mean it waits for approval, which an invitation gives (auth.awaitingApproval).
        ...(a.overleaf.suspended ? { disabledAt: new Date(Math.max(Date.now(), Date.parse(createdAt) + 1)).toISOString() } : {}),
      };
      // Sign-on: the first sign-in with this address binds the account to that identity.
      if (this.opts.signIn === 'sso') user.provider = this.opts.provider;
      // Password: nobody can sign in before a reset link, sent to the address, set one.
      else user.emailPending = { hash: crypto.randomBytes(32).toString('hex'), expiresAt: new Date(0).toISOString() };
      await db().createUser(user);
      a.id = user.id;
      known[a.overleaf.id] = { id: user.id, made: true, ...(a.overleaf.suspended ? { shut: true } : {}) };
      a.name = user.name;
      a.state = 'existing';
      a.made = true;
    }
    if (fresh.length) put();
    return fresh.length;
  }

  /** Shuts the accounts the move made for people whom Overleaf has suspended or deleted since. Opens none: that is an administrator's to do. */
  async shut(): Promise<string[]> {
    const known = Mover.known(this.root);
    const out: string[] = [];
    const save = () => replaceFileDurable(path.join(this.root, 'people.json'), json(known), PRIVATE);
    const living = new Set(Object.keys(known).filter((id) => { const u = this.source.users.get(id); return u && !u.deleted; }).map((id) => known[id].id));
    for (const [id, k] of Object.entries(known)) {
      const u = this.source.users.get(id);
      const why = !u || u.deleted ? 'deleted' : u.suspended ? 'suspended' : null;
      if (!k.made || (why ? k.shut : !k.shut) || (why === 'deleted' && living.has(k.id))) continue;
      const here = await db().getUser(k.id);
      if (!here) continue;
      if (!why) {
        if (here.disabledAt) out.push(`${here.name} (${here.email}) was suspended or deleted in Overleaf and is not any more. The account here stays disabled until an administrator enables it.`);
        else { delete k.shut; save(); }
        continue;
      }
      const admin = !!here.email && ADMIN_EMAILS.has(here.email.toLowerCase());
      if (!here.disabledAt && !admin) await disableAccount(here.id, true);
      k.shut = true;
      out.push(`${here.name} (${here.email}) was ${why} in Overleaf since the last run. ${admin ? 'The account here is an administrator\'s and stays open.' : 'The account here is disabled.'}`);
      save();
    }
    return out;
  }

  /** Projects an earlier run brought that are not in Overleaf any more, and still here. */
  async gone(): Promise<ProjectState[]> {
    const there = new Set(this.source.projectIds());
    const out: ProjectState[] = [];
    for (const f of fs.readdirSync(this.states).filter((x) => /^[0-9a-f]{24}\.json$/.test(x) && !there.has(x.slice(0, 24)))) {
      const s = this.state(f.slice(0, 24))!;
      const meta = await db().readMeta(s.id);
      if (meta && !meta.deletedAt) out.push(s);
    }
    return out;
  }

  // ---- one project ----

  private room(): void {
    for (const dir of [config.dataDir, config.metaRoot]) {
      const s = fs.statfsSync(dir);
      if (s.bavail * s.bsize < this.opts.reserve) throw new Stop(`${dir} has less than ${Math.round(this.opts.reserve / 1e6)} MB left. The move stopped before the disk is full. Make room and run the same command again: it goes on where it stopped.`);
    }
  }

  async project(id: string, people: People): Promise<Result> {
    this.room();
    const raw = this.source.project(id);
    const fingerprint = this.source.fingerprint(id, raw);
    const was = this.state(id);
    const name = String(raw.name ?? '');
    if (was?.stage === 'done' || was?.stage === 'update') {
      const same = was.stage === 'done' && was.fingerprint === fingerprint;
      const anew = was.stage === 'update' ? !!was.under?.anew : await readsMore(this.source, was, people);
      if (same && !anew) return { overleafId: id, name: was.name, outcome: 'unchanged', state: was };
      const meta = await db().readMeta(was.id);
      if (!meta || meta.deletedAt) return { overleafId: id, name: was.name, outcome: 'not moved', state: was, why: `${same ? 'More of it can be read now' : 'It changed in Overleaf'}, but it was deleted in Aldine since the last run. It stays deleted.` };
      return this.update(id, was, fingerprint, people, meta, anew);
    }
    const started = Date.now();
    const p = readProject(this.source, id, people);
    const owner = people.usable(p.owner)?.id ? p.owner : this.opts.orphansTo;
    if (!owner) {
      const why = people.accounts.get(p.owner)?.note;
      return {
        overleafId: id, name, outcome: 'not moved',
        why: `Its owner, ${people.person(p.owner).name}, has no account that can be used here${why ? `: ${why}` : '.'} Name somebody with --orphans-to, or mend the account and run the move again.`,
      };
    }
    if (owner !== p.owner) p.notes.push({ kind: 'changed', text: `The project belongs to ${people.person(owner).name} here: its owner in Overleaf has no account.` });
    const s: ProjectState = was ?? {
      overleafId: id, id: newId(12), name: p.name, stage: 'files', fingerprint, head: '', branch: 'main', historyId: p.historyId, version: 0,
      history: { version: 0, unread: 0, changes: 0, commits: 0, labels: 0, extra: 0 }, unread: [],
      base: { owner, name: p.name, rootFile: p.rootFile, engine: p.engine, members: {}, tags: {}, archivedBy: [] },
      threads: {}, labels: [], invites: {}, links: [], counts: { files: 0, bytes: 0, people: 0, comments: 0, messages: 0, resolved: 0, unplaced: 0, insertions: 0, deletions: 0 },
      notes: [], kept: 0, seconds: 0, at: '',
    };
    if (!/^[a-z0-9]{12}$/.test(s.id)) s.id = crypto.randomBytes(6).toString('hex');
    s.fingerprint = fingerprint;
    this.save(s);
    if (!(await db().readMeta(s.id))) {
      // Nobody has seen the project yet, so a repository of an interrupted run is replaced.
      s.stage = 'files';
      const dir = path.join(this.work, s.id);
      const target = path.join(projectsDir, s.id);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.rmSync(target, { recursive: true, force: true });
      try {
        const b = await build(this.source, dir, p, people);
        s.history = b.history;
        s.unread = p.unread;
        s.version = b.history.version;
        s.head = b.head;
        s.counts.files = b.files;
        s.counts.bytes = b.bytes;
      } catch (err) { fs.rmSync(dir, { recursive: true, force: true }); throw err; }
      for (const i of p.invites) s.invites[i.email] = invitation(i, s, people, people.usable(owner)!.id!);
      const meta = this.meta(p, people, owner, s);
      s.notes = p.notes;
      s.stage = 'records';
      this.save(s);
      fs.renameSync(dir, target);
      await db().writeMeta(meta);
    }
    const review = await p.review('main');
    nameCharacters(s.id, 'main', review.threads, p.text, false);
    await this.records(p, people, s, review);
    for (const n of s.notes) if (!p.notes.some((x) => x.text === n.text)) p.notes.push(n);
    this.finish(s, p, review, started);
    return { overleafId: id, name: p.name, outcome: 'moved', state: s };
  }

  private meta(p: Project, people: People, owner: string, s: ProjectState): ProjectMeta {
    const meta = newProjectMeta({ id: s.id, name: p.name, rootFile: p.rootFile, engine: p.engine }, people.usable(owner)!.id!);
    meta.createdAt = p.createdAt;
    const share = meta.share!;
    const roles: Record<string, 'review' | 'view'> = {};
    const add = (email: string, role: ShareRole) => { share.collaborators.push(email); if (role !== 'edit') roles[email] = role; };
    s.base = { owner, name: p.name, rootFile: p.rootFile, engine: p.engine, members: {}, tags: {}, archivedBy: [] };
    for (const [u, role] of p.members) {
      if (u === owner) continue;
      add(people.usable(u)!.email, role);
      s.base.members[u] = role;
    }
    s.links = [];
    for (const l of p.links) {
      const inside = l.members.filter((u) => u !== owner);
      const link = this.link(l, inside, p, people);
      share.links!.push(link);
      this.linked(l, link, inside, s);
    }
    for (const i of Object.values(s.invites)) {
      const role = p.invites.find((x) => x.email === i.to)!.role;
      if (role !== 'edit' && !share.collaborators.includes(i.to)) roles[i.to] = role;
    }
    if (Object.keys(roles).length) share.roles = roles;
    s.counts.people = share.collaborators.length;
    return meta;
  }

  private link(l: Link, inside: string[], p: Project, people: People): ShareLink {
    return {
      id: newLinkId(), token: newLinkToken(), role: l.role, label: LINK_LABEL, createdAt: new Date().toISOString(),
      ...(inside.length ? { members: inside.map((u) => this.member(u, p, people)) } : {}),
    };
  }
  private linked(l: Link, link: ShareLink, inside: string[], s: ProjectState): void { s.links.push({ old: l.old, id: link.id, link: `${config.publicUrl}/p/${s.id}#link=${link.token}`, role: l.role, members: inside }); }
  private member(u: string, p: Project, people: People) { return { id: people.usable(u)!.id!, at: p.updatedAt ?? p.createdAt, name: people.usable(u)!.name }; }

  /** What is kept beside the project's metadata. Everything here can run twice. */
  private async records(p: Project, people: People, s: ProjectState, review: Review): Promise<void> {
    await db().updateComments(s.id, (list) => {
      const have = new Set(list.map((c) => c.id));
      const fresh = review.threads.filter((c) => !have.has(c.id));
      return fresh.length ? [...list, ...fresh] : null;
    });
    for (const i of Object.values(s.invites)) if (!(await db().getInvitation(i.id))) await db().setInvitation(i);
    for (const [u, tags] of p.tags) await this.tags(people.usable(u)!.id!, s, u, tags);
    await this.list(people, s);
    for (const u of new Set([...p.archivedBy, ...p.trashedBy])) await this.archive(people, s, p, u);
    if (p.updatedAt) {
      const by = p.updatedBy ? people.person(p.updatedBy) : null;
      await db().setLastEdit(s.id, { at: p.updatedAt, byId: by?.id ?? null, byName: by?.name ?? null, branch: 'main' });
    }
  }

  private async tags(userId: string, s: ProjectState, u: string, tags: string[]): Promise<void> {
    const now = (await db().getProjectOpen(userId, s.id))?.tags ?? [];
    const base = s.base.tags[u] ?? [];
    // Overleaf's tags that are new; one taken off here stays off.
    const next = [...now, ...tags.filter((t) => !now.includes(t) && !base.includes(t))].slice(0, 10);
    if (next.length !== now.length) await db().setProjectTags(userId, s.id, next);
    s.base.tags[u] = tags;
  }

  /** A project somebody came into by a link is on their list once they opened it; these had, in Overleaf. */
  private async list(people: People, s: ProjectState): Promise<void> {
    for (const u of new Set(s.links.flatMap((l) => l.members))) {
      const a = people.usable(u);
      if (a?.id && !(await db().getProjectOpen(a.id, s.id))) await db().setProjectOpen({ userId: a.id, projectId: s.id, at: null, branch: null, hidden: false });
    }
  }

  private async archive(people: People, s: ProjectState, p: Project, u: string): Promise<void> {
    const a = people.usable(u);
    if (!a || s.base.archivedBy.includes(u)) return;
    // The archive here shows owners and people shared with by name. Hidden, the project would be gone for this person.
    if (u !== s.base.owner && !s.base.members[u]) { p.notes.push({ kind: 'changed', text: `${a.name} came in by a link and had the project archived or in the trash. It is on their normal list here.` }); return; }
    const row = await db().getProjectOpen(a.id!, s.id);
    await db().setProjectOpen({ userId: a.id!, projectId: s.id, at: row?.at ?? null, branch: row?.branch ?? null, hidden: true });
    s.base.archivedBy.push(u);
  }

  private finish(s: ProjectState, p: Project, review: Review, started: number): void {
    const kept: Kept[] = [...p.kept, ...review.kept];
    s.counts = { ...s.counts, ...review.counts };
    s.threads = Object.fromEntries(review.threads.map((c) => [c.id, { messages: 1 + c.replies.length, resolved: c.resolved }]));
    s.labels = p.labels.map((l) => l.id);
    const n = review.counts.unplaced;
    s.notes = [...p.notes];
    if (n) s.notes.push({ kind: 'info', text: `${n} comment${n === 1 ? ' stands' : 's stand'} on text that was deleted in Overleaf already, and ${n === 1 ? 'is' : 'are'} listed without a place.` });
    s.kept = kept.length;
    const file = path.join(this.root, 'kept', `${s.overleafId}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    if (kept.length) replaceFileDurable(file, json({ project: p.name, overleafId: s.overleafId, aldineId: s.id, kept }), PRIVATE);
    s.seconds = (Date.now() - started) / 1000;
    s.at = new Date().toISOString();
    s.stage = 'done';
    delete s.under;
    this.save(s);
  }

  // ---- a later run ----

  /** Nobody changed the project here: main is one of `heads`, and each file is as in one of `versions`. */
  private async untouched(dir: string, heads: string[], versions: ReadonlyMap<string, string>[]): Promise<boolean> {
    if (!heads.includes((await git(dir, ['rev-parse', 'refs/heads/main'])).trim())) return false;
    const status = (await git(dir, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'])).split('\0').filter(Boolean);
    for (const f of status.map((l) => l.slice(3))) {
      let hash: string | undefined;
      try { hash = blobHash(fs.readFileSync(safeJoin(dir, f))); } catch (err: any) { if (err?.code !== 'ENOENT') return false; }
      if (!versions.some((v) => v.get(f) === hash)) return false;
    }
    return true;
  }

  /** Overleaf's versions since the last run, on top of the commit that held the newest one then. */
  private async newer(dir: string, s: ProjectState, p: Project, people: People, takenTags: Set<string>, old: Map<string, string>): Promise<Next> {
    const temp = 'refs/overleaf-import/next';
    const writer = writerFor(p, dir, temp, s.head, old);
    let history: HistoryCounts;
    try {
      const fresh = p.labels.filter((l) => !s.labels.includes(l.id));
      const late = fresh.filter((l) => l.version <= s.version);
      if (late.length) p.notes.push({ kind: 'missing', text: `${late.map((l) => `“${l.text}”`).join(', ')}: put on an older version in Overleaf after the first run. The label is not in Aldine; add it there by hand.` });
      // Versions at the end of the last run that changed no file are in no commit yet; the next one names them. Where some were unread, the count goes on from the last one.
      const named = s.history.unread ? null : /^Overleaf-versions: \d+-(\d+)$/m.exec(await git(dir, ['log', '-1', '--format=%B', s.head]));
      const after = Math.min(s.version, named ? Number(named[1]) : s.version);
      history = await writeHistory(this.source, p, people, writer, { after, labels: fresh.filter((l) => l.version > s.version), takenTags, continues: true });
      history.changes -= s.version - after; // the last run counted these
      await writer.finish();
    } catch (err) { await writer.abandon(); throw err; }
    if (!writer.commits) return { head: s.head, files: writer.files, history };
    const head = (await git(dir, ['rev-parse', temp])).trim();
    await git(dir, ['update-ref', '-d', temp]);
    return { head, files: writer.files, history };
  }

  /** The whole history once more, in a folder of its own, and its commits brought into the project. */
  private async whole(dir: string, s: ProjectState, p: Project, people: People, takenTags: Set<string>): Promise<Next> {
    const beside = path.join(this.work, s.id);
    fs.rmSync(beside, { recursive: true, force: true });
    const b = await build(this.source, beside, p, people, takenTags);
    await git(dir, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', beside, 'refs/heads/main']);
    s.counts.bytes = b.bytes;
    return { head: b.head, files: await filesAt(beside, b.head), history: b.history };
  }

  private async update(id: string, s: ProjectState, fingerprint: string, people: People, meta: ProjectMeta, anew: boolean): Promise<Result> {
    const started = Date.now();
    const p = readProject(this.source, id, people);
    const dir = path.join(projectsDir, s.id);
    const refs = (await git(dir, ['for-each-ref', '--format=%(refname)'])).split('\n').filter(Boolean);
    const named = (kind: string) => refs.filter((r) => r.startsWith(kind)).map((r) => r.slice(kind.length));
    const tags = named('refs/tags/');
    const heads = named('refs/heads/');
    // A run that was cut off here has written some of what follows. Each step knows its own work again.
    const resumed = s.stage === 'update';
    if (resumed) {
      p.notes.push(...s.notes);
      fs.rmSync(path.join(dir, '.git', 'index.lock'), { force: true });
    } else {
      s.stage = 'update';
      s.under = { tags, links: {}, ...(anew ? { anew } : {}) };
      this.save(s);
    }
    const under = s.under!;
    const old = await filesAt(dir, s.head).catch(() => { throw new Error('The version that came from Overleaf last time is not in the project\'s history any more.'); });
    const taken = new Set(heads.map((h) => h.toLowerCase()));
    for (const t of tags) if ((under.tags.includes(t) && !anew) || !/^Overleaf-version: \d+$/m.test(await git(dir, ['for-each-ref', '--format=%(contents)', `refs/tags/${t}`]))) taken.add(t.toLowerCase());
    const strange = heads.length > 1 || tags.some((t) => taken.has(t.toLowerCase())); // branches or tags that no run made
    const next = anew ? await this.whole(dir, s, p, people, taken) : await this.newer(dir, s, p, people, taken, old);
    // An open editor would write its older text over a file changed under it.
    const forward = (this.opts.stopped || !(await db().lastProjectOpens()).has(s.id))
      && !(anew && strange)
      && await this.untouched(dir, [s.head, next.head], [old, next.files]);
    if (next.head !== s.head) {
      if (forward) {
        // A merge refuses to touch what somebody writes at this moment; after a cut-off run the files are half ours.
        await git(dir, resumed || anew ? ['reset', '--quiet', '--hard', next.head] : ['merge', '--quiet', '--ff-only', next.head]);
        for (const [f, hash] of next.files) {
          const abs = safeJoin(dir, f);
          // .gitattributes may have had git change the line ends; after a hard reset that can be any file.
          if (resumed || anew ? blobHash(fs.readFileSync(abs)) !== hash : old.get(f) !== hash) fs.writeFileSync(abs, p.files.get(f)!.bytes());
        }
        if (anew) await git(dir, ['fetch', '--quiet', '--no-tags', path.join(this.work, s.id), '+refs/tags/*:refs/tags/*']);
        s.branch = 'main';
      } else {
        const mine = (await git(dir, ['for-each-ref', `--points-at=${next.head}`, '--format=%(refname)', 'refs/heads/overleaf-*'])).split('\n').find(Boolean)?.slice(11);
        const branch = mine ?? branchName(new Set(heads));
        if (!mine) await git(dir, ['branch', branch, next.head]);
        p.notes.push({ kind: 'changed', text: anew
          ? `More of this project could be read from Overleaf than at the last run, and somebody has worked on it here. Its whole history and its files are on the branch “${branch}”.`
          : `The files changed in Overleaf since the last run, and somebody has worked on the project here. Overleaf's newer version is on the branch “${branch}”; merge it into main when it suits.` });
        s.branch = branch;
      }
      s.head = next.head;
      s.counts.files = next.files.size;
    }
    const h = next.history;
    s.version = Math.max(s.version, h.version);
    s.history = anew ? h : {
      version: s.version, unread: s.history.unread + h.unread, changes: s.history.changes + h.changes, commits: s.history.commits + h.commits,
      labels: s.history.labels + h.labels, extra: s.history.extra + h.extra, ...(h.older ? { older: true } : {}),
    };
    s.historyId = p.historyId;
    s.unread = anew ? p.unread : [...new Set([...s.unread, ...p.unread])];
    const on = s.branch;
    s.labels = p.labels.map((l) => l.id);
    s.notes = p.notes;
    for (const l of p.links) if (!s.links.some((x) => x.old === l.old && x.role === l.role)) under.links[linkKey(l)] ??= this.link(l, l.members, p, people);
    this.save(s);

    await db().updateMeta(s.id, (m) => this.mergeMeta(m, p, people, s));
    s.notes = p.notes;
    this.save(s);
    const review = await p.review(on);
    nameCharacters(s.id, on, review.threads, p.text, forward);
    await db().updateComments(s.id, (list) => this.mergeThreads(list, review, s, forward ? p : null));
    for (const [email, i] of Object.entries(s.invites)) {
      if (p.invites.some((x) => x.email === email)) continue;
      await db().settleInvitation(i.id, 'withdrawn', new Date().toISOString());
      delete s.invites[email];
    }
    for (const i of p.invites) {
      if (s.invites[i.email]) continue;
      s.invites[i.email] = invitation(i, s, people, meta.ownerId!);
    }
    this.save(s);
    for (const i of Object.values(s.invites)) if (!(await db().getInvitation(i.id))) await db().setInvitation(i);
    for (const [u, tags] of p.tags) await this.tags(people.usable(u)!.id!, s, u, tags);
    await this.list(people, s);
    for (const u of new Set([...p.archivedBy, ...p.trashedBy])) await this.archive(people, s, p, u);
    if (forward && p.updatedAt) {
      const by = p.updatedBy ? people.person(p.updatedBy) : null;
      await db().setLastEdit(s.id, { at: p.updatedAt, byId: by?.id ?? null, byName: by?.name ?? null, branch: 'main' });
    }
    s.fingerprint = fingerprint;
    this.finish(s, p, review, started);
    return { overleafId: id, name: p.name, outcome: 'updated', state: s };
  }

  /** Overleaf's change to a setting comes over where nobody changed it here. */
  private mergeMeta(m: ProjectMeta, p: Project, people: People, s: ProjectState): ProjectMeta {
    const next: ProjectMeta = { ...m, share: { ...(m.share ?? { collaborators: [], links: [] }) } };
    const { base } = s;
    if (m.name === base.name) next.name = p.name;
    if (m.engine === base.engine) next.engine = p.engine;
    if (m.rootFile === base.rootFile && s.branch === 'main') next.rootFile = p.rootFile;
    const share = next.share!;
    const roles = { ...(share.roles ?? {}) };
    const list = [...share.collaborators];
    const heir = people.usable(p.owner);
    if (p.owner !== base.owner && heir && heir.id !== m.ownerId) {
      if (m.ownerId === people.usable(base.owner)?.id) { next.ownerId = heir.id; if (list.includes(heir.email)) list.splice(list.indexOf(heir.email), 1); delete roles[heir.email]; }
      else p.notes.push({ kind: 'info', text: `The project changed its owner both in Overleaf and here. It stays with its owner here.` });
    }
    for (const u of new Set([...Object.keys(base.members), ...p.members.keys()])) {
      const was = base.members[u], is = p.members.get(u);
      // Somebody Overleaf has deleted since is no member there, and has an account here.
      const a = is ? people.usable(u) : people.account(u);
      if (!a?.email || a.id === next.ownerId) continue;
      const here: ShareRole | undefined = list.includes(a.email) ? roles[a.email] ?? 'edit' : undefined;
      if (was === is || here === is) continue;
      if (here !== was) { p.notes.push({ kind: 'info', text: `The access of ${a.name} changed both in Overleaf and here. It stays as it is here.` }); continue; }
      if (here) list.splice(list.indexOf(a.email), 1);
      delete roles[a.email];
      if (is) { list.push(a.email); if (is !== 'edit') roles[a.email] = is; }
    }
    for (const i of p.invites) if (!s.invites[i.email] && i.role !== 'edit' && !list.includes(i.email)) roles[i.email] = i.role;
    share.links = this.mergeLinks(share.links ?? [], p, people, s);
    share.collaborators = list;
    if (Object.keys(roles).length) share.roles = roles; else delete share.roles;
    s.base = { ...base, owner: p.owner, name: p.name, engine: p.engine, rootFile: p.rootFile, members: Object.fromEntries(p.members) };
    s.counts.people = list.length;
    return next;
  }

  /** New links and who came in by them; a link turned off in Overleaf ends here too. */
  private mergeLinks(links: ShareLink[], p: Project, people: People, s: ProjectState): ShareLink[] {
    const out = [...links];
    const before = s.links;
    s.links = [];
    for (const l of p.links) {
      const inside = l.members.filter((u) => people.usable(u)!.id !== undefined);
      const was = before.find((x) => x.old === l.old && x.role === l.role);
      if (!was) {
        const link = s.under!.links[linkKey(l)];
        if (!out.some((x) => x.id === link.id)) out.push(link);
        this.linked(l, link, inside, s);
        continue;
      }
      s.links.push({ ...was, members: inside });
      const at = out.findIndex((x) => x.id === was.id);
      if (at < 0) continue;
      const fresh = inside.filter((u) => !was.members.includes(u)).map((u) => this.member(u, p, people));
      const left = new Set(was.members.filter((u) => !inside.includes(u)).map((u) => people.account(u)?.id));
      const members = [...(out[at].members ?? []).filter((x) => !left.has(x.id)), ...fresh.filter((x) => !out[at].members?.some((y) => y.id === x.id))].slice(0, MAX_LINK_MEMBERS);
      const { members: _m, ...rest } = out[at];
      out[at] = { ...rest, ...(members.length ? { members } : {}) };
    }
    for (const was of before) {
      if (s.links.some((x) => x.id === was.id)) continue;
      const at = out.findIndex((x) => x.id === was.id);
      if (at >= 0 && !out[at].revokedAt) out[at] = { ...out[at], revokedAt: new Date().toISOString() };
    }
    return out;
  }

  /** New threads and new replies. A thread deleted here stays deleted, one answered or resolved here keeps that. */
  private mergeThreads(list: Comment[], review: Review, s: ProjectState, moved: Project | null): Comment[] {
    const here = new Map(list.map((c) => [c.id, c]));
    const there = new Map(review.threads.map((c) => [c.id, c]));
    const out = [...list];
    for (const c of review.threads) {
      const was = s.threads[c.id];
      const mine = here.get(c.id);
      if (!was && !mine) { out.push(c); continue; }
      if (!mine || !was) continue;
      mine.replies.push(...c.replies.slice(was.messages - 1).filter((r) => !mine.replies.some((x) => x.createdAt === r.createdAt && x.author === r.author)));
      if (mine.resolved === was.resolved) mine.resolved = c.resolved;
      const change = c.suggestion !== undefined && mine.suggestion !== undefined;
      if (moved) {
        mine.anchor = c.anchor;
        mine.file = c.file;
        // Overleaf joins a change to its neighbour under the old id, with the newer person and time.
        if (change) { Object.assign(mine, { suggestion: c.suggestion, tracked: c.tracked, body: c.body, author: c.author, createdAt: c.createdAt }); if (c.authorId) mine.authorId = c.authorId; else delete mine.authorId; }
      } else if (change && mine.createdAt !== c.createdAt) {
        // The older form stands on main; the branch gets the newer one.
        const id = laterId(c);
        if (!here.has(id)) out.push({ ...c, id });
      }
    }
    if (moved) {
      // Accepted or refused in Overleaf meanwhile, and the text says so now.
      for (const [tid, was] of Object.entries(s.threads)) {
        const mine = here.get(tid);
        if (mine && !there.has(tid) && mine.suggestion !== undefined && !was.resolved) mine.resolved = true;
      }
    }
    return out;
  }
}

