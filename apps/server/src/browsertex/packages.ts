import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * TeX Live files on demand, for the browser's TeX: the build ships one
 * profile, and a file it lacks is asked for here as GET <endpoint>/<kpathsea
 * format>/<name> while TeX runs. The answer comes from the TeX Live package
 * that holds the file: the package database (texlive.tlpdb) names it, its
 * archive is fetched from a mirror once, checked against the database's
 * sha512 and unpacked into the cache, and every later request is a file read.
 */

/** kpathsea's format numbers and the suffixes it tries for a bare name. */
const SUFFIXES: Record<number, string[]> = {
  0: ['.gf'], 1: ['.pk'], 3: ['.tfm'], 4: ['.afm'], 6: ['.bib'], 7: ['.bst'], 10: ['.fmt'], 11: ['.map'],
  13: ['.mf'], 16: ['.mp'], 20: ['.ofm', '.tfm'], 23: ['.ovf', '.vf'],
  26: ['.tex', '.sty', '.cls', '.fd', '.def', '.cfg', '.ltx', '.clo', '.ldf', '.bbx', '.cbx', '.lbx', '.dbx'],
  32: ['.pfb', '.pfa'], 33: ['.vf'], 35: ['.ist'], 36: ['.ttf', '.ttc'], 44: ['.enc'], 46: ['.sfd'], 47: ['.otf'],
  51: ['.lua', '.luc'], 52: ['.fea'], 53: ['.cid', '.cidmap'],
};

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]{0,254}$/;
/** A package name becomes a directory name here and a file name at the mirror. */
const SAFE_PACKAGE = /^[A-Za-z0-9][A-Za-z0-9_+-]{0,127}$/;
const DB_MAX_AGE_MS = 24 * 60 * 60_000;
/** texlive.tlpdb is about 20 MB; nothing near this is one. */
const MAX_DB_BYTES = 128 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 120_000;
/** Archives fetched and unpacked at once: each is held in memory. */
const MAX_FETCHES = 2;
/** xz packs TeX sources to a fifth or so; beyond this an archive is no package. */
const MAX_UNPACK_RATIO = 50;

interface Pkg { name: string; size: number; sha512: string; files: string[]; license: string | null; version: string | null; home: string | null }

export interface PackageSourceOptions {
  /** A tlnet directory: <mirror>/tlpkg/texlive.tlpdb and <mirror>/archive/<pkg>.tar.xz. */
  mirror: string;
  /** TeX Live release the browser's build is; a mirror of another release is refused. */
  release: string;
  cacheDir: string;
  /** Unpacked packages beyond this are not fetched (the cache stays as it is). */
  maxCacheBytes: number;
  /** A package archive larger than this is not fetched. */
  maxPackageBytes: number;
  fetchImpl?: typeof fetch;
  /** How long the mirror has to answer one request (default two minutes). */
  timeoutMs?: number;
}

/** Parses texlive.tlpdb: runfile basename → package, and each package's archive. */
export function parseTlpdb(text: string): { release: string | null; packages: Map<string, Pkg>; byFile: Map<string, { pkg: string; file: string }[]> } {
  const packages = new Map<string, Pkg>();
  const byFile = new Map<string, { pkg: string; file: string }[]>();
  let release: string | null = null;
  let cur: Pkg | null = null;
  let inRunfiles = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('name ')) {
      cur = { name: line.slice(5).trim(), size: 0, sha512: '', files: [], license: null, version: null, home: null };
      inRunfiles = false;
      // Platform binaries (pkg.x86_64-linux) are of no use to a browser.
      if (SAFE_PACKAGE.test(cur.name)) packages.set(cur.name, cur);
      continue;
    }
    if (!cur) continue;
    if (line.startsWith(' ')) {
      if (!inRunfiles) continue;
      const file = line.trim().split(' ')[0];
      cur.files.push(file);
      const base = path.posix.basename(file).toLowerCase();
      const list = byFile.get(base) ?? [];
      list.push({ pkg: cur.name, file });
      byFile.set(base, list);
      continue;
    }
    inRunfiles = line.startsWith('runfiles ');
    if (line.startsWith('containersize ')) cur.size = Number(line.slice(14));
    else if (line.startsWith('containerchecksum ')) cur.sha512 = line.slice(18).trim();
    else if (line.startsWith('catalogue-license ')) cur.license = line.slice(18).trim() || null;
    else if (line.startsWith('catalogue-version ')) cur.version = line.slice(18).trim() || null;
    else if (line.startsWith('catalogue-contact-home ')) cur.home = line.slice(23).trim() || null;
    else if (cur.name === '00texlive.config' && line.startsWith('depend release/')) release = line.slice(15).trim();
  }
  return { release, packages, byFile };
}

