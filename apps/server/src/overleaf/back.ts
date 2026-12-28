import fs from 'node:fs';
import path from 'node:path';
import { withPlaces } from '../commentPlaces.js';
import { db } from '../db/index.js';
import type { Comment, ProjectMeta } from '../db/types.js';
import { branchDir, listFiles } from '../store.js';
import { safeJoin } from '../util.js';
import { ZipStream } from '../zipstream.js';
import { filesAt, git } from './gitwrite.js';
import type { ProjectState } from './move.js';
import { csv } from './report.js';
import { blobHash } from './source.js';

/**
 * The way back: every project's current files as a ZIP that Overleaf's
 * “Upload project” takes, and lists of what such a ZIP cannot carry. Nothing
 * in Aldine is changed. The rules below are those of Overleaf 6: a file they
 * refuse would fail the whole upload, and one they skip would be missing
 * without a word.
 */

/** Overleaf leaves these out of an upload (fileIgnorePattern). */
const SKIPPED = /^(__MACOSX|\.git|\.texpadtmp|\.R|\.venv|venv|\.(?!latexmkrc$).*|.*\.(dvi|aux|log|toc|out|pdfsync|synctex|synctex\(busy\)|fdb_latexmk|fls|nlo|ind|glo|gls|glg|bbl|blg|doc|docx|gz|swp))$/i;
const EDITABLE = new Set('tex latex sty cls bst bib bibtex txt tikz mtx rtex md asy lbx bbx cbx m lco dtx ins ist def clo ldf rmd qmd lua py gv mf yml yaml lhs lean lean4 hs mk xmpdata cfg rnw ltx inc'.split(' '));
const RESERVED = /^(prototype|constructor|toString|toLocaleString|valueOf|hasOwnProperty|isPrototypeOf|propertyIsEnumerable|__defineGetter__|__lookupGetter__|__defineSetter__|__lookupSetter__|__proto__)$/;
const MAX = { zip: 50 * 1024 * 1024, unpacked: 300 * 1024 * 1024, files: 2000, text: 2 * 1024 * 1024, name: 150 };
/** The folder everything in a ZIP is in. Overleaf takes away one folder that is alone at the top; without this it could be one of the project's own. */
const TOP = 'project';

const skipped = (p: string) => p.split('/').some((s) => SKIPPED.test(s));
/** The path as Overleaf accepts it. */
function accepted(p: string, taken: Set<string>): string {
  const segs = p.split('/').map((s) => s.replace(/[\\*\u0000-\u001f\u007f-\u009f\ud800-\udfff]/g, '_').replace(/^\s+|\s+$/g, (m) => '_'.repeat(m.length)));
  if (RESERVED.test(segs[0])) segs[0] = `_${segs[0]}`;
  const name = segs.join('/');
  if (name === p) return p;
  let out = name;
  for (let n = 2; taken.has(out); n++) { const { dir, name: base, ext } = path.posix.parse(name); out = path.posix.join(dir, `${base}_${n}${ext}`); }
  return out;
}
/** Overleaf opens in its editor only text without characters outside the basic plane. */
function asText(p: string, data: Buffer): 'text' | 'converted' | 'file' | 'other' {
  const base = path.posix.basename(p).toLowerCase();
  if (!EDITABLE.has(path.posix.extname(base).slice(1)) && !['latexmkrc', '.latexmkrc', 'makefile', 'gnumakefile'].includes(base)) return 'other';
  const utf8 = Buffer.from(data.toString('utf8')).equals(data);
  const text = data.toString(utf8 ? 'utf8' : 'latin1');
  if (text.length >= MAX.text || /[\0\ud800-\udfff]/.test(text)) return 'file';
  return utf8 ? 'text' : 'converted';
}

/** Which file Overleaf takes as the main document of an upload. */
function guessedRoot(files: Array<{ path: string; size: number; head: string }>): string | null {
  const order = files.filter((f) => /\.(tex|rtex|rnw)$/i.test(f.path)).sort((a, b) => {
    const depth = a.path.split('/').length - b.path.split('/').length;
    const main = Number(path.posix.basename(b.path) === 'main.tex') - Number(path.posix.basename(a.path) === 'main.tex');
    return depth || main || a.size - b.size || a.path.localeCompare(b.path);
  });
  return (order.find((f) => /^\s*\\documentclass/m.test(f.head)) ?? order.find((f) => !f.path.includes('/')))?.path ?? null;
}

