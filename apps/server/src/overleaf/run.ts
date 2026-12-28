import { ldapConfig } from '../ldap.js';
import { samlConfig } from '../saml.js';
import fs from 'node:fs';
import path from 'node:path';
import { ADMIN_EMAILS } from '../auth.js';
import { config } from '../config.js';
import type { DatastoreKind } from '../db/index.js';
import { db } from '../db/index.js';
import { replaceFileDurable } from '../durable.js';
import { storageQuotaBytes } from '../storage.js';
import { safeJoin } from '../util.js';
import { compareProject, type Compared } from './compare.js';
import { emailConfigured } from '../email.js';
import { SourceError, Stop } from './errors.js';
import { readAccounts, toExisting } from './existing.js';
import { build, Mover, readsMore, writerFor, type MoveOptions, type ProjectState, type Result } from './move.js';
import { People, type Account } from './people.js';
import { readProject, writeHistory, type Project } from './project.js';
import { NEVER, writeReport, type Line, type Report } from './report.js';
import { filesAt, git } from './gitwrite.js';
import { blobHash, ids, str, type OverleafSource } from './source.js';

/** The two things an administrator runs: the dry run, and the move with its comparison. */

export interface Context {
  source: OverleafSource;
  chosen: string[];
  /** Only some projects were asked for, so only their people get accounts. */
  some: boolean;
  signIn: 'sso' | 'password';
  /** Overleaf's history files are lost: only the current files come over. */
  historyLost: boolean;
  provider: string;
  /** Where a dry run writes its report, if anywhere. */
  report?: string;
  orphansTo?: string;
  stopped: boolean;
  reserve: number;
  work: string;
  say(s: string): void;
  stopping(): boolean;
  began: number;
  ago(from: number): number;
  duration(s: number): string;
  size(n: number): string;
}

/** Projects a dry run writes into the temporary folder and removes again, to measure time and disk. */
const SAMPLE = 30;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');

function orphans(c: Context, people: People): string | undefined {
  if (!c.orphansTo) return undefined;
  const a = [...people.accounts.values()].find((x) => x.email === c.orphansTo || x.overleaf.email === c.orphansTo);
  if (!a || a.state === 'unusable') throw new SourceError(`--orphans-to: ${c.orphansTo} is not an account of this Overleaf that can be used here.`);
  return a.overleaf.id;
}

/** `known`: projects an earlier run brought already. They go by quickly and most of them come first, so they say nothing about the time of the others. */
function progress(c: Context, total: number, known: ReadonlySet<string> = new Set()) {
  let last = Date.now();
  const from = Date.now();
  let before = from;
  const quick = { n: 0, s: 0, left: known.size }, whole = { n: 0, s: 0, left: total - known.size };
  // Until this run has moved one itself, the earlier run's times stand in, and for a while they weigh in.
  const past = { n: 0, s: 0 };
  return (done: number, name: string, id = '', took = 0) => {
    const kind = known.has(id) ? quick : whole;
    kind.n++;
    kind.left--;
    kind.s += c.ago(before);
    before = Date.now();
    if (kind === quick && past.n < 50 && took) { past.n++; past.s += took; }
    if (Date.now() - last < 5_000 && done !== total) return;
    last = Date.now();
    const each = quick.n ? quick.s / quick.n : 0;
    // What a run counts as a project's time is without the comparison after it, which is all that a quick one takes.
    const one = whole.n + past.n ? (whole.s + past.s + past.n * each) / (whole.n + past.n) : c.ago(from) / done;
    const left = 1.25 * (each * quick.left + one * whole.left); // rather too much, as in the dry run
    c.say(`${done} of ${total}: ${name.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, 60)}${done < total ? `. About ${c.duration(left)} left.` : ''}`);
  };
}