/** Where a tlpdb runfile lands once its archive is unpacked into <dir>. */
const unpackedAt = (dir: string, file: string) => path.join(dir, file.startsWith('RELOC/') ? file.slice(6) : file);

export class PackageSource {
  private db: ReturnType<typeof parseTlpdb> | null = null;
  private dbAt = 0;
  private dbLoading: Promise<void> | null = null;
  private mirrorBase = '';
  private fetching = new Map<string, Promise<void>>();
  private misses = new Set<string>();
  private cacheBytes = -1;

  constructor(private opts: PackageSourceOptions) {}

  private get fetchImpl() { return this.opts.fetchImpl ?? fetch; }

  /**
   * The body of url, refused beyond maxBytes and after FETCH_TIMEOUT_MS: the
   * mirror is someone else's server, and what it declares about a size is not
   * what it sends. A mirror asked over https that answers from plain http
   * (a redirect) is refused too.
   */
  private async fetchBytes(url: string, maxBytes: number): Promise<{ bytes: Buffer; url: string }> {
    const res = await this.fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(this.opts.timeoutMs ?? FETCH_TIMEOUT_MS) });
    if (!res.ok || !res.body) throw new Error(`${url} answered HTTP ${res.status}`);
    const from = res.url || url;
    if (url.startsWith('https:') && !from.startsWith('https:')) throw new Error(`${url} redirected to ${from}, which is not https`);
    const chunks: Buffer[] = [];
    let size = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`${url} sent more than the ${maxBytes} bytes expected`);
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
    return { bytes: Buffer.concat(chunks), url: from };
  }

  private active = 0;
  private waiting: Array<() => void> = [];
  /** Runs fn with at most MAX_FETCHES others. */
  private async limited<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= MAX_FETCHES) await new Promise<void>((go) => this.waiting.push(go));
    else this.active++;
    try { return await fn(); } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.active--;
    }
  }
  private get pkgDir() { return path.join(this.opts.cacheDir, this.opts.release, 'packages'); }

  /**
   * The package database, from the cache while it is under a day old, else
   * from the mirror; a cached copy stands in when the mirror cannot be read.
   * tlnet updates packages daily, so an old database names archives no
   * mirror serves any more.
   */
  private loadDb(force = false): Promise<void> {
    if (this.db && !force && Date.now() - this.dbAt < DB_MAX_AGE_MS) return Promise.resolve();
    this.dbLoading ??= (async () => {
      const dir = path.join(this.opts.cacheDir, this.opts.release);
      fs.mkdirSync(dir, { recursive: true });
      const cached = path.join(dir, 'texlive.tlpdb');
      const mirrorFile = path.join(dir, 'mirror');
      const haveCache = fs.existsSync(cached) && fs.existsSync(mirrorFile);
      const cacheAge = haveCache ? Date.now() - fs.statSync(cached).mtimeMs : Infinity;
      if (!force && cacheAge < DB_MAX_AGE_MS) {
        this.useDb(fs.readFileSync(cached, 'utf8'), fs.readFileSync(mirrorFile, 'utf8').trim());
        return;
      }
      try {
        const url = `${this.configuredMirror}/tlpkg/texlive.tlpdb`;
        const got = await this.fetchBytes(url, MAX_DB_BYTES);
        const text = got.bytes.toString('utf8');
        const release = parseTlpdb(text).release;
        if (release !== this.opts.release) {
          throw new Error(`${this.opts.mirror} carries TeX Live ${release ?? 'of an unknown release'}, the browser's TeX is ${this.opts.release} — set ALDINE_TEXLIVE_MIRROR to a ${this.opts.release} tlnet (after its release year, a historic archive's tlnet-final)`);
        }
        const base = got.url.replace(/\/tlpkg\/texlive\.tlpdb$/, '');
        fs.writeFileSync(`${cached}.tmp`, text);
        fs.renameSync(`${cached}.tmp`, cached);
        fs.writeFileSync(mirrorFile, base);
        this.useDb(text, base);
      } catch (err) {
        if (this.db) return;
        if (!haveCache) throw err;
        console.warn(`[aldine] TeX Live package database not refreshed, using the cached one: ${(err as Error).message}`);
        this.useDb(fs.readFileSync(cached, 'utf8'), fs.readFileSync(mirrorFile, 'utf8').trim());
      }
    })().finally(() => { this.dbLoading = null; });
    return this.dbLoading;
  }

  private useDb(text: string, base: string): void {
    this.db = parseTlpdb(text);
    this.dbAt = Date.now();
    this.mirrorBase = base;
  }

  private get configuredMirror() { return this.opts.mirror.replace(/\/+$/, ''); }

  /** The package and runfile for a kpathsea request, or null. */
  private locate(name: string, format: number): { pkg: Pkg; file: string } | null {
    const db = this.db!;
    const suffixes = SUFFIXES[format];
    // As kpathsea does: the format's suffixes are tried unless the name
    // already ends in one of them, so lipsum.ltd is also lipsum.ltd.tex.
    const complete = !!suffixes?.includes(path.extname(name).toLowerCase());
    const candidates = [name, ...(complete ? [] : (suffixes ?? []).map((s) => name + s))];
    for (const c of candidates) {
      const hits = db.byFile.get(c.toLowerCase());
      if (!hits) continue;
      // A name several packages carry: the one under the tree this format searches.
      const pick = hits.find((h) => format === 26 ? /\/tex\//.test(h.file) : format === 3 ? /\/tfm\//.test(h.file) : true) ?? hits[0];
      const pkg = db.packages.get(pick.pkg);
      if (pkg && (!suffixes || suffixes.includes(path.extname(c).toLowerCase()) || c === name)) return { pkg, file: pick.file };
    }
    return null;
  }

  private usedBytes(): number {
    if (this.cacheBytes >= 0) return this.cacheBytes;
    let n = 0;
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.isFile()) n += fs.statSync(p).size;
      }
    };
    try { walk(this.pkgDir); } catch { /* nothing yet */ }
    this.cacheBytes = n;
    return n;
  }

  /** One archive, checked against the database's sha512. */
  private async download(base: string, pkg: Pkg): Promise<Buffer> {
    const url = `${base}/archive/${pkg.name}.tar.xz`;
    // Nothing is unpacked that the database does not vouch for.
    if (!/^[0-9a-f]{128}$/.test(pkg.sha512)) throw new Error(`the package database has no checksum for ${pkg.name}`);
    const { bytes: archive } = await this.fetchBytes(url, pkg.size);
    const sum = crypto.createHash('sha512').update(archive).digest('hex');
    if (sum !== pkg.sha512) throw new Error(`${url} does not match the package database's checksum`);
    return archive;
  }

  /**
   * Downloads, checks and unpacks a package once; concurrent callers share
   * it. The mirror the database came from is tried first, then the configured
   * one (a redirector picks a live mirror per request); when neither has the
   * archive the database names, the database is refreshed and both are tried
   * once more.
   */
  private ensurePackage(name: string): Promise<void> {
    const dir = path.join(this.pkgDir, name);
    if (fs.existsSync(path.join(dir, '.complete'))) return Promise.resolve();
    let p = this.fetching.get(name);
    if (p) return p;
    p = this.limited(async () => {
      let archive: Buffer | null = null;
      let pkg = this.db!.packages.get(name)!;
      let lastError: Error | null = null;
      for (let round = 0; round < 2 && !archive; round++) {
        if (round > 0) {
          await this.loadDb(true);
          pkg = this.db!.packages.get(name) ?? pkg;
        }
        if (pkg.size > this.opts.maxPackageBytes) throw new Error(`package ${pkg.name} is ${pkg.size} bytes, over the per-package limit`);
        if (this.usedBytes() + pkg.size * 4 > this.opts.maxCacheBytes) throw new Error('the package cache is full');
        for (const base of new Set([this.mirrorBase, this.configuredMirror])) {
          try { archive = await this.download(base, pkg); break; } catch (err) { lastError = err as Error; }
        }
      }
      if (!archive) throw lastError ?? new Error(`package ${name} could not be fetched`);
      const tmp = `${dir}.${process.pid}.tmp`;
      fs.rmSync(tmp, { recursive: true, force: true });
      fs.mkdirSync(tmp, { recursive: true });
      try {
        await untarXz(archive, tmp, Math.max(archive.length * MAX_UNPACK_RATIO, 16 * 1024 * 1024));
      } catch (err) {
        fs.rmSync(tmp, { recursive: true, force: true });
        throw err;
      }
      fs.writeFileSync(path.join(tmp, '.complete'), '');
      fs.rmSync(dir, { recursive: true, force: true });
      fs.renameSync(tmp, dir);
      this.cacheBytes = -1;
      console.log(`[aldine] TeX Live package ${pkg.name} fetched for the browser's TeX (${Math.round(pkg.size / 1024)} KB)`);
    }).finally(() => { this.fetching.delete(name); });
    return p;
  }

  /** For each file name TeX Live carries as a runfile, the package that holds
   *  it and that package's catalogue entry; names it lacks are left out. */
  async locateFiles(names: string[]): Promise<Map<string, { pkg: string; license: string | null; version: string | null; home: string | null }>> {
    await this.loadDb();
    const db = this.db!;
    const out = new Map<string, { pkg: string; license: string | null; version: string | null; home: string | null }>();
    for (const name of names) {
      const hit = db.byFile.get(name.toLowerCase())?.find((h) => /\/tex\//.test(h.file));
      const pkg = hit && db.packages.get(hit.pkg);
      if (pkg) out.set(name, { pkg: pkg.name, license: pkg.license, version: pkg.version, home: pkg.home });
    }
    return out;
  }

  /** Loads the package database ahead of the first request, which TeX makes
   *  synchronously with a 30 s timeout: a cold database alone can take that. */
  warm(): void {
    this.loadDb().catch((err) => console.warn(`[aldine] TeX Live package database not loaded (retried on first use): ${err.message}`));
  }

  /** The file kpathsea asked for, on disk, or null when TeX Live has none. */
  async resolve(format: number, name: string): Promise<string | null> {
    if (!SAFE_NAME.test(name) || !Number.isInteger(format) || format < 0 || format > 99) return null;
    const key = `${format}/${name}`;
    if (this.misses.has(key)) return null;
    await this.loadDb();
    const hit = this.locate(name, format);
    if (!hit) {
      if (this.misses.size < 100_000) this.misses.add(key);
      return null;
    }
    await this.ensurePackage(hit.pkg.name);
    const file = unpackedAt(path.join(this.pkgDir, hit.pkg.name), hit.file);
    const root = path.join(this.pkgDir, hit.pkg.name) + path.sep;
    try {
      const real = fs.realpathSync(file);
      return real.startsWith(fs.realpathSync(root) + path.sep) && fs.lstatSync(real).isFile() ? real : null;
    } catch {
      return null;
    }
  }
}

