import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { assertGitSafe, gitHardeningArgs } from '../gitguard.js';
import type { Contents } from './history.js';

/** Writes a repository through `git fast-import`: one process for a whole history. */

export function git(dir: string, args: string[]): Promise<string> {
  assertGitSafe(dir);
  return new Promise((resolve, reject) => {
    execFile('git', [...gitHardeningArgs(), ...args], { cwd: dir, maxBuffer: 512 * 1024 * 1024 }, (err, out, stderr) => {
      if (err) reject(new Error(`git ${args[0]} failed: ${String(stderr || err.message).trim().slice(0, 500)}`));
      else resolve(out);
    });
  });
}

/** An empty repository as store.initRepo makes it, without git's sample hooks. */
export async function initRepo(dir: string): Promise<void> {
  fs.mkdirSync(dir, { recursive: true });
  await git(dir, ['init', '--quiet', '--template=', '--initial-branch=main']);
  fs.appendFileSync(path.join(dir, '.git', 'config'), '[user]\n\tname = Aldine\n\temail = aldine@localhost\n');
}

/** Path and blob of every file of a commit. */
export async function filesAt(dir: string, commit: string): Promise<Map<string, string>> {
  const out = await git(dir, ['ls-tree', '-r', '-z', '--full-tree', commit]);
  return new Map(out.split('\0').filter(Boolean).map((line): [string, string] => {
    const tab = line.indexOf('\t');
    return [line.slice(tab + 1), line.slice(0, tab).split(' ')[2]];
  }));
}

export interface Ident { name: string; email: string }
export interface NewCommit { author: Ident; at: number; message: string; tree: Map<string, Contents> }

const seconds = (ms: number) => Math.min(Math.max(0, Math.floor(ms / 1000)), 253402300799);
const quoted = (p: string) => `"${p.replace(/["\\]/g, '\\$&').replace(/\n/g, '\\n')}"`;

/** Judged by its beginning, and only for what is not text. */
function isSolid(data: Buffer): boolean {
  const head = data.subarray(0, 64 * 1024);
  return head.length > 1024 && head.includes(0) && zlib.deflateRawSync(head).length > head.length * 0.9;
}

/** Hears of a file whose contents cannot be had; the commit goes on without it. */
export type Unreadable = (path: string, err: Error, hash: string) => void;

export class HistoryWriter {
  private child: ChildProcessWithoutNullStreams | null = null;
  private ended: Promise<void> = Promise.resolve();
  /** Bytes given to git, before it packs them, and how many of them are pictures and the like, which do not get smaller. */
  bytes = 0;
  solid = 0;
  private problem = '';
  private failed: Error | null = null;
  private blobs = new Set<string>();
  private bad = new Set<string>();
  private mark = 0;
  private last = 0;
  commits = 0;