const short = (s: string, most: number) => {
  let bytes = 0, end = 0;
  for (const c of s) { bytes += Buffer.byteLength(c); if (bytes > most) break; end += c.length; }
  return s.slice(0, end);
};
/** At most `most` bytes: a file system counts those, and allows 255. */
const fileName = (s: string, most = 120) => short(s.replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\ud800-\udfff]/g, '_').replace(/^[.\s]+|[.\s]+$/g, ''), most).trim();
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const COMPILER = { pdf: 'pdfLaTeX', xelatex: 'XeLaTeX', lualatex: 'LuaLaTeX' } as Record<string, string>;

/** What the moves so far know of the projects they brought, by the project's id here. */
function moved(metaRoot: string | undefined): Map<string, ProjectState> {
  const out = new Map<string, ProjectState>();
  const root = metaRoot && path.join(metaRoot, 'overleaf-import');
  if (!root || !fs.existsSync(root)) return out;
  for (const source of fs.readdirSync(root)) {
    const dir = path.join(root, source, 'projects');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) { const s = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as ProjectState; if (s.stage === 'done' || s.stage === 'update') out.set(s.id, s); }
  }
  return out;
}

export interface BackOptions {
  to: string;
  /** Owners' addresses and project ids; all projects without either. */
  owners: Set<string>;
  projects: Set<string>;
  metaRoot?: string;
  say(s: string): void;
  stopping(): boolean;
}
export interface BackResult { projects: number; changed: number; failed: number; bytes: number; stopped: boolean }

/** `what` is the kind of thing left behind, `how` what to do about it. */
type Behind = [what: string, how: string];

