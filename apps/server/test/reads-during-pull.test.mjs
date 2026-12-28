/**
 * What is read while a pull replaces the files is one version, never a part of
 * each: every route that reads the project's files answers from before the
 * pull or from after it, wherever in the request the pull begins. The pull is
 * stood in for by what it does: the repository's lock, a rewrite begun, and
 * files written in two steps. It begins at the n-th read of the project's
 * record, which is where a request waits for the database.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-reads-during-pull-')));
Object.assign(process.env, { DATA_DIR: path.join(tmp, 'data'), META_DIR: path.join(tmp, 'meta'), CACHE_DIR: path.join(tmp, 'cache'), RL_REFCHECK_BURST: '1000', RL_PRESUBMISSION_BURST: '1000', RL_SEARCH_BURST: '1000' });
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_PUBLIC_URL', 'ALDINE_REFERENCE_CHECK']) delete process.env[k];

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const collab = await import('../src/collab.ts');
const { beginRewrite } = await import('../src/rewriting.ts');
const { unzip } = await import('../src/unzip.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const version = (word, n, own) => {
  const plot = `${word} plot\n`.repeat(50);
  return {
    'main.tex': `\\documentclass{article}\n\\begin{document}\n${`${word} words `.repeat(n)}\\label{sec:${word}}\\cite{${word}9,${Array.from({ length: n - 2 }, (_, i) => `${word}${i}`)}}\n\\textcolor{white}{${word} hidden}\n\\bibliography{refs}\n\\end{document}\n`,
    'refs.bib': Array.from({ length: n }, (_, i) => `@article{${word}${i},\n  title = {${word} title ${i}},\n  author = {Doe, Jane},\n  year = {2001},\n}\n`).join('\n'),
    'plot.pdf': plot,
    'RESULTS.md': `| Output | Output SHA-256 | Made by |\n|---|---|---|\n| \`plot.pdf\` | \`${sha(plot)}\` | plot.py |\n`,
    [`${own}.tex`]: `Only ${word}.\n`,
  };
};
const OLD = version('old', 3, 'gone'), NEW = version('new', 5, 'added');

const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Pulled' } })).json();
const at = (f) => path.join(store.repoDir(id), f);
const put = async (v) => {
  for (const f of Object.keys({ ...OLD, ...NEW })) if (v[f] === undefined) fs.rmSync(at(f), { force: true }); else fs.writeFileSync(at(f), v[f]);
  await gitops.commitAll(id, 'main', 'as it was');
  collab.markTreeChanged(id, 'main');
};
/** The files half replaced, for `ms`. */
const pull = (ms) => gitops.withRepoLock(id, async () => {
  const finish = beginRewrite(id, 'main');
  for (const f of Object.keys(OLD)) if (NEW[f] === undefined) fs.rmSync(at(f));
  for (const [f, text] of Object.entries(NEW)) fs.writeFileSync(at(f), text.slice(0, text.length / 2));
  await sleep(ms);
  for (const [f, text] of Object.entries(NEW)) fs.writeFileSync(at(f), text);
  collab.markTreeChanged(id, 'main');
  finish();
});

/** `ask`s with a pull that begins at the `n`-th read of the project's record; `began` is false when there are fewer. */
async function during(n, ask, ms) {
  const { readMeta } = db();
  let reads = 0, pulling = null;
  db().readMeta = async (...a) => { const meta = await readMeta.apply(db(), a); if (++reads === n) { pulling = pull(ms); } if (pulling) await sleep(5); return meta; };
  try { return { answer: await ask(), began: !!pulling }; } finally { db().readMeta = readMeta; await pulling; }
}

const get = async (tail) => { const r = await app.inject({ method: 'GET', url: `/api/projects/${id}/${tail}` }); return { status: r.statusCode, body: r }; };
const json = (tail, pick = (x) => x) => async () => { const { status, body } = await get(tail); return JSON.stringify([status, status === 200 ? pick(body.json()) : body.payload]); };
const text = (tail) => async () => { const { status, body } = await get(tail); return JSON.stringify([status, status === 200 ? body.payload : '']); };
const zip = async () => { const { status, body } = await get('archive?branch=main'); return JSON.stringify([status, Object.entries(unzip(body.rawPayload)).map(([k, v]) => [k.split('/').pop(), v.toString()]).filter(([k]) => k in OLD || k in NEW).sort()]); };
const findings = ({ result }) => { const { at, by, startedAt, finishedAt, ...rest } = result; return rest; };
const run = async () => {
  // the local checks alone: nothing goes out
  await app.inject({ method: 'POST', url: `/api/projects/${id}/references/check/consent`, payload: { off: true } });
  const started = await app.inject({ method: 'POST', url: `/api/projects/${id}/references/check`, payload: { branch: 'main' } });
  eq(started.statusCode, 202, 'the check starts');
  for (;;) { const r = (await get('references/check?branch=main')).body.json(); if (!r.running) return JSON.stringify(findings(r)); await sleep(10); }
};
const manual = (on) => store.updateMeta(id, (m) => ({ ...m, manualCommits: on }));

const routes = {
  file: text('file?branch=main&path=main.tex'),
  'a file the pull removes': text('file?branch=main&path=gone.tex'),
  'the file list': json('files?branch=main', (x) => x.files.map((f) => [f.path, f.size])),
  'the list of names': json('files?branch=main&names=1', (x) => x.files.map((f) => f.path)),
  'word count': json('wordcount?branch=main'),
  labels: json('labels?branch=main'),
  bibliography: json('bib?branch=main'),
  search: json('search?branch=main&q=title', (x) => [x.total, x.files]),
  'memory and results warnings': json('memory/warnings?branch=main'),
  'reference check': json('references/check?branch=main', (x) => x.pending),
  'a reference check that runs': run,
  'check before submission': json('presubmission?branch=main', (x) => x.items ?? x),
  ZIP: zip,
  'ZIP, manual commits': zip,
};
let begun = 0;
for (const [name, ask] of Object.entries(routes)) {
  await manual(name.includes('manual'));
  await put(NEW); const after = await ask();
  await put(OLD); const before = await ask();
  // no warnings in either version: a mix has a checksum that does not match
  check(before !== after || name.includes('warnings'), `${name}: the two versions answer differently`);
  for (let n = 1; n <= 12; n++) {
    await put(OLD);
    const { answer, began } = await during(n, ask, name.includes('ZIP') ? 400 : 60); // git takes its time to get to the files
    if (!began) break;
    begun++;
    check(answer === before || answer === after, `${name}, a pull at read ${n}: a mix of two versions: ${answer.slice(0, 700)}`);
  }
}
check(begun > Object.keys(routes).length, `the pulls came in between (${begun})`);

// a ZIP begun before the pull, which then waits for it
await put(OLD);
fs.writeFileSync(at('main.tex'), `${OLD['main.tex']}% not committed\n`);
const [early] = await Promise.all([zip(), sleep(15).then(() => pull(400))]);
check(early.includes('% not committed') ? early.includes('gone.tex') && !early.includes('added.tex') : !early.includes('gone.tex'), 'a ZIP begun first is of one version too');
eq((await manual(false)).manualCommits, false, 'and that was with manual commits');

console.log(`reads-during-pull: all assertions passed (${begun} pulls in between)`);
await app.close();
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(0);