  /** `before`: the files of commit `from`, which the first commit follows.
   *  `elsewhere`: contents by hash that have a source of their own.
   *  Without a `dir` everything is read and nothing written. */
  constructor(dir: string | null, private ref: string, private from: string | null, private before: Map<string, string>, private unreadable: Unreadable, private elsewhere: ReadonlyMap<string, Contents> = new Map()) {
    for (const h of before.values()) this.blobs.add(h);
    if (dir === null) return;
    assertGitSafe(dir);
    const child = this.child = spawn('git', [...gitHardeningArgs(), '-c', 'fastimport.unpackLimit=0', 'fast-import', '--quiet', '--done', '--date-format=raw'], { cwd: dir, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdout.resume();
    child.stderr.on('data', (b: Buffer) => { if (this.problem.length < 2000) this.problem += b; });
    child.stdin.on('error', () => { /* the exit status says why */ });
    this.ended = new Promise((resolve, reject) => {
      child.on('error', (err) => { this.failed = err; reject(err); });
      child.on('close', (code) => {
        if (code === 0) resolve();
        else { this.failed = new Error(`git fast-import failed: ${this.problem.trim().slice(0, 500) || `exit ${code}`}`); reject(this.failed); }
      });
    });
    this.ended.catch(() => { /* finish() reports it */ });
  }

  /** The files of the newest commit. */
  get files(): ReadonlyMap<string, string> { return this.before; }

  private async send(...parts: Array<string | Buffer>): Promise<void> {
    if (this.failed) throw this.failed;
    for (const p of parts) this.bytes += p.length;
    const pipe = this.child?.stdin;
    if (!pipe) return;
    let room = true;
    for (const p of parts) room = pipe.write(p);
    if (!room) await Promise.race([new Promise<void>((r) => { pipe.once('drain', r); }), this.ended]);
  }

  /** What the history lacks may be a file of today, which has another source. */
  private read(f: Contents): Buffer {
    try { return f.bytes(); } catch (err) {
      const other = this.elsewhere.get(f.hash);
      if (!other) throw err;
      try { return other.bytes(); } catch { throw err; }
    }
  }

  /** False, and no commit, when nothing changed and `always` is not set. */
  async commit(c: NewCommit, always = false): Promise<boolean> {
    const changes: string[] = [];
    const next = new Map<string, string>();
    for (const [p, f] of c.tree) {
      if (this.bad.has(f.hash)) continue;
      if (!this.blobs.has(f.hash)) {
        let data: Buffer;
        try { data = this.read(f); } catch (err) { this.bad.add(f.hash); this.unreadable(p, err as Error, f.hash); continue; }
        if (isSolid(data)) this.solid += data.length;
        await this.send(`blob\ndata ${data.length}\n`, data, '\n');
        this.blobs.add(f.hash);
      }
      next.set(p, f.hash);
      if (this.before.get(p) === f.hash) continue;
      changes.push(`M 100644 ${f.hash} ${quoted(p)}\n`);
    }
    // Removals first: a file may have become a folder.
    for (const p of this.before.keys()) if (!next.has(p)) changes.unshift(`D ${quoted(p)}\n`);
    if (!changes.length && !always) return false;
    this.before = next;
    const at = seconds(c.at);
    // git walks a history by commit time: one that ran backwards would be shown out of order.
    this.last = Math.max(this.last, at);
    const message = Buffer.from(c.message, 'utf8');
    const start = this.from && !this.commits ? `from ${this.from}\n` : '';
    const head = `commit ${this.ref}\nmark :${++this.mark}\nauthor ${c.author.name} <${c.author.email}> ${at} +0000\n`
      + `committer Aldine <aldine@localhost> ${this.last} +0000\ndata ${message.length}\n`;
    await this.send(head, message, `\n${start}${changes.join('')}\n`);
    this.commits++;
    return true;
  }

  /** A version label on the newest commit, or on `commit`. */
  async tag(name: string, by: Ident, atMs: number, message: string, commit?: string): Promise<void> {
    const text = Buffer.from(message, 'utf8');
    const on = commit ?? (this.commits ? `:${this.mark}` : this.from);
    await this.send(`tag ${name}\nfrom ${on}\ntagger ${by.name} <${by.email}> ${seconds(atMs)} +0000\ndata ${text.length}\n`, text, '\n');
  }

  async finish(): Promise<void> {
    if (!this.failed) this.child?.stdin.end('done\n');
    await this.ended;
  }

  /** Stops git after a failure elsewhere. */
  async abandon(): Promise<void> {
    this.child?.kill();
    await this.ended.catch(() => {});
  }
}

/** A label's text as a tag name git accepts, unlike any in `taken`. */
export function tagName(text: string, taken: Set<string>): string {
  let base = text.normalize('NFC').replace(/[\u0000-\u0020\u007f-\u00a0~^:?*[\]\\{}<>|"'`$!;&()#%]+|\p{Surrogate}/gu, '-').replace(/\/+/g, '-')
    .replace(/\.{2,}/g, '.').replace(/@/g, '-at-').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '');
  base = [...base].slice(0, 60).join('').replace(/[-.]+$/, '').replace(/\.lock$/i, '-lock') || 'version';
  // Git finds a tag before a branch of the same name, and these are names of branches or commits here.
  if (/^(main|head|overleaf-\d{4}-.*|[0-9a-f]{40})$/i.test(base)) base = `version-${base}`;
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}`;
  taken.add(name.toLowerCase());
  return name;
}