export async function back(o: BackOptions): Promise<BackResult> {
  const people = new Map((await db().listUsers()).map((u) => [u.id, u]));
  const owner = (m: ProjectMeta) => (m.ownerId ? people.get(m.ownerId)?.email ?? people.get(m.ownerId)?.name : undefined) ?? 'nobody';
  const metas = (await db().listMeta()).filter((m) => !m.deletedAt && ((!o.owners.size && !o.projects.size) || o.projects.has(m.id) || o.owners.has(owner(m).toLowerCase())))
    .sort((a, b) => owner(a).localeCompare(owner(b)) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const from = moved(o.metaRoot);
  const rows: unknown[][] = [['Owner', 'Project', 'ZIP', 'Changed in Aldine', 'MB', 'Files', 'Main document', 'Compiler', 'Share again with', 'Set by hand or check', 'Overleaf id', 'Aldine id']];
  const behind: unknown[][] = [['Owner', 'Project', 'What stays in Aldine', 'What to do', 'Aldine id']];
  const words: unknown[][] = [['Owner', 'Project', 'File', 'Line', 'Text', 'Who', 'When', 'Kind', 'State', 'Words', 'Aldine id']];
  const taken = new Set<string>();
  const result: BackResult = { projects: 0, changed: 0, failed: 0, bytes: 0, stopped: false };
  let last = Date.now();
  for (const [k, m] of metas.entries()) {
    if (o.stopping()) { result.stopped = true; break; }
    const who = owner(m);
    const left: Behind[] = [];
    const s = from.get(m.id);
    try {
      const z = await zipOf(m, s, path.join(o.to, 'tmp.zip'), left);
      const kind = !s ? 'new' : z.changed ? 'yes' : 'no';
      const folder = path.join(kind === 'no' ? 'unchanged' : 'changed', fileName(who) || 'nobody');
      let name = fileName(m.name, MAX.name) || m.id;
      for (let n = 2; taken.has(`${folder}/${name}`.toLowerCase()); n++) name = `${fileName(m.name, MAX.name - 8) || m.id} (${n})`;
      taken.add(`${folder}/${name}`.toLowerCase());
      const to = z.files ? path.join(folder, `${name}.zip`) : '';
      if (to) { fs.mkdirSync(path.join(o.to, folder), { recursive: true }); fs.renameSync(path.join(o.to, 'tmp.zip'), path.join(o.to, to)); }
      const invited = (await db().listProjectInvitations(m.id)).filter((i) => i.status === 'pending' && Date.parse(i.expiresAt) > Date.now() && !m.share?.collaborators.includes(i.to));
      await others(m, left, invited.length);
      const comments = await withPlaces(m.id, await db().loadComments(m.id));
      talk(comments, left);
      for (const c of comments) {
        const kind = c.decision ? 'decision' : c.tracked ? 'tracked change' : c.suggestion !== undefined ? 'suggestion' : 'comment';
        const where = [who, m.name, c.decision?.project ? '' : c.file, 'at' in c && c.at ? c.at.line : '', clip(c.anchor.quote ?? '', 200)];
        for (const x of [c, ...c.replies]) {
          words.push([...where, x.author, x.createdAt, x === c ? kind : 'reply', c.resolved ? 'resolved' : 'open',
            x === c && c.suggestion !== undefined ? `${c.body} → ${c.suggestion || '(delete)'}` : x.body, m.id]);
        }
      }
      const share = (m.share?.collaborators ?? []).map((e) => `${e} (${m.share?.roles?.[e] ?? 'edit'})`).concat(invited.map((i) => `${i.to} (${m.share?.roles?.[i.to] ?? 'edit'}, invited)`));
      rows.push([who, m.name, to, kind, (z.bytes / 1e6).toFixed(1), z.files, m.rootFile, COMPILER[m.engine ?? 'pdf'] ?? m.engine, share.join('; '), z.check.join(' '), s?.overleafId ?? '', m.id]);
      result.projects++;
      if (kind !== 'no') result.changed++;
      result.bytes += z.bytes;
    } catch (err) {
      result.failed++;
      if ((err as NodeJS.ErrnoException).code === 'ENOSPC') throw err;
      rows.push([who, m.name, '', '', '', '', '', '', '', `Not exported: ${(err as Error).message}`, s?.overleafId ?? '', m.id]);
      o.say(`“${clip(m.name, 60)}” was not exported: ${(err as Error).message}`);
    } finally { fs.rmSync(path.join(o.to, 'tmp.zip'), { force: true }); }
    for (const [what, how] of left) behind.push([who, m.name, what, how, m.id]);
    if (Date.now() - last > 5_000) { last = Date.now(); o.say(`${k + 1} of ${metas.length}`); }
  }
  for (const [f, r] of [['projects.csv', rows], ['stays-behind.csv', behind], ['comments.csv', words]] as const) fs.writeFileSync(path.join(o.to, f), csv(r));
  return result;
}

async function zipOf(m: ProjectMeta, s: ProjectState | undefined, to: string, left: Behind[]): Promise<{ files: number; bytes: number; changed: boolean; check: string[] }> {
  const dir = branchDir(m.id, 'main');
  const files = listFiles(m.id, 'main').filter((f) => f.type === 'file').map((f) => f.path).sort();
  const before = s && s.branch === 'main' ? await filesAt(dir, s.head).catch(() => null) : null;
  const names = new Set(files);
  const zip = new ZipStream();
  const out = fs.createWriteStream(to);
  const written = new Promise<void>((resolve, reject) => { out.once('finish', resolve); out.once('error', reject); zip.stream.once('error', reject); });
  written.catch(() => zip.stream.destroy());
  zip.stream.pipe(out);
  const packed: Array<{ path: string; size: number; head: string }> = [];
  const lists = { skipped: [] as string[], renamed: [] as string[], closed: [] as string[], converted: [] as string[] };
  let main = m.rootFile;
  let shut = false;
  let unpacked = 0;
  let same = before ? before.size === files.length : false;
  for (const f of files) {
    const data = fs.readFileSync(safeJoin(dir, f));
    if (same && before!.get(f) !== blobHash(data)) same = false;
    if (skipped(f)) { if (path.basename(f) !== '.gitignore') lists.skipped.push(f); continue; } // Overleaf has no use for one
    const name = accepted(f, names);
    if (name !== f) { names.add(name); lists.renamed.push(`${f} → ${name}`); }
    if (f === m.rootFile) main = name;
    const kind = asText(name, data);
    if (kind === 'file') { lists.closed.push(f); shut ||= f === m.rootFile; }
    if (kind === 'converted') lists.converted.push(f);
    packed.push({ path: name, size: data.length, head: data.subarray(0, 120_000).toString('utf8').slice(0, 30_000) });
    unpacked += data.length;
    await zip.add(`${TOP}/${name}`, data, new Date(), { deflate: true });
  }
  await zip.finish();
  await written;
  const bytes = fs.statSync(to).size;
  const some = (l: string[]) => `${l.slice(0, 10).join(', ')}${l.length > 10 ? ` and ${l.length - 10} more` : ''}`;
  if (lists.skipped.length) left.push([`${count(lists.skipped.length, 'file')} that Overleaf leaves out of an upload: ${some(lists.skipped)}`, 'Upload what you need into the project under another name.']);
  if (lists.renamed.length) left.push([`${count(lists.renamed.length, 'file name')} that Overleaf refuses: ${some(lists.renamed)}`, 'The ZIP has the new names. Change them in the text where they are used.']);
  if (lists.closed.length) left.push([`${count(lists.closed.length, 'text file')} that Overleaf does not open in its editor: ${some(lists.closed)}`, 'Overleaf typesets them. They hold a character such as an emoji, or more than 2 MB.']);
  if (lists.converted.length) left.push([`The encoding of ${count(lists.converted.length, 'text file')} that is not UTF-8: ${some(lists.converted)}`, 'Overleaf reads them as Latin-1 and stores UTF-8. Check inputenc.']);
  const check: string[] = [];
  if (!packed.length) check.push('There is no file to upload.');
  if (bytes > MAX.zip) check.push(`The ZIP is larger than the ${MAX.zip / 1024 / 1024} MB that Overleaf takes. Take the largest files out and add them in the project.`);
  if (unpacked > MAX.unpacked) check.push('Its files are larger than the 300 MB that Overleaf takes.');
  if (packed.length > MAX.files) check.push(`It has more than ${MAX.files} files, which Overleaf refuses unless MAX_ENTITIES_PER_PROJECT allows it.`);
  const root = guessedRoot(packed);
  if (shut) check.push(`Overleaf cannot take ${main} as the main document: it holds a character such as an emoji, or more than 2 MB. Change that here and export again.`);
  else if (packed.length && main && root !== main) check.push(`Set the main document to ${main}; Overleaf takes ${root ?? 'none'}.`);
  if (m.engine && m.engine !== 'pdf') check.push(`Set the compiler to ${COMPILER[m.engine] ?? m.engine}.`);
  return { files: packed.length, bytes, changed: !same, check };
}

/** What git and the project's record hold besides the files. */
async function others(m: ProjectMeta, left: Behind[], invited: number): Promise<void> {
  const dir = branchDir(m.id, 'main');
  const lines = async (...args: string[]) => (await git(dir, args)).split('\n').filter(Boolean);
  const versions = Number((await git(dir, ['rev-list', '--count', 'main']).catch(() => '0')).trim());
  const branches = (await lines('for-each-ref', '--format=%(refname:short)', 'refs/heads').catch(() => [])).filter((b) => b !== 'main');
  const labels = await lines('for-each-ref', '--format=%(refname:short)', 'refs/tags').catch(() => []);
  if (versions > 1) left.push([`The history: ${count(versions, 'version')}`, 'Keep Aldine or a copy of its git repositories. Overleaf starts a new history.']);
  if (labels.length) left.push([`${count(labels.length, 'version label')}: ${clip(labels.join(', '), 300)}`, 'They belong to the history.']);
  if (branches.length) left.push([`${count(branches.length, 'branch', 'branches')}: ${clip(branches.join(', '), 300)}`, 'The ZIP has main. Merge what you need first.']);
  const people = m.share?.collaborators.length ?? 0;
  const links = m.share?.links?.length ?? 0;
  if (people || links || invited) left.push([`Who may open it: ${count(people, 'person', 'people')}, ${count(links, 'link')}${invited ? `, ${count(invited, 'open invitation')}` : ''}`, 'Share the project again in Overleaf. projects.csv has the addresses.']);
}

function talk(list: Comment[], left: Behind[]): void {
  const n = (f: (c: Comment) => boolean) => list.filter(f).length;
  const add = (k: number, one: string, how: string) => { if (k) left.push([count(k, one), how]); };
  add(n((c) => !c.tracked && c.suggestion === undefined && !c.decision), 'comment', 'comments.csv has them with file, line, author and date.');
  add(n((c) => !c.tracked && c.suggestion !== undefined && !c.resolved), 'open suggestion', 'Accept or dismiss them first, or read them in comments.csv.');
  add(n((c) => !!c.tracked && !c.resolved), 'open tracked change', 'The ZIP has the text with the change. Keep or undo it first, or read them in comments.csv.');
  add(n((c) => !!c.decision), 'decision', 'comments.csv has the questions.');
}
