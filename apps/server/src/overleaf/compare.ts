import fs from 'node:fs';
import path from 'node:path';
import { projectsDir } from '../config.js';
import { db } from '../db/index.js';
import { linksOf, rolesOf } from '../sharelinks.js';
import { safeJoin } from '../util.js';
import { filesAt, git } from './gitwrite.js';
import { laterId, LINK_LABEL, type ProjectState } from './move.js';
import type { People } from './people.js';
import { readProject } from './project.js';
import { blobHash, type OverleafSource } from './source.js';

/** Both sides counted again, each from where it is stored now. */

export const WHAT = [
  'Files', 'Versions', 'Version labels', 'Owner', 'People with access', 'Share links', 'Listed for people who came by a link', 'Open invitations',
  'Comments', 'Messages in comments', 'Tracked changes', 'Tags', 'Archived for',
] as const;
export interface Row { what: (typeof WHAT)[number]; overleaf: number; aldine: number; differ: string[] }
export interface Compared { rows: Row[]; /** Somebody has changed the project here since. */ worked: boolean }

export async function compareProject(source: OverleafSource, people: People, s: ProjectState): Promise<Compared> {
  const p = readProject(source, s.overleafId, people);
  const meta = await db().readMeta(s.id);
  if (!meta) return { rows: [{ what: 'Files', overleaf: p.files.size, aldine: 0, differ: ['The project was deleted here.'] }], worked: true };
  const dir = path.join(projectsDir, s.id);
  const rows: Row[] = [];
  const row = (what: Row['what'], overleaf: number) => { const r: Row = { what, overleaf, aldine: 0, differ: [] }; rows.push(r); return r; };
  const main = (await git(dir, ['rev-parse', 'refs/heads/main'])).trim();
  let worked = main !== s.head && s.branch === 'main';

  const files = row('Files', p.files.size);
  const inGit = await filesAt(dir, s.head);
  for (const [f, c] of p.files) {
    let hash = c.hash;
    if (hash.startsWith('lost ')) { files.differ.push(`${f}: Overleaf does not have its contents`); continue; }
    if (inGit.get(f) !== hash) { files.differ.push(`${f}: ${inGit.has(f) ? 'other contents' : 'missing'}`); continue; }
    if (main === s.head) {
      try { hash = blobHash(fs.readFileSync(safeJoin(dir, f))); } catch { hash = ''; }
      if (hash !== c.hash) worked = true;
    }
    files.aldine++;
  }
  for (const f of inGit.keys()) if (!p.files.has(f)) files.differ.push(`${f}: not in Overleaf`);

  const chunks = p.historyId ? source.chunks(p.historyId) : [];
  const versions = row('Versions', chunks.length ? chunks[chunks.length - 1].endVersion : 0);
  const covered = (await git(dir, ['log', '--format=%(trailers:key=Overleaf-versions,valueonly)', s.head])).split('\n').map((l) => Number(l.split('-')[1]) || 0);
  const newest = Math.max(s.history.version, ...covered);
  versions.aldine = newest - s.history.unread;
  if (newest !== versions.overleaf) versions.differ.push(`The newest version in Overleaf is ${versions.overleaf}, here ${newest}`);
  if (source.olderHistory(source.project(s.overleafId))) versions.differ.push('The history is in the form of before version 3.5 and was not moved');
  if (s.history.unread) versions.differ.push(`${s.history.unread} could not be read from Overleaf's data folder`);
  else if (s.unread.length) versions.differ.push(`${s.unread.length === 1 ? 'A file, or an older version of one,' : `${s.unread.length} files or older versions of files`} could not be read from Overleaf's data folder`);

  const labels = row('Version labels', p.labels.length);
  const tags = (await git(dir, ['for-each-ref', '--format=%(contents)%00', 'refs/tags'])).split('\0').map((t) => t.trim());
  for (const l of p.labels) {
    const at = tags.findIndex((t) => t === `${l.text}\n\nOverleaf-version: ${l.version}`.trim());
    if (at < 0) labels.differ.push(`“${l.text}” on version ${l.version}`);
    else { tags.splice(at, 1); labels.aldine++; }
  }

  const owner = row('Owner', 1);
  if (meta.ownerId && meta.ownerId === people.usable(p.owner)?.id) owner.aldine = 1;
  else owner.differ.push(`${people.person(p.owner).name} owns it in Overleaf`);

  const access = row('People with access', p.members.size);
  const roles = rolesOf(meta);
  const list = new Set(meta.share?.collaborators ?? []);
  for (const [u, role] of p.members) {
    const a = people.usable(u)!;
    const here = a.id === meta.ownerId ? 'edit' : list.has(a.email) ? roles[a.email] ?? 'edit' : null;
    if (here === role || a.id === meta.ownerId) access.aldine++;
    else access.differ.push(`${a.email}: ${role} in Overleaf, ${here ?? 'no access'} here`);
    list.delete(a.email);
  }
  for (const e of list) access.differ.push(`${e}: only here`);

  const links = row('Share links', p.links.length);
  const here = linksOf(meta).filter((l) => l.label === LINK_LABEL && !l.revokedAt);
  for (const l of p.links) {
    const at = here.findIndex((x) => x.role === l.role && l.members.every((u) => x.members?.some((m) => m.id === people.usable(u)?.id) || people.usable(u)?.id === meta.ownerId));
    if (at < 0) links.differ.push(`the link to ${l.role}`);
    else { here.splice(at, 1); links.aldine++; }
  }

  const came = [...new Set(p.links.flatMap((l) => l.members))].filter((u) => people.usable(u)?.id !== meta.ownerId);
  if (came.length) {
    const listed = row('Listed for people who came by a link', came.length);
    for (const u of came) { if (await db().getProjectOpen(people.usable(u)!.id!, s.id)) listed.aldine++; else listed.differ.push(people.person(u).name); }
  }

  const invites = row('Open invitations', p.invites.length);
  const open = await db().listProjectInvitations(s.id);
  for (const i of p.invites) { if (open.some((o) => o.to === i.email)) invites.aldine++; else invites.differ.push(i.email); }

  const review = await p.review(s.branch, false);
  const stored = new Map((await db().loadComments(s.id)).map((c) => [c.id, c]));
  const comments = row('Comments', review.counts.comments);
  const messages = row('Messages in comments', review.counts.messages);
  const changes = row('Tracked changes', review.counts.insertions + review.counts.deletions);
  for (const c of review.threads) {
    const mine = stored.get(c.id);
    if (c.suggestion !== undefined) {
      const n = c.tracked?.kind === 'replace' ? 2 : 1;
      if ([mine, stored.get(laterId(c))].some((x) => x?.author === c.author && x.createdAt === c.createdAt)) changes.aldine += n; else changes.differ.push(`${c.file}: ${c.author}, ${c.createdAt}`);
      continue;
    }
    if (!mine) { comments.differ.push(`${c.file}: ${c.body.slice(0, 100)}`); continue; }
    comments.aldine++;
    if (mine.resolved !== c.resolved) comments.differ.push(`${c.file}: ${c.resolved ? 'resolved' : 'open'} in Overleaf, not here`);
    for (const m of [c, ...c.replies]) {
      const same = [mine, ...mine.replies].some((x) => x.body === m.body && x.createdAt === m.createdAt && x.author === m.author);
      if (same) messages.aldine++; else messages.differ.push(`${c.file}: ${m.author}, ${m.createdAt}`);
    }
  }
  const keptChanges = review.kept.filter((k) => /^A tracked/.test(k.what)).length;
  const keptThreads = review.kept.filter((k) => k.what === 'A comment thread' && k.file).length;
  if (keptThreads) comments.differ.push(`${keptThreads} more than a project here holds, in the project's file under “kept”`);
  if (keptChanges) changes.differ.push(`${keptChanges} with no place here, in the project's file under “kept”`);

  const want = [...p.tags].reduce((n, [, t]) => n + t.length, 0);
  const tagRow = row('Tags', want);
  for (const [u, t] of p.tags) {
    const have = (await db().getProjectOpen(people.usable(u)!.id!, s.id))?.tags ?? [];
    for (const x of t) { if (have.some((h) => h.toLowerCase() === x.toLowerCase())) tagRow.aldine++; else tagRow.differ.push(`${people.person(u).name}: ${x}`); }
  }
  const gone = [...new Set([...p.archivedBy, ...p.trashedBy])].filter((u) => people.usable(u));
  const archived = row('Archived for', gone.length);
  for (const u of gone) { if ((await db().getProjectOpen(people.usable(u)!.id!, s.id))?.hidden) archived.aldine++; else archived.differ.push(people.person(u).name); }
  return { rows, worked };
}
