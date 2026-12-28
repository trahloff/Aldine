/**
 * The way back from Aldine to Overleaf (docs/OVERLEAF_MOVE.md): the current
 * files of every project as a ZIP that Overleaf's “Upload project” takes.
 *
 *   docker compose run --rm --no-deps -v /srv/overleaf-back:/out app \
 *     node dist/cli/overleaf-export.js --to /out
 *
 * It changes nothing in Aldine.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

// Boot lines from the server modules go to stderr; stdout carries the result.
console.log = (...args: unknown[]) => console.error(...args);

const USAGE = `Usage: overleaf-export --to <folder> [options]

Writes each project as a ZIP for Overleaf's “Upload project”, and lists of what
a ZIP cannot carry. Changes nothing in Aldine.

  --to <folder>       A new folder for this run is made in it.
  --owner <email>     Only this person's projects. Can be repeated.
  --project <id>      Only this project, by its id in Aldine. Can be repeated.
`;
const fail = (text: string, code = 2): never => { process.stderr.write(`${text}\n`); process.exit(code); };

let values;
try {
  ({ values } = parseArgs({ options: { to: { type: 'string' }, owner: { type: 'string', multiple: true }, project: { type: 'string', multiple: true }, help: { type: 'boolean', short: 'h' } } }));
} catch (err) { fail(`${(err as Error).message}\n\n${USAGE}`); }
if (values!.help) { process.stdout.write(USAGE); process.exit(0); }
if (!values!.to) fail(USAGE);
const to = path.join(values!.to!, `overleaf-back-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}`);
const metaRoot = process.env.META_DIR;
if (!metaRoot || !process.env.DATA_DIR) fail('Run this in Aldine\'s container, or set DATA_DIR and META_DIR as the server has them.');
// `docker compose exec` starts as root. The server's own user may read all it needs.
if (process.getuid?.() === 0 && fs.existsSync(metaRoot!)) {
  const { uid, gid } = fs.statSync(metaRoot!);
  if (uid !== 0) { process.setgroups!([gid]); process.setgid!(gid); process.setuid!(uid); }
}
process.umask(0o077);

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => { if (stopping) process.exit(130); stopping = true; });
const say = (s: string) => process.stderr.write(`${s}\n`);
let code = 0;
try {
  fs.mkdirSync(to, { recursive: true });
  const { initDb, closeDb } = await import('../db/index.js');
  await initDb();
  try {
    const { back } = await import('../overleaf/back.js');
    const r = await back({ to, owners: new Set((values!.owner ?? []).map((e) => e.trim().toLowerCase())), projects: new Set(values!.project ?? []), metaRoot, say, stopping: () => stopping });
    process.stdout.write([
      `${r.projects} ${r.projects === 1 ? 'project' : 'projects'}, ${(r.bytes / 1e6).toFixed(1)} MB, in ${to}`,
      `${r.changed} changed or made in Aldine, in “changed”, by owner. Upload these.`,
      ...(r.projects > r.changed ? [`${r.projects - r.changed} as they came from Overleaf, in “unchanged”. That Overleaf still has them.`] : []),
      ...(r.failed ? [`${r.failed} not exported: see projects.csv.`] : []),
      'projects.csv says what to set by hand, stays-behind.csv what does not go back, comments.csv has the comments.',
      ...(r.stopped ? ['Stopped early: the rest is missing.'] : []), ''].join('\n'));
    code = r.stopped ? 4 : r.failed ? 3 : 0;
  } finally { await closeDb(); }
} catch (err) {
  say((err as NodeJS.ErrnoException).code === 'EACCES' ? `${(err as Error).message}\nThe export runs as the user aldine (uid 10001). Let it write there: chown 10001 <folder>` : (err as Error).stack ?? String(err));
  code = 1;
}
process.exit(code);