/** Versions that did not come. Overleaf keeps the last edits in memory until it is stopped; the dump then lacks their history. */
function unfinished(lines: Line[]): string[] {
  const states = lines.flatMap((l) => l.result.state ?? []);
  const older = states.filter((s) => s.history.older).length;
  const n = lines.filter((l) => l.result.outcome !== 'unchanged').flatMap((l) => l.result.state ?? [])
    .filter((s) => s.history.extra > 0 && s.counts.files > 0 && !s.unread.length && !s.history.unread && !s.history.older).length;
  return [
    ...(older ? [`Of ${count(older, 'project')} only the current files, comments and rights come over: Overleaf has the older versions in the form of before version 3.5. Do not delete that Overleaf. docs/OVERLEAF_MOVE.md says how to bring them.`] : []),
    ...(n ? [`In ${count(n, 'project')} the history does not end in the current files. The files are complete. If Overleaf was running while the dump was made, stop it and make the dump again: it writes the last versions when it stops.`] : []),
  ];
}

const BLOCK = 4096;
const blocks = (n: number) => Math.ceil(n / BLOCK) * BLOCK;
/** What a project takes besides its folder: the run's own record of it, rows of the datastore, the snapshots that comments need. */
const RECORDS = 24 * 1024;

/** The room git takes: packs, and everything else with its folders. */
async function gitBlocks(dir: string): Promise<{ packs: number; rest: number }> {
  const out = { packs: 0, rest: BLOCK };
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (e.isDirectory()) { out.rest += BLOCK; continue; }
    const size = blocks((await fs.promises.lstat(path.join(e.parentPath, e.name))).size);
    if (e.name.endsWith('.pack')) out.packs += size; else out.rest += size;
  }
  return out;
}

/** What the move does with a project once its repository is there, as far as that takes time: it is recorded, read again and compared. */
async function afterwards(c: Context, id: string, people: People, dir: string, head: string, state: unknown): Promise<void> {
  const file = path.join(c.work, 'record.json');
  for (let n = 0; n < WRITES; n++) replaceFileDurable(file, JSON.stringify(state));
  c.source.fingerprint(id, c.source.project(id));
  const p = readProject(c.source, id, people);
  await p.review('main', false);
  await git(dir, ['rev-parse', 'refs/heads/main']);
  await filesAt(dir, head);
  await git(dir, ['log', '--format=%(trailers:key=Overleaf-versions,valueonly)', head]);
  await git(dir, ['for-each-ref', '--format=%(contents)%00', 'refs/tags']);
  for (const f of p.files.keys()) try { blobHash(fs.readFileSync(safeJoin(dir, f))); } catch { /* it could not be read before either */ }
}
/** How much longer than `dry`, the time of reading, moving `moved` projects takes. Every project needs a while, and one with a long
 *  history more: apart, or a single large one in the sample would count for hundreds. */
function more(times: Array<{ read: number; more: number }>, moved: number, dry: number): number {
  const sum = (l: typeof times, f: (t: (typeof times)[number]) => number) => l.reduce((n, t) => n + f(t), 0);
  if (!times.length) return 0;
  const small = [...times].sort((a, b) => a.read - b.read).slice(0, Math.ceil(times.length / 2));
  const each = sum(small, (t) => t.more) / small.length;
  const read = sum(times, (t) => t.read);
  return moved * each + (read ? dry * Math.max(0, sum(times, (t) => t.more - each)) / read : 0);
}

/** Writes that wait for the disk: the records of a project and its rows. */
const WRITES = 9;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const errorText = (err: unknown) => (err as Error).message || String(err);
const ownerOf = (c: Context, people: People, id: string) => { const u = String(c.source.project(id).owner_ref ?? ''); return people.accounts.get(u)?.overleaf.email ?? people.person(u).name; };