function tar(args: string[], input: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`tar could not read the package: ${err.trim() || `exit ${code}`}`))));
    child.stdin.end(input);
  });
}

/**
 * Unpacks a .tar.xz with the system's tar (Node has no xz decoder). The
 * archive comes from a mirror, so nothing in it may land outside `into` or
 * point there: names are checked before unpacking (busybox tar, the app
 * image's, does not refuse ".." itself), and after it only directories and
 * plain files stay. A symbolic link, a device or a FIFO is removed, and so is
 * a file with a second name: a hard link may name a file outside the package.
 * More than maxBytes unpacked is refused.
 */
async function untarXz(archive: Buffer, into: string, maxBytes: number): Promise<void> {
  const names = (await tar(['-tJf', '-'], archive)).split('\n').filter(Boolean);
  const bad = names.find((n) => n.startsWith('/') || n.split('/').includes('..'));
  if (bad) throw new Error(`the package names a file outside itself (${bad})`);
  await tar(['-xJf', '-', '-C', into, '--no-same-owner', '--no-same-permissions'], archive);
  // Decided for every member before any is removed: removing one name of a
  // shared file would leave the other looking like a file of its own.
  let bytes = 0;
  const unwanted: string[] = [];
  const survey = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { survey(p); continue; }
      const st = fs.lstatSync(p);
      if (!st.isFile() || st.nlink !== 1) { unwanted.push(p); continue; }
      bytes += st.size;
      if (bytes > maxBytes) throw new Error('the package unpacks to more than a package holds');
    }
  };
  survey(into);
  for (const p of unwanted) fs.rmSync(p, { force: true });
}
