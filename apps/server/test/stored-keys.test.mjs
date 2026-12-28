/**
 * Keys for Zotero and git hosts at rest (src/db/vault.ts), on SQLite and on
 * the JSON files: with ALDINE_SECRETS_KEY none stands readable in any file of
 * META_DIR, existing ones move over at start (twice, after a crash, with a
 * new key, and back), without the setting nothing changes, and a key that is
 * lost is said, never a crash and never written over.
 *
 * Each start is this file again in a process of its own, as the settings are
 * read once.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const KEY = 'k'.repeat(20) + 'first-secrets-key';
const NEW = 'n'.repeat(20) + 'second-secrets-key';
const P = 'a'.repeat(12), P2 = 'b'.repeat(12);
const SECRETS = { zotero: 'ZOTERO-KEY-0001', token: 'ghp_TOKEN0002', project: 'glpat-TOKEN0003', link: 'ZOTERO-LINK-0004' };

if (process.argv[2] === 'run') {
  const { initDb, closeDb, db, storedKeys } = await import('../src/db/index.ts');
  await initDb();
  const step = process.argv[3];
  const remotes = await import('../src/remotes.ts');
  const zotero = await import('../src/zotero.ts');
  const { linkedRemote } = await import('../src/remotesync.ts');
  const link = { provider: 'github', fullName: 'a/b', owner: 'a', repo: 'b', remoteBranch: 'main', cloneUrl: 'https://github.com/a/b.git', connectedBy: 'ada' };
  if (step === 'fill' || step === 'fill-more') {
    const n = step === 'fill' ? '' : '2';
    await db().createUser({ id: `ada${n}`, email: `ada${n}@example.org`, name: 'Ada', salt: 's', hash: 'h', createdAt: '2026-01-01T00:00:00.000Z' });
    await zotero.saveKey(`ada${n}`, { apiKey: SECRETS.zotero, userID: 7, username: 'ada' });
    await remotes.setConnection(`ada${n}`, 'github', { token: 'older-token-9999', login: 'ada' });
    await remotes.setConnection(`ada${n}`, 'github', { token: SECRETS.token, login: 'ada' });
    await remotes.setProjectConnection(n ? P2 : P, 'gitlab', { token: SECRETS.project, login: 'bot' });
    await db().writeMeta({ id: n ? P2 : P, name: 'P', rootFile: 'main.tex', engine: 'pdf', createdAt: '2026-01-01T00:00:00.000Z', ownerId: `ada${n}`, remote: link, zotero: { apiKey: SECRETS.link, userId: 7, libraryPrefix: 'users/7', bibFile: 'z.bib' } });
    await db().updateMeta(n ? P2 : P, (m) => ({ ...m, name: 'Paper' }));
  }
  if (step === 'touch') await db().updateMeta(P, (m) => ({ ...m, name: 'Renamed' }));
  if (step === 'reconnect') await remotes.setConnection('ada', 'github', { token: SECRETS.token, login: 'ada' });
  const meta = await db().readMeta(P);
  const out = {
    zotero: (await zotero.savedKey('ada'))?.apiKey, token: (await remotes.getConnection('ada', 'github'))?.token ?? null,
    project: (await remotes.getProjectConnection(P, 'gitlab'))?.token ?? null, link: meta.zotero.apiKey, name: meta.name,
    listed: (await db().listMeta()).find((m) => m.id === P).zotero.apiKey === meta.zotero.apiKey,
    lost: await remotes.unreadableConnection('ada', 'github'), sync: await linkedRemote(meta, 'ada').then((l) => l.error ?? 'linked'),
    search: await zotero.searchItems(meta.zotero.apiKey, 'users/7', 'x').then(() => 'asked', (e) => (e.code === 'secret-unreadable' ? e.message : 'asked')),
    keys: await storedKeys(),
  };
  await closeDb();
  console.log(`OUT ${JSON.stringify(out)}`);
  process.exit(0);
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-stored-keys-'));
const self = fileURLToPath(import.meta.url);
const start = (dir, step, env = {}) => {
  const clean = { ...process.env };
  for (const k of ['DATABASE_URL', 'REDIS_URL', 'ALDINE_DATASTORE', 'ALDINE_SECRETS_KEY', 'ALDINE_SECRETS_KEY_OLD', 'GITLAB_TOKEN']) delete clean[k];
  const r = spawnSync(process.execPath, [...process.execArgv, self, 'run', step], { encoding: 'utf8', env: { ...clean, AUTH_ENABLED: '1', ZOTERO_API_BASE: 'http://127.0.0.1:9', DATA_DIR: path.join(dir, 'data'), META_DIR: path.join(dir, 'meta'), CACHE_DIR: path.join(dir, 'cache'), ...env } });
  const line = r.stdout.split('\n').find((l) => l.startsWith('OUT '));
  return { status: r.status, log: r.stdout + r.stderr, ...(line ? JSON.parse(line.slice(4)) : {}) };
};
const filesOf = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile());
/** Files under META_DIR in which any of the plain keys stands. */
const exposed = (dir) => filesOf(path.join(dir, 'meta')).filter((f) => { const b = fs.readFileSync(f); return [...Object.values(SECRETS), 'older-token-9999'].some((s) => b.includes(s)); }).map((f) => path.basename(f));
const plain = (r) => ({ zotero: r.zotero, token: r.token, project: r.project, link: r.link });
const works = (r, what) => { eq(r.status, 0, `${what} (${r.log.slice(-600)})`); eq(plain(r), SECRETS, `${what}: every key reads as it was saved`); eq([r.listed, r.lost, r.sync, r.search], [true, null, 'linked', 'asked'], `${what}: and is used`); };