/** What would keep people out of the new accounts, or make the lists useless. */
function settings(c: Context): string[] {
  const out: string[] = [];
  if (!['1', 'true', 'yes', 'on'].includes((process.env.AUTH_ENABLED ?? '').trim().toLowerCase())) out.push('This Aldine runs without accounts. Set AUTH_ENABLED=1 before the move.');
  if (c.signIn === 'sso' && c.provider === 'oidc' && !process.env.OIDC_ISSUER?.trim()) out.push('OIDC_ISSUER is not set here, so nobody can sign in to a new account.');
  if (c.signIn === 'sso' && c.provider === 'saml' && !samlConfig()) out.push('SAML sign-in is not set up here (docs/SAML.md), so nobody can sign in to a new account.');
  if (c.signIn === 'sso' && c.provider === 'ldap' && !ldapConfig()) out.push('LDAP sign-in is not set up here (docs/LDAP.md), so nobody can sign in to a new account.');
  if (c.signIn === 'password' && !emailConfigured()) {
    out.push(ADMIN_EMAILS.size ? 'This Aldine sends no email: an administrator has to make a reset link for each new account and pass it on.'
      : 'Nobody could sign in to a new account: this Aldine has no email (SMTP_HOST), no sign-on (OIDC_ISSUER) and no administrator (ALDINE_ADMIN_EMAILS). docs/OVERLEAF_MOVE.md says how to set them.');
  }
  if (!config.publicUrl) out.push('ALDINE_PUBLIC_URL is not set: the new share links in links.csv lack the server\'s address.');
  return out;
}

const others = (people: People): Account[] => [...people.accounts.values()].filter((a) => a.otherName);
const whose = (people: People) => {
  const n = others(people).length;
  return n ? [`${count(n, 'account')} of Aldine ${n === 1 ? 'has' : 'have'} the address of somebody with another name in Overleaf. Make sure that it is the same person: they get that person's projects and comments.`] : [];
};

/** A data folder that is not Overleaf's, or only half of it, shows in the first projects. */
function lookAtHistory(c: Context): void {
  if (c.historyLost) return;
  const seen = { yes: 0, missing: 0, refused: 0 };
  const step = Math.max(1, Math.floor(c.chosen.length / 50));
  for (let k = 0; k < c.chosen.length; k += step) {
    const h = c.source.historyId(c.source.project(c.chosen[k]));
    const chunk = h && c.source.chunks(h)[0];
    if (chunk) seen[c.source.hasChunk(h, chunk.id)]++;
  }
  if (seen.yes) return;
  if (seen.refused) throw Object.assign(new SourceError('The importer may not read the history in Overleaf\'s data folder.'), { code: 'EACCES' });
  if (seen.missing > 2) {
    throw new SourceError(`The history of none of ${seen.missing} projects is in the data folder, which needs “history/overleaf-chunks”. `
      + 'If Overleaf keeps it in S3 or another cloud storage, copy the buckets into the folder first; docs/OVERLEAF_MOVE.md says where. Otherwise check that the folder is Overleaf\'s, and complete. '
      + 'Only if the history is lost for good, add --history-lost: then only the current files come over.');
  }
}

