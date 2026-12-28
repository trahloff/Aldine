/**
 * Moves a self-hosted Overleaf to this Aldine (docs/OVERLEAF_MOVE.md):
 *
 *   docker compose run --rm --no-deps -v /srv/overleaf-export:/overleaf:ro app \
 *     node dist/cli/overleaf-import.js plan --from /overleaf
 *
 * It reads a dump of Overleaf's database and its data folder, never a running
 * Overleaf. `plan` writes nothing, `move` moves and compares, `compare` only
 * compares again.
 */
import { ldapConfig } from '../ldap.js';
import { samlConfig } from '../saml.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

// Boot lines from the server modules go to stderr; stdout carries the result.
console.log = (...args: unknown[]) => console.error(...args);

const USAGE = `Usage: overleaf-import <plan | move | compare> --from <folder> [options]

  plan      Reads everything, changes nothing, and says what would move.
  move      Moves what is new since the last run, then compares both sides.
  compare   Compares both sides again.

  --from <folder>        Holds the dump (mongo.archive, mongo.archive.gz or dump/)
                         and Overleaf's data folder (data/ or overleaf/data/).
  --dump <path>          The dump, if it is elsewhere.
  --data <folder>        The data folder, if it is elsewhere.
  --db <name>            The database, if the dump holds several.
  --sign-in <how>        How new accounts sign in: sso (OIDC), saml, ldap, google,
                         github or password (each person sets one by a reset
                         link). Default: sso, saml or ldap, whichever is set up
                         here, else password.
  --project <id>         Only this Overleaf project. Can be repeated.
  --without <id>         Not this one. Can be repeated.
  --owner <email>        Only this person's projects. Can be repeated.
  --orphans-to <email>   Who gets projects whose owner has no usable account.
  --app-stopped          Aldine is stopped: new versions go into main even
                         where somebody opened the project.
  --history-lost         The files of Overleaf's history are lost: bring over
                         the current files alone.
  --work <folder>        For temporary files. Default: the system's.
  --report <folder>      plan: also write the full report there.
  --keep-free <MB>       Stop when the disk has less than this left. Default: 1000.
`;

const fail = (text: string, code = 1): never => { process.stderr.write(`${text}\n`); process.exit(code); };

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: 'string' }, dump: { type: 'string' }, data: { type: 'string' }, db: { type: 'string' }, 'sign-in': { type: 'string' },
      project: { type: 'string', multiple: true }, without: { type: 'string', multiple: true }, 'history-lost': { type: 'boolean' }, owner: { type: 'string', multiple: true }, 'orphans-to': { type: 'string' },
      'app-stopped': { type: 'boolean' }, work: { type: 'string' }, report: { type: 'string' }, 'keep-free': { type: 'string' }, help: { type: 'boolean', short: 'h' },
    },
  });
} catch (err) { fail(`${(err as Error).message}\n\n${USAGE}`, 2); }
const { values, positionals } = parsed!;
if (values.help) { process.stdout.write(USAGE); process.exit(0); }
const command = positionals[0];
if (positionals.length !== 1 || !['plan', 'move', 'compare'].includes(command)) fail(USAGE, 2);
const signOns = [process.env.OIDC_ISSUER?.trim() && 'sso', samlConfig() && 'saml', ldapConfig() && 'ldap'].filter(Boolean) as string[];
// An account belongs to one sign-on for good, so a guess between two would shut people out.
if (!values['sign-in'] && signOns.length > 1) fail(`This Aldine has several sign-ons. Say which one the new accounts belong to: --sign-in ${signOns.join(' or ')}.`, 2);
const signIn = values['sign-in'] ?? signOns[0] ?? 'password';
const PROVIDERS: Record<string, string> = { sso: 'oidc', saml: 'saml', ldap: 'ldap', google: 'google', github: 'github', password: '' };
if (!Object.hasOwn(PROVIDERS, signIn)) fail('--sign-in is sso, saml, ldap, google, github or password.', 2);
const reserve = Number(values['keep-free'] ?? 1000) * 1e6;
if (!Number.isFinite(reserve) || reserve < 0) fail('--keep-free is a number of megabytes.', 2);
for (const id of [...values.project ?? [], ...values.without ?? []]) if (!/^[0-9a-f]{24}$/.test(id)) fail(`“${id}” is not an Overleaf project id: 24 digits and letters a to f.`, 2);

