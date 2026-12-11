/**
 * Kept doc states of removed files (#489): on disk under META_DIR, one file
 * per branch and path, never under DATA_DIR. A state is taken once, expires
 * after a day, all of them together stay under a byte cap (oldest go first),
 * and they go with their branch and with their project. No project id,
 * branch or path can put a file outside the kept-docs directory.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-kept-docs-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_MCP_TOKEN']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const kept = await import('../src/keptDocs.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const Fastify = (await import('fastify')).default;
const app = Fastify();
await registerRoutes(app);
await app.ready();
/** Lets the sweep queued by the last keeps run, which also starts a new burst. */
const nextTurn = () => new Promise((r) => setImmediate(r));

const root = path.join(process.env.META_DIR, 'kept-docs');
const state = (n, fill = 1) => new Uint8Array(n).fill(fill);
/** Every file under `dir`, relative. */
function walk(dir) {
  const out = [];
  const go = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const a = path.join(d, e.name); if (e.isDirectory()) go(a); else out.push(path.relative(dir, a)); } };
  if (fs.existsSync(dir)) go(dir);
  return out;
}
const DAY = kept.KEPT_TTL_MS;
const sha1 = (v) => crypto.createHash('sha1').update(v).digest('hex');
const keptFile = (id, branch, file) => path.join(root, id, sha1(branch), `${sha1(file)}.ybin`);
const T0 = 1_800_000_000_000;