export async function plan(c: Context, kind: DatastoreKind, metaRoot: string | null): Promise<number> {
  const existing = metaRoot || kind === 'postgres' ? await readAccounts(kind, metaRoot ?? '') : [];
  const root = metaRoot ? Mover.folder(metaRoot, c.source) : null;
  const people = new People([...c.source.users.values()], existing, root ? Mover.known(root) : {});
  const orphansTo = orphans(c, people);
  lookAtHistory(c);
  const lines: Line[] = [];
  const show = progress(c, c.chosen.length);
  const every = Math.max(1, Math.floor(c.chosen.length / SAMPLE));
  let dry = 0, sampled = 0, moved = 0;
  /** For each project of the sample: how long reading it took, and how much longer moving it did. */
  const times: Array<{ read: number; more: number }> = [];
  // Disk: files as they lie there, pictures in git, which stay as large as they are, and everything else in git, which gets much smaller.
  let lying = 0, solid = 0, text = 0, textOfSample = 0, packedText = 0, beside = 0;
  for (const [k, id] of c.chosen.entries()) {
    if (c.stopping()) throw new Stop('Stopped. Nothing was changed.');
    const name = str(c.source.project(id).name);
    const line: Line = { overleafId: id, name, owner: ownerOf(c, people, id), result: { overleafId: id, name, outcome: 'moved' } };
    lines.push(line);
    try {
      const file = root ? path.join(root, 'projects', `${id}.json`) : '';
      const before: ProjectState | null = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
      if (before?.stage === 'done' && before.fingerprint === c.source.fingerprint(id, c.source.project(id)) && !await readsMore(c.source, before, people)) {
        line.result = { ...line.result, outcome: 'unchanged', state: before };
        continue;
      }
      const from = performance.now();
      const p = readProject(c.source, id, people);
      if (!people.usable(p.owner) && !orphansTo) {
        line.result.outcome = 'not moved';
        line.result.why = `Its owner, ${people.person(p.owner).name}, has no account that can be used here. ${people.accounts.get(p.owner)?.note ?? ''}`.trim();
        continue;
      }
      const review = await p.review('main');
      const sink = writerFor(p, null);
      const history = await writeHistory(c.source, p, people, sink, { after: -1, labels: p.labels, takenTags: new Set(), continues: false });
      const took = (performance.now() - from) / 1000;
      let now = 0;
      for (const f of sink.files.keys()) { const n = p.files.get(f)?.bytes().length ?? 0; now += n; lying += blocks(n); }
      lying += BLOCK * (1 + new Set([...sink.files.keys()].map((f) => path.dirname(f))).size);
      dry += took;
      solid += sink.solid;
      text += sink.bytes - sink.solid;
      moved++;
      line.result.state = {
        overleafId: id, id: '', name: p.name, stage: 'done', fingerprint: '', head: '', branch: 'main', historyId: p.historyId, version: history.version, history, unread: p.unread,
        base: { owner: p.owner, name: p.name, rootFile: p.rootFile, engine: p.engine, members: {}, tags: {}, archivedBy: [] }, threads: {}, labels: [], invites: {}, links: [],
        counts: { ...review.counts, files: sink.files.size, bytes: now, people: p.members.size }, notes: p.notes, kept: p.kept.length + review.kept.length, seconds: took, at: '',
      };
      if (k % every === 0) {
        const dir = path.join(c.work, 'sample');
        const start = performance.now();
        const again = readProject(c.source, id, people);
        await again.review('main');
        const b = await build(c.source, dir, again, people);
        await afterwards(c, id, people, dir, b.head, line.result.state);
        times.push({ read: took, more: Math.max(0, (performance.now() - start) / 1000 - took) });
        const room = await gitBlocks(path.join(dir, '.git'));
        packedText += Math.max(0, room.packs - sink.solid);
        beside += room.rest;
        textOfSample += sink.bytes - sink.solid;
        sampled++;
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch (err) {
      if (err instanceof Stop) throw err;
      line.result.outcome = 'not moved';
      line.result.why = errorText(err);
    } finally { show(k + 1, name); }
  }
  // Too much is better than too little: who plans a night for it must not find it at work in the morning.
  const seconds = 1.2 * (dry + more(times, moved, dry));
  const bytes = sampled ? 1.1 * (lying + solid + (textOfSample ? (text / textOfSample) * packedText : 0) + moved * (beside / sampled + RECORDS)) : 0;
  const sum = (f: (l: Line) => number) => lines.filter((l) => l.result.outcome === 'moved').reduce((n, l) => n + f(l), 0);
  const n = (o: string) => lines.filter((l) => l.result.outcome === o).length;
  const accounts = [...people.accounts.values()];
  const history = (k: 'version' | 'commits' | 'extra' | 'labels') => sum((l) => l.result.state!.history[k]);
  const reviewed = (k: 'comments' | 'insertions' | 'deletions') => sum((l) => l.result.state!.counts[k]);
  const summary = [
    `${moved} of ${c.chosen.length} projects would move${n('unchanged') ? `, ${n('unchanged')} are here already and did not change` : ''}. ${n('not moved')} cannot.`,
    `${accounts.filter((a) => a.state === 'new').length} accounts would be made, ${accounts.filter((a) => a.state === 'existing').length} are here already, ${accounts.filter((a) => a.state === 'unusable').length} cannot be used.`,
    `${sum((l) => l.result.state!.counts.files)} files, ${history('version')} versions as ${history('commits') + history('extra')} commits, ${history('labels')} version labels, ${reviewed('comments')} comments, ${reviewed('insertions') + reviewed('deletions')} tracked changes.`,
    `It would take about ${c.duration(seconds)} and ${c.size(bytes)} of disk, judged by ${sampled} projects that were written to a temporary folder and removed.`,
    ...unfinished(lines),
    ...whose(people),
    ...settings(c),
    'Overleaf stays as it is. Of the work done in Aldine later, only the files can go back to Overleaf, not history, comments or rights.',
  ];
  const report: Report = { title: 'Overleaf to Aldine: dry run', at: new Date().toISOString(), dry: true, source: c.source, people, signIn: c.signIn, lines, seconds: c.ago(c.began), summary };
  if (c.report) writeReport(c.report, report);
  return tell(c, report, c.report ?? null);
}

/** Prints the result. */
function tell(c: Context, r: Report, dir: string | null): number {
  const out = (s: string) => process.stdout.write(`${s}\n`);
  out(r.title);
  for (const s of r.summary) out(`- ${s}`);
  const bad = r.lines.filter((l) => l.result.outcome === 'not moved');
  const list = (head: string, lines: string[], max = 50) => {
    if (!lines.length) return;
    out(`\n${head}`);
    for (const s of lines.slice(0, max)) out(`- ${s.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')}`);
    if (lines.length > max) out(`- and ${lines.length - max} more`);
  };
  list(r.dry ? 'Cannot move:' : 'Not moved:', bad.map((l) => `“${l.name}” of ${l.owner}: ${l.result.why}`));
  list('Missing or different in a project:', r.lines.flatMap((l) => (l.result.state?.notes ?? []).filter((n) => n.kind !== 'info').map((n) => `“${l.name}”: ${n.text}`)));
  list('Is it the same person?', others(r.people).map((a) => `${a.overleaf.email}: ${a.note}`));
  list('Accounts that cannot be used:', [...r.people.accounts.values()].filter((a) => a.state === 'unusable').map((a) => `${a.overleaf.email || a.name}: ${a.note}`));
  const differing = (l: Line) => (l.compared?.rows.filter((x) => x.differ.length) ?? [])
    .map((x) => `“${l.name}”${l.compared!.worked ? ' (changed here since)' : ''}, ${x.what.toLowerCase()}: ${x.differ[0]}${x.differ.length > 1 ? ` and ${x.differ.length - 1} more` : ''}`);
  if (!r.dry) list('Differences between both sides:', r.lines.flatMap(differing));
  if (r.dry) list('What does not come over, from any project:', NEVER);
  if (dir) out(`\nReport: ${dir}`);
  return bad.length ? 3 : 0;
}

function involved(p: Project, source: OverleafSource, orphansTo?: string): string[] {
  const raw = source.project(p.id);
  return [
    p.owner, ...(orphansTo ? [orphansTo] : []), ...p.members.keys(), ...p.links.flatMap((l) => l.members), ...p.archivedBy, ...p.trashedBy, ...p.tags.keys(),
    ...p.invites.map((i) => i.from), ...ids(raw.pendingEditor_refs), ...source.rooms(p.id).flatMap((r) => r.messages.map((m) => m.userId)),
  ];
}

export async function move(c: Context, onlyCompare: boolean): Promise<number> {
  const root = Mover.folder(config.metaRoot, c.source);
  const opts: MoveOptions = { signIn: c.signIn, provider: c.provider, stopped: c.stopped, reserve: c.reserve };
  const mover = new Mover(c.source, root, opts);
  const lines: Line[] = [];
  let made = 0;
  let shut: string[] = [];
  let gone: ProjectState[] = [];
  let stopped = '';
  if (!onlyCompare) lookAtHistory(c);
  let people!: People;
  await mover.begin(c.say);
  try {
    // Not before the lock is held: another run may have made accounts meanwhile.
    people = new People([...c.source.users.values()], (await db().listUsers()).map(toExisting), Mover.known(root));
    const orphansTo = opts.orphansTo = orphans(c, people);
    if (!onlyCompare) {
      const only = c.some ? new Set(c.chosen.flatMap((id) => { try { return involved(readProject(c.source, id, people), c.source, orphansTo); } catch { return []; } })) : undefined;
      made = await mover.accounts(people, only);
      if (made) c.say(`${count(made, 'account')} made.`);
      shut = await mover.shut();
    }
    if (!c.some) gone = await mover.gone();
    const show = progress(c, c.chosen.length, new Set(c.chosen.filter((id) => mover.done(id))));
    for (const [k, id] of c.chosen.entries()) {
      if (c.stopping()) { stopped = 'Stopped on request. Run the same command again: it goes on where it stopped.'; break; }
      const name = str(c.source.project(id).name);
      let result: Result;
      if (onlyCompare) {
        const s = mover.state(id);
        result = s?.stage === 'done' ? { overleafId: id, name, outcome: 'unchanged', state: s } : { overleafId: id, name, outcome: 'not moved', why: 'It was not moved yet.' };
      } else {
        try { result = await mover.project(id, people); } catch (err) {
          if (err instanceof Stop) { stopped = err.message; break; }
          result = { overleafId: id, name, outcome: 'not moved', why: errorText(err) };
          if ((err as NodeJS.ErrnoException)?.code === 'ENOSPC') { stopped = 'The disk is full. Make room and run the same command again.'; break; }
        }
      }
      let compared: Compared | undefined;
      if (result.state && result.outcome !== 'not moved') {
        try { compared = await compareProject(c.source, people, result.state); } catch (err) { compared = { worked: false, rows: [{ what: 'Files', overleaf: 0, aldine: 0, differ: [`Could not be compared: ${errorText(err)}`] }] }; }
      }
      lines.push({ overleafId: id, name: result.state?.name ?? name, owner: ownerOf(c, people, id), result, ...(compared ? { compared } : {}) });
      show(k + 1, name, id, result.state?.seconds);
    }
  } finally { mover.end(); }
  const quota = storageQuotaBytes();
  const over = quota ? [...lines.reduce((m, l) => m.set(l.owner, (m.get(l.owner) ?? 0) + (l.result.state?.counts.bytes ?? 0)), new Map<string, number>())].filter(([, n]) => n > quota).map(([e]) => e) : [];
  const n = (o: string) => lines.filter((l) => l.result.outcome === o).length;
  const work = lines.filter((l) => l.result.outcome === 'moved' || l.result.outcome === 'updated');
  const differ = lines.filter((l) => l.compared?.rows.some((x) => x.differ.length));
  const summary = [
    ...(stopped ? [stopped] : []),
    onlyCompare ? `${count(lines.length - n('not moved'), 'project')} compared.` : `${count(n('moved'), 'project')} moved, ${n('updated')} brought up to date, ${n('unchanged')} did not change in Overleaf since the last run, ${n('not moved')} not moved.`,
    ...(onlyCompare ? [] : [`${count(made, 'account')} made.`]),
    differ.length ? `${count(differ.length, 'project differs', 'projects differ')} between both sides.` : 'Both sides agree in everything that was compared.',
    ...(work.length ? [`${c.duration(c.ago(c.began))} in all, ${(work.reduce((t, l) => t + l.result.state!.seconds, 0) / work.length).toFixed(2)} seconds for a project on average.`] : []),
    ...unfinished(lines),
    ...shut,
    ...(gone.length ? [`${count(gone.length, 'project is', 'projects are')} not in Overleaf any more and still here: ${gone.slice(0, 20).map((s) => `“${s.name}” (${s.id})`).join(', ')}${gone.length > 20 ? ` and ${gone.length - 20} more` : ''}. Move to the trash here what should go.`] : []),
    ...whose(people),
    ...settings(c),
    ...(over.length ? [`Over the storage limit already, so they cannot upload: ${over.join(', ')}.`] : []),
  ];
  const dir = path.join(root, 'reports', stamp());
  const report: Report = {
    title: onlyCompare ? 'Overleaf and Aldine compared' : 'Overleaf to Aldine: the move', at: new Date().toISOString(), dry: false,
    source: c.source, people, signIn: c.signIn, lines, seconds: c.ago(c.began), summary,
  };
  writeReport(dir, report);
  const code = tell(c, report, dir);
  return stopped ? 4 : code || (differ.length ? 3 : 0);
}