const { findDataDir, findDump, OverleafSource, SourceError } = await import('../overleaf/source.js');
const { Dump } = await import('../overleaf/dump.js');
const dumpPath = values.dump ?? (values.from ? findDump(values.from) : null);
const dataDir = values.data ? findDataDir(values.data) : values.from ? findDataDir(values.from) : null;
if (!dumpPath) fail(values.from ? `There is no dump in ${values.from}: expected mongo.archive, mongo.archive.gz or a folder “dump”.` : `Name the folder with Overleaf's data: --from <folder>\n\n${USAGE}`, 2);
if (!dataDir) fail(`Overleaf's data folder was not found${values.from ? ` in ${values.from}` : ''}: a folder “data” with “history” in it. Name it with --data.`, 2);

const metaRoot = process.env.META_DIR;
// `docker compose exec` starts as root. What root writes, the server could not change.
if (process.getuid?.() === 0 && metaRoot && fs.existsSync(metaRoot)) {
  const { uid, gid } = fs.statSync(metaRoot);
  if (uid !== 0) { process.setgroups!([gid]); process.setgid!(gid); process.setuid!(uid); }
}
process.umask(0o002);

const work = fs.mkdtempSync(path.join(values.work ?? os.tmpdir(), 'overleaf-import-'));
const say = (s: string) => process.stderr.write(`${s}\n`);
const ago = (from: number) => (Date.now() - from) / 1000;
const duration = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : s < 5400 ? `${Math.round(s / 60)} minutes` : `${(s / 3600).toFixed(1)} hours`);
const size = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} kB` : n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(1)} GB`);

let exitCode = 0;
let cleanup: () => Promise<void> | void = () => {};
let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { if (stopping) process.exit(130); stopping = true; say('Stopping after this project. Press again to stop at once.'); });

try {
  if (command === 'plan') {
    if (!process.env.META_DIR) say('META_DIR is not set, so accounts that are in Aldine already are not looked up.');
    // The server's own modules make their folders when they load.
    for (const [k, d] of [['DATA_DIR', 'data'], ['META_DIR', 'meta'], ['CACHE_DIR', 'cache']]) process.env[k] = path.join(work, d);
  }
  const { datastoreKind } = await import('../db/index.js');
  const kind = datastoreKind();
  if (command === 'move' && !['1', 'true', 'yes', 'on'].includes((process.env.AUTH_ENABLED ?? '').trim().toLowerCase())) {
    throw new SourceError('This Aldine runs without accounts: everybody who reaches it could open every project. Set AUTH_ENABLED=1 first.');
  }
  if (command === 'move' && kind === 'json' && !values['app-stopped']) {
    throw new SourceError('ALDINE_DATASTORE=json: a running server would overwrite what is moved. Stop it, then add --app-stopped.');
  }
  say('Reading the dump …');
  const began = Date.now();
  const source = new OverleafSource(await Dump.open(dumpPath!, work, values.db), dataDir);
  const owners = new Set((values.owner ?? []).map((e) => e.trim().toLowerCase()));
  for (const e of owners) if (![...source.users.values()].some((u) => u.email === e)) throw new SourceError(`Overleaf has no account with the address ${e}.`);
  const missing = (values.project ?? []).filter((id) => !source.projectIds().includes(id));
  if (missing.length) throw new SourceError(`Overleaf has no project ${missing.join(', ')}.`);
  const some = !!(values.project?.length || owners.size);
  const chosen = source.projectIds().filter((id) => !values.without?.includes(id)).filter((id) => !some || values.project?.includes(id) || owners.has(source.users.get(String(source.project(id).owner_ref))?.email ?? ''));
  say(`${[...source.users.values()].filter((u) => !u.deleted).length} accounts, ${chosen.length} projects to look at.`);
  const run = await import('../overleaf/run.js');
  const ctx = {
    source, chosen, some, historyLost: !!values['history-lost'], signIn: signIn === 'password' ? 'password' as const : 'sso' as const, provider: PROVIDERS[signIn],
    report: values.report, orphansTo: values['orphans-to']?.trim().toLowerCase(), stopped: !!values['app-stopped'],
    reserve, work, say, stopping: () => stopping, began, ago, duration, size,
  };
  if (command === 'plan') exitCode = await run.plan(ctx, kind, metaRoot ?? null);
  else {
    const { initDb, closeDb } = await import('../db/index.js');
    cleanup = closeDb;
    await initDb();
    exitCode = await run.move(ctx, command === 'compare');
  }
  source.dump.close();
} catch (err) {
  const { Stop } = await import('../overleaf/errors.js');
  if (err instanceof SourceError || err instanceof Stop) say(err.message); else say((err as Error).stack ?? String(err));
  if ((err as NodeJS.ErrnoException)?.code === 'EACCES') say('The importer runs as the user aldine (uid 10001) and has to read the dump and Overleaf\'s data folder. Without opening them to everybody on this server: setfacl -R -m u:10001:rX <folder>');
  exitCode = 1;
} finally {
  await cleanup();
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(exitCode);