try {
  // ---- keep, list, take once; any path shape ----
  const p = await store.createProject('Kept', { 'main.tex': 'x\n' });
  const id = p.id;
  const odd = ['chapters/intro.tex', 'Kapitel/Einführung – 1.tex', 'a::b.tex', `${'deep/'.repeat(60)}x.tex`];
  for (const [i, f] of odd.entries()) kept.keepDocState(id, 'feature/x', f, state(10, i + 1), { now: T0 });
  eq(kept.keptPaths(id, 'feature/x', T0).sort(), [...odd].sort(), 'every path is listed back by name');
  eq(kept.keptPaths(id, 'main', T0), [], 'a state is kept for its branch only');
  check(walk(root).every((f) => /^[a-z0-9]+\/[0-9a-f]{40}\/[0-9a-f]{40}\.ybin$/.test(f)), `file names are hashes under the project: ${walk(root)}`);
  check(!walk(process.env.DATA_DIR).some((f) => f.includes('kept') || f.endsWith('.ybin')), 'nothing is kept under DATA_DIR');
  const mode = fs.statSync(path.join(root, walk(root)[0])).mode & 0o777;
  eq(mode, 0o600, 'a kept state is readable by the server only');
  eq([...kept.takeDocState(id, 'feature/x', odd[1], T0)], [...state(10, 2)], 'the state comes back byte for byte');
  eq(kept.takeDocState(id, 'feature/x', odd[1], T0), null, 'and only once');
  eq(kept.keptPaths(id, 'feature/x', T0).includes(odd[1]), false, 'and is no longer listed');
  eq(kept.takeDocState(id, 'main', odd[0], T0), null, 'not on another branch');

  // keeping a path again replaces its state
  kept.keepDocState(id, 'feature/x', odd[0], state(5, 9), { now: T0 + 1 });
  eq([...kept.takeDocState(id, 'feature/x', odd[0], T0 + 1)], [...state(5, 9)], 'a later delete of the same path keeps the later state');

  // ---- the listing follows the directory, whoever changed it ----
  kept.keepDocState(id, 'main', 'a.tex', state(4), { now: T0 });
  kept.keepDocState(id, 'main', 'b.tex', state(4), { now: T0 });
  eq(kept.keptPaths(id, 'main', T0).sort(), ['a.tex', 'b.tex'], 'setup: both listed');
  const bFile = keptFile(id, 'main', 'b.tex');
  fs.renameSync(bFile, path.join(tmp, 'b-away'));
  eq(kept.keptPaths(id, 'main', T0), ['a.tex'], 'a state another node took is no longer listed');
  fs.renameSync(path.join(tmp, 'b-away'), bFile);
  eq(kept.keptPaths(id, 'main', T0).sort(), ['a.tex', 'b.tex'], 'and one another node kept is');
  kept.takeDocState(id, 'main', 'a.tex', T0);
  kept.takeDocState(id, 'main', 'b.tex', T0);

  // ---- expiry ----
  kept.keepDocState(id, 'main', 'old.tex', state(4), { now: T0 });
  eq(kept.keptPaths(id, 'main', T0 + DAY + 1), [], 'a state past a day is not listed');
  eq(kept.takeDocState(id, 'main', 'old.tex', T0 + DAY + 1), null, 'nor given back');
  kept.keepDocState(id, 'main', 'old.tex', state(4), { now: T0 });
  kept.sweepKeptDocs(T0 + DAY + 1);
  check(!fs.existsSync(keptFile(id, 'main', 'old.tex')), 'the sweep removes expired states');

  // ---- damaged files and temp leftovers ----
  kept.keepDocState(id, 'main', 'torn.tex', state(4), { now: T0 });
  fs.writeFileSync(keptFile(id, 'main', 'torn.tex'), Buffer.alloc(3));
  eq(kept.takeDocState(id, 'main', 'torn.tex', T0), null, 'a cut-short file gives nothing back');
  kept.keepDocState(id, 'main', 'short.tex', state(40), { now: T0 });
  const whole = fs.readFileSync(keptFile(id, 'main', 'short.tex'));
  fs.writeFileSync(keptFile(id, 'main', 'short.tex'), whole.subarray(0, whole.length - 1));
  eq(kept.takeDocState(id, 'main', 'short.tex', T0), null, 'a state one byte short of its header\'s length gives nothing back');
  kept.keepDocState(id, 'main', 'short.tex', state(40), { now: T0 });
  fs.writeFileSync(keptFile(id, 'main', 'short.tex'), whole.subarray(0, whole.length - 1));
  kept.sweepKeptDocs(T0);
  check(!fs.existsSync(keptFile(id, 'main', 'short.tex')), 'and the sweep removes it');
  fs.mkdirSync(path.join(root, id), { recursive: true });
  const stray = path.join(root, id, 'stray.ybin.abcd.tmp');
  fs.writeFileSync(stray, 'x');
  fs.utimesSync(stray, new Date(T0 - 2 * 60 * 60_000), new Date(T0 - 2 * 60 * 60_000));
  kept.sweepKeptDocs(T0);
  check(fs.existsSync(stray), 'a temp file outside a branch directory is not the sweep\'s');
  fs.rmSync(stray);
  kept.keepDocState(id, 'main', 'live.tex', state(4), { now: T0 });
  const bdir = path.dirname(keptFile(id, 'main', 'live.tex'));
  const stale = path.join(bdir, 'x.ybin.1234.tmp');
  fs.writeFileSync(stale, 'x');
  fs.utimesSync(stale, new Date(T0 - 2 * 60 * 60_000), new Date(T0 - 2 * 60 * 60_000));
  const fresh = path.join(bdir, 'y.ybin.5678.tmp');
  fs.writeFileSync(fresh, 'x');
  fs.utimesSync(fresh, new Date(T0 - 1000), new Date(T0 - 1000));
  kept.sweepKeptDocs(T0);
  check(!fs.existsSync(stale), 'a temp file a dead write left behind is swept');
  check(fs.existsSync(fresh), 'one a write may still rename into place is not');
  fs.rmSync(fresh);

  // ---- byte cap: oldest go first; nothing over it is kept ----
  fs.rmSync(root, { recursive: true, force: true });
  await nextTurn();
  for (let i = 0; i < 6; i++) kept.keepDocState(id, 'main', `f${i}.tex`, state(1000), { now: T0 + i });
  const one = fs.statSync(path.join(root, walk(root)[0])).size;
  kept.sweepKeptDocs(T0 + 10, one * 3);
  eq(kept.keptPaths(id, 'main', T0 + 10).sort(), ['f3.tex', 'f4.tex', 'f5.tex'], 'past the byte cap the oldest states are removed');
  check(walk(root).reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0) <= one * 3, 'and the rest fit in it');
  await nextTurn();
  kept.keepDocState(id, 'main', 'huge.tex', state(4000), { now: T0, maxBytes: 3000 });
  eq(kept.keptPaths(id, 'main', T0 + 10).includes('huge.tex'), false, 'a single state over the cap is not kept');
  fs.rmSync(root, { recursive: true, force: true });
  await nextTurn();
  for (let i = 0; i < 5; i++) kept.keepDocState(id, 'main', `burst${i}.tex`, state(1000), { now: T0, maxBytes: one * 2 + 10 });
  eq(kept.keptPaths(id, 'main', T0).sort(), ['burst0.tex', 'burst1.tex'], 'a folder delete stops keeping once it alone passes the cap');
  await nextTurn();

  // ---- path safety ----
  fs.rmSync(root, { recursive: true, force: true });
  for (const bad of ['../escape', '..', 'ABC/../..', '', 'a/b']) kept.keepDocState(bad, 'main', 'x.tex', state(4), { now: T0 });
  eq(walk(tmp).filter((f) => f.includes('.ybin')), [], 'a project id that is not one keeps nothing anywhere');
  kept.keepDocState(id, '../../..', '../../../../etc/passwd', state(4), { now: T0 });
  kept.keepDocState(id, 'main', '../../../../../outside.tex', state(4), { now: T0 });
  check(walk(root).every((f) => f.startsWith(`${id}/`)), `branch and path never shape a file name: ${walk(root)}`);
  check(!fs.existsSync(path.join(tmp, 'outside.tex')) && !walk(tmp).some((f) => f.endsWith('passwd')), 'nothing lands outside the kept-docs directory');
  // a file whose header names another path is not given out for this one
  const victim = keptFile(id, 'main', '../../../../../outside.tex');
  const bytes = fs.readFileSync(victim);
  fs.writeFileSync(victim, Buffer.from(bytes.toString('latin1').replace('outside.tex', 'outsidX.tex'), 'latin1'));
  eq(kept.takeDocState(id, 'main', '../../../../../outside.tex', T0), null, 'a header for another path gives nothing');
  check(!fs.existsSync(victim), 'and the mismatched file is removed');
  fs.rmSync(root, { recursive: true, force: true });

  // ---- through collab and the routes ----
  const inject = (method, url) => app.inject({ method, url: `/api/projects/${id}${url}` });
  /** A doc that was open once, so its file has a snapshot to keep. */
  async function openOnce(file) {
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(id, 'main', file), {});
    await conn.disconnect();
  }
  store.writeFile(id, 'main', 'x.tex', 'x\n');
  store.writeFile(id, 'main', 'y.tex', 'y\n');
  await openOnce('x.tex');
  await openOnce('y.tex');
  eq((await inject('DELETE', '/file?branch=main&path=x.tex')).statusCode, 200, 'setup: x.tex deleted');
  eq((await inject('DELETE', '/file?branch=main&path=y.tex')).statusCode, 200, 'setup: y.tex deleted');
  eq(kept.keptPaths(id, 'main').sort(), ['x.tex', 'y.tex'], 'both deleted docs are kept');
  store.writeFile(id, 'main', 'x.tex', 'x\n');
  collab.refreshBranchDocsFromDisk(id, 'main', ['x.tex']);
  eq(kept.keptPaths(id, 'main'), ['y.tex'], 'the file that came back took its state; the one still gone keeps its own');

  // root ignores the mode bits, so the failures below don't happen there
  const canDeny = process.getuid?.() !== 0;

  // an unwritable kept-docs directory never fails the delete
  fs.rmSync(path.join(root, id), { recursive: true, force: true });
  fs.chmodSync(root, 0o500);
  store.writeFile(id, 'main', 'z.tex', 'z\n');
  await openOnce('z.tex');
  const errors = [];
  const origError = console.error;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    eq((await inject('DELETE', '/file?branch=main&path=z.tex')).statusCode, 200, 'the delete succeeds when its doc state cannot be kept');
  } finally {
    console.error = origError;
    fs.chmodSync(root, 0o700);
  }
  check(!store.fileExists(id, 'main', 'z.tex'), 'and the file is gone');
  if (canDeny) check(errors.some((e) => e.includes('could not keep')), 'the failure is logged');

  // ---- branch deletion ----
  await gitops.createBranch(id, 'side', 'main');
  kept.keepDocState(id, 'side', 'a.tex', state(4));
  kept.keepDocState(id, 'main', 'a.tex', state(4));
  await gitops.deleteBranch(id, 'side');
  eq(kept.keptPaths(id, 'side'), [], 'deleting a branch drops its kept states');
  eq(kept.keptPaths(id, 'main').includes('a.tex'), true, 'and no other branch\'s');

  // a kept-docs directory that cannot be removed never fails the branch delete
  await gitops.createBranch(id, 'stuck', 'main');
  kept.keepDocState(id, 'stuck', 'a.tex', state(4));
  fs.chmodSync(path.join(root, id), 0o500);
  errors.length = 0;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    await gitops.deleteBranch(id, 'stuck');
  } finally {
    console.error = origError;
    fs.chmodSync(path.join(root, id), 0o700);
  }
  check(!(await gitops.listBranches(id)).some((b) => (b.name ?? b) === 'stuck'), 'the branch is deleted even so');
  if (canDeny) check(errors.some((e) => e.includes('could not remove kept doc states')), 'and the failure is logged');

  // ---- project deletion ----
  check(fs.existsSync(path.join(root, id)), 'setup: the project has kept states');
  await store.deleteProject(id);
  check(!fs.existsSync(path.join(root, id)), 'purging a project removes its kept states');

  // a kept-docs directory that cannot be removed never fails the purge
  const q = await store.createProject('Stuck', { 'main.tex': 'x\n' });
  kept.keepDocState(q.id, 'main', 'a.tex', state(4));
  fs.chmodSync(root, 0o500);
  errors.length = 0;
  console.error = (...a) => errors.push(a.join(' '));
  try {
    await store.deleteProject(q.id);
  } finally {
    console.error = origError;
    fs.chmodSync(root, 0o700);
  }
  check(!fs.existsSync(store.repoDir(q.id)), 'the project is purged even so');
  if (canDeny) check(errors.some((e) => e.includes('could not remove kept doc states')), 'and the failure is logged');
} finally {
  try { fs.chmodSync(root, 0o700); } catch { /* gone */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('kept-docs: ok');
process.exit(0);