for (const kind of ['sqlite', 'json']) {
  const dir = path.join(root, kind);
  fs.mkdirSync(dir);
  const env = kind === 'json' ? { ALDINE_DATASTORE: 'json' } : {};

  // ---- without the setting ----
  let r = start(dir, 'fill', env);
  works(r, `${kind}: no setting`);
  eq(r.keys, { keySet: false, readable: 4, unreadable: 0 }, `${kind}: the server check counts what is readable`);
  check(exposed(dir).length > 0, `${kind}: they are readable, as before`);
  r = start(dir, 'read', env);
  check(/4 stored keys for Zotero or a git host are readable/.test(r.log) && !/WARNING/.test(r.log), `${kind}: the log at start says so`);

  // ---- switched on ----
  r = start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: KEY });
  works(r, `${kind}: switched on`);
  eq(r.keys, { keySet: true, readable: 0, unreadable: 0 }, `${kind}: none readable`);
  check(/are encrypted with ALDINE_SECRETS_KEY/.test(r.log), `${kind}: the log says it once`);
  eq(exposed(dir), [], `${kind}: no file of META_DIR shows one, earlier versions of a row and .bak included`);
  const again = start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: KEY });
  works(again, `${kind}: the next start`);
  check(!/rewritten/.test(again.log), `${kind}: which rewrites nothing`);
  works(start(dir, 'fill-more', { ...env, ALDINE_SECRETS_KEY: KEY }), `${kind}: new keys`);
  eq(exposed(dir), [], `${kind}: are encrypted from the start`);

  // ---- a start that was interrupted ----
  const half = path.join(root, `${kind}-half`);
  fs.cpSync(dir, half, { recursive: true });
  start(half, 'reconnect', env); // one key readable among encrypted ones, as a stop in the middle leaves them
  check(exposed(half).length > 0, `${kind}: half done`);
  works(start(half, 'read', { ...env, ALDINE_SECRETS_KEY: KEY }), `${kind}: the next start finishes it`);
  eq(exposed(half), [], `${kind}: with nothing readable left`);

  // ---- the key is lost ----
  for (const [what, lost] of [['without the key', {}], ['with another key', { ALDINE_SECRETS_KEY: NEW }]]) {
    r = start(dir, 'touch', { ...env, ...lost });
    eq([r.status, r.name], [0, 'Renamed'], `${kind}, ${what}: the server starts and projects can be changed (${r.log.slice(-600)})`);
    eq([r.token, r.project], [null, null], `${kind}, ${what}: no sealed text is handed out as a token`);
    eq(r.lost, { login: 'ada' }, `${kind}, ${what}: the connection is still named`);
    check(/can no longer read .*GitHub.*ALDINE_SECRETS_KEY/.test(r.sync), `${kind}, ${what}: a sync says why (${r.sync})`);
    check(/can no longer read the saved Zotero key.*ALDINE_SECRETS_KEY/.test(r.search), `${kind}, ${what}: and so does Zotero (${r.search})`);
    eq([r.keys.unreadable, /WARNING: 8 stored keys .* cannot be read/.test(r.log)], [8, true], `${kind}, ${what}: the log and the server check count them`);
  }
  works(start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: KEY }), `${kind}: the right key is back, nothing was lost`);

  // ---- changed, and switched off ----
  works(start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: NEW, ALDINE_SECRETS_KEY_OLD: `${KEY}, ${'x'.repeat(40)}` }), `${kind}: a new key`);
  works(start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: NEW }), `${kind}: after one start the old one is not needed`);
  r = start(dir, 'read', { ...env, ALDINE_SECRETS_KEY_OLD: NEW });
  works(r, `${kind}: switched off`);
  works(start(dir, 'read', env), `${kind}: readable again without any setting`);

  r = start(dir, 'read', { ...env, ALDINE_SECRETS_KEY: 'too short' });
  check(r.status !== 0 && /ALDINE_SECRETS_KEY must be at least 32 characters/.test(r.log), `${kind}: a short key is refused at start`);
}

// ---- JSON files that a move to SQLite left behind ----
const moved = path.join(root, 'moved');
fs.mkdirSync(moved);
start(moved, 'fill', { ALDINE_DATASTORE: 'json' });
start(moved, 'read');
check(exposed(moved).includes('connections.json') && exposed(moved).includes('aldine.db'), 'after the move the old files still have the keys');
let m = start(moved, 'read', { ALDINE_SECRETS_KEY: KEY });
works(m, 'moved to SQLite');
eq(exposed(moved), [], 'the files left behind are encrypted too');
m = start(moved, 'read', { ALDINE_SECRETS_KEY: KEY });
check(!/changed after they were copied/.test(m.log), 'and do not count as changed since the move');
works(start(moved, 'read', { ALDINE_SECRETS_KEY: KEY, ALDINE_DATASTORE: 'json' }), 'going back to them works with the key');

// ---- a value belongs to its place ----
const { Vault } = await import('../src/db/vault.ts');
const v = new Vault({ ALDINE_SECRETS_KEY: KEY });
const s = v.seal('secret', 'a');
eq([v.open(s, 'a'), v.open(s, 'b') === s, v.seal('secret', 'a') === s, v.seal(s, 'a') === s], ['secret', true, false, true], 'it opens only there, never looks the same twice, and is not sealed twice');
const cut = s.slice(0, -2) + (s.endsWith('AA') ? 'BB' : 'AA');
eq([v.open(cut, 'a'), v.open('enc:v1:', 'a'), v.open('enc:v1:x:y:z', 'a')], [cut, 'enc:v1:', 'enc:v1:x:y:z'], 'a damaged one is handed on as it is');

fs.rmSync(root, { recursive: true, force: true });
console.log('stored-keys: ALL PASSED');
process.exit(0);
