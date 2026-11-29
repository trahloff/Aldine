/**
 * Reference check on a real project repository (refcheck-run.ts): only the
 * .bib files the paper loads, the local checks, who added a flagged entry
 * (a person, or "Assistant (for Ada)"), "verified by hand" committed as the
 * person and counted, an assistant-written mark ignored, an edited entry
 * voiding its mark, and "Replace with the matched record" as a suggestion
 * that leaves the .bib alone.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

process.on('unhandledRejection', (e) => { console.error(e); process.exit(1); });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-refcheck-'));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.CROSSREF_API_BASE = 'http://cr.test';
process.env.OPENALEX_API_BASE = 'http://oa.test';
process.env.DBLP_API_BASE = 'http://db.test';
delete process.env.AUTH_ENABLED;
delete process.env.DATABASE_URL;
delete process.env.REDIS_URL;
delete process.env.ALDINE_REFERENCE_CHECK;

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const comments = await import('../src/comments.ts');
const run = await import('../src/refcheck-run.ts');
const { Lookups, clearLookupCache } = await import('../src/refcheck-lookup.ts');
const { VERIFIED_FILE } = await import('../src/refcheck.ts');

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fakeFetch = async (url) => {
  const u = String(url);
  if (u.startsWith('http://cr.test/works/10.1000%2Freal')) return json({ message: { DOI: '10.1000/real', title: ['A Real Paper'], author: [{ family: 'Real', given: 'Rita' }], issued: { 'date-parts': [[2020]] }, 'container-title': ['Real Journal'], type: 'journal-article' } });
  if (u.startsWith('http://cr.test/works/')) return json({}, 404);
  if (u.startsWith('http://oa.test/works/doi:')) return json({}, 404);
  if (u.startsWith('http://cr.test/works?')) return json({ message: { items: [] } });
  if (u.startsWith('http://oa.test/works?')) return json({ results: [] });
  throw new TypeError('fetch failed');
};
const lookups = () => new Lookups(100, { fetch: fakeFetch, sleep: async () => {} });

const p = await store.createProject('Refcheck', {});
const id = p.id;
const meta = await store.readMeta(id);
const root = meta.rootFile || 'main.tex';

store.writeFile(id, 'main', root, String.raw`\documentclass{article}
\usepackage{biblatex}
\addbibresource{refs.bib}
\begin{document}
\cite{real2020} \parencite{wrongauthor} \textcite{nowhere} \cite{web}
\autocite{dup1,dup2}
\end{document}
`);
store.writeFile(id, 'main', 'refs.bib', `@article{real2020,
  author = {Real, Rita},
  title = {A Real Paper},
  journaltitle = {Real Journal},
  date = {2020},
  doi = {10.1000/real},
}

@online{web,
  title = {Some web page},
  url = {https://example.org},
}

@article{dup1, title = {Duplicated Title of a Paper}, author = {A, B}}
@article{dup2, title = {Duplicated title of a paper.}, author = {A, B}}
@article{lonely, title = {Never cited}, author = {C, D}}
`);
store.writeFile(id, 'main', 'zotero-export.bib', '@article{other, title = {Not loaded}}\n');
await gitops.commitAll(id, 'main', 'Ada writes the paper', { name: 'Ada Lovelace', email: 'ada@example.org' });

// an assistant adds an entry, on Ada's token
await gitops.withRepoLock(id, async () => {
  const before = store.readFile(id, 'main', 'refs.bib');
  const after = before.toString('utf8') + `\n@article{wrongauthor,\n  author = {Smith, John},\n  title = {A Real Paper},\n  doi = {10.1000/real},\n  date = {2020},\n}\n`;
  store.writeFile(id, 'main', 'refs.bib', after);
  await gitops.commitWriteHeld(id, 'main', [{ path: 'refs.bib', before, after }], gitops.agentCommitMessage('Add reference wrongauthor', 'Ada Lovelace', 'Claude Code'), gitops.AGENT_COMMIT_AUTHOR);
});

// ---- consent count before a run ----
let v = await run.checkView(id, 'main');
eq(v.result, null, 'no result before the first run');
eq(v.pending, 4, 'four entries would be sent: the cited ones that can be checked (@online without id cannot)');
check(v.enabled && !v.project.consented && !v.project.off, 'lookups on, nobody consented yet');

// ---- local-only run ----
clearLookupCache();
check(run.startCheck(id, 'main', 'Ada Lovelace', false).started, 'a local-only run starts');
await run.idle();
v = await run.checkView(id, 'main');
eq(v.result.lookups.state, 'off', 'a local-only run says so');
eq(v.result.files, { loaded: ['refs.bib'], notLoaded: ['zotero-export.bib'], missing: [] }, 'only the loaded .bib is checked; the other is listed as not loaded');
eq(v.result.missingKeys.map((m) => m.key), ['nowhere'], 'a cited key with no entry');
eq(v.result.duplicates.map((d) => [d.reason, d.keys]), [['same DOI', ['real2020', 'wrongauthor']], ['near-identical title', ['dup1', 'dup2']]], 'same DOI, near-identical titles');
eq(v.result.uncited.map((u) => u.key), ['lonely'], 'an entry nobody cites');
eq(v.result.counts.cannotCheck, 1, '@online without identifier counts as cannot be checked');
eq(v.result.flags, [], 'without lookups nothing is flagged');

// ---- run with lookups ----
clearLookupCache();
check(run.startCheck(id, 'main', 'Ada Lovelace', true, { lookups: lookups() }).started, 'a run with lookups starts');
check(!run.startCheck(id, 'main', 'Ada Lovelace', true).started, 'a second run of the same branch is refused while one runs');
await run.idle();
v = await run.checkView(id, 'main');
eq(v.result.lookups.state, 'done', 'all lookups answered');
const byKey = Object.fromEntries(v.result.flags.map((f) => [f.key, f]));
eq(Object.keys(byKey).sort(), ['dup1', 'dup2', 'wrongauthor'], 'flagged: the author mismatch and the two title-only entries nobody indexes');
eq(byKey.wrongauthor.cls, 'author mismatch', 'author mismatch');
eq(byKey.wrongauthor.addedBy, 'Assistant (for Ada Lovelace)', 'an entry an assistant added names the assistant and its person');
eq(byKey.dup1.addedBy, 'Ada Lovelace', 'a person\'s entry names the person');
eq(byKey.dup1.cls, 'not found', 'a title no index has is not found');
eq(byKey.wrongauthor.match.source, 'Crossref', 'the matched record');
eq(v.result.counts.ok, 1, 'the real paper is ok');

// ---- replace with the matched record: a suggestion, the .bib untouched ----
const bibBefore = store.readFile(id, 'main', 'refs.bib').toString('utf8');
const c = await run.suggestReplacement(id, 'main', 'wrongauthor', { name: 'Ada Lovelace' });
check(c.suggestion.includes('{Real, Rita}') && c.suggestion.startsWith('@article{wrongauthor,'), 'the suggestion carries the record\'s author under the same key');
eq(c.anchor.quote, bibBefore.slice(bibBefore.indexOf('@article{wrongauthor'), bibBefore.trimEnd().length), 'anchored on the whole entry');
eq(store.readFile(id, 'main', 'refs.bib').toString('utf8'), bibBefore, 'the .bib is not rewritten');
eq((await comments.listComments(id, 'main')).length, 1, 'the suggestion is a review comment');

// ---- verified by hand: committed as the person with an attestation, counted (without sign-in the attester is "Someone") ----
const mark = await run.markVerified(id, 'main', 'dup1', { name: 'Ada Lovelace', email: 'ada@example.org' }, 'anonymous');
check(mark.commit, 'the mark is committed');
const last = (await gitops.log(id, 'main', 1))[0];
eq([last.author, last.message], ['Ada Lovelace', 'Mark dup1 as verified by hand'], 'as the person');
v = await run.checkView(id, 'main');
eq(v.result.verified.map((x) => [x.key, x.person]), [['dup1', 'Someone']], 'the mark counts, under the attester');
check(/Aldine-Attested-by: anonymous [0-9a-f]{8} [0-9a-f]{64}/.test((await gitops.commitDetails(id, [mark.commit])).get(mark.commit)?.message ?? ''), 'its commit carries the attestation');
check(!v.result.flags.some((f) => f.key === 'dup1'), 'and the flag is gone from the list');
eq(store.readFile(id, 'main', 'refs.bib').toString('utf8'), bibBefore, 'marking does not touch the .bib');

// ---- an assistant writing a mark: ignored, and a person's mark after it does not adopt it ----
const dup2Hash = v.result.flags.find((f) => f.key === 'dup2').hash;
const assistantLine = `dup2\t${dup2Hash}\tAda Lovelace\t2026-11-29`;
await gitops.withRepoLock(id, async () => {
  const before = store.readFile(id, 'main', VERIFIED_FILE);
  // no final newline: a rewrite of the file that adds one would move this line's blame to the next writer
  const after = before.toString('utf8') + assistantLine;
  store.writeFile(id, 'main', VERIFIED_FILE, after);
  await gitops.commitWriteHeld(id, 'main', [{ path: VERIFIED_FILE, before, after }], gitops.agentCommitMessage('Mark dup2', 'Ada Lovelace'), gitops.AGENT_COMMIT_AUTHOR);
});
v = await run.checkView(id, 'main');
check(v.result.flags.some((f) => f.key === 'dup2'), 'a mark an assistant committed does not count');
await run.markVerified(id, 'main', 'real2020', { name: 'Ada Lovelace', email: 'ada@example.org' }, 'anonymous');
const marksText = store.readFile(id, 'main', VERIFIED_FILE).toString('utf8');
check(marksText.endsWith(assistantLine), 'the assistant\'s line keeps its bytes, missing newline included');
v = await run.checkView(id, 'main');
check(v.result.flags.some((f) => f.key === 'dup2'), 'after the person\'s own mark, the assistant\'s line still does not count');
eq(v.result.verified.map((x) => x.key), ['dup1'], 'only the person\'s mark counts');

// ---- a line a person committed without the route (no attestation) does not count ----
await gitops.withRepoLock(id, async () => {
  const before = store.readFile(id, 'main', VERIFIED_FILE);
  const after = before.toString('utf8').replace(assistantLine, `dup2\t${dup2Hash}\tBob Builder\t2026-11-29`);
  store.writeFile(id, 'main', VERIFIED_FILE, after);
  await gitops.commitWriteHeld(id, 'main', [{ path: VERIFIED_FILE, before, after }], 'Ada writes a line for Bob', { name: 'Ada Lovelace', email: 'ada@example.org' });
});
v = await run.checkView(id, 'main');
check(v.result.flags.some((f) => f.key === 'dup2'), 'a plain commit vouches for nothing, in anyone\'s name');

// ---- editing the entry voids its mark ----
store.writeFile(id, 'main', 'refs.bib', store.readFile(id, 'main', 'refs.bib').toString('utf8').replace('@article{dup1, title = {Duplicated Title of a Paper}', '@article{dup1, title = {Duplicated Title of a Paper, Edited}'));
await gitops.commitAll(id, 'main', 'edit', 'Ada Lovelace');
v = await run.checkView(id, 'main');
eq(v.result.verified, [], 'the edited entry\'s mark no longer counts');
check(v.result.flags.find((f) => f.key === 'dup1').changed, 'and its flag says the entry changed since the run');
let threw = null;
try { await run.suggestReplacement(id, 'main', 'dup1', { name: 'Ada' }); } catch (err) { threw = err; }
check(threw && threw.status === 404, 'no suggestion without a matched record');

// ---- the instance switch: local checks only, one clear message ----
process.env.ALDINE_REFERENCE_CHECK = 'off';
check(!run.lookupsEnabled(), 'ALDINE_REFERENCE_CHECK=off');
run.startCheck(id, 'main', 'Ada Lovelace', true, { lookups: lookups() });
await run.idle();
v = await run.checkView(id, 'main');
eq(v.result.lookups.state, 'off', 'switched off on the server');
check(/switched off on this server/.test(v.result.lookups.message), 'with one clear message');
eq(v.result.missingKeys.map((m) => m.key), ['nowhere'], 'the local checks still ran');
delete process.env.ALDINE_REFERENCE_CHECK;

// ---- indexes unreachable: fails fast ----
clearLookupCache();
let calls = 0;
run.startCheck(id, 'main', 'Ada Lovelace', true, { lookups: new Lookups(100, { fetch: async () => { calls++; throw new TypeError('fetch failed'); }, sleep: async () => {} }) });
await run.idle();
v = await run.checkView(id, 'main');
eq(v.result.lookups.state, 'failed', 'unreachable indexes');
check(/could not be reached/.test(v.result.lookups.message), 'say so');
eq(calls, 2, 'after Crossref and OpenAlex failed once each, nothing else is asked');

// ---- purge removes the stored results (checked on a run left from before) ----
check(fs.existsSync(path.join(tmp, 'meta', 'refcheck', id)), 'a stored result exists');

// ---- record links: web addresses only ----
eq(run.matchView({ source: 'DBLP', url: 'javascript:alert(1)', title: 'T', authors: [], years: [], venues: [] }).url, '', 'a non-web link is dropped');
eq(run.matchView({ source: 'DBLP', url: 'https://dblp.org/rec/x', title: 'T', authors: [], years: [], venues: [] }).url, 'https://dblp.org/rec/x', 'a web link stays');

// ---- an entry too long to anchor a suggestion on gets no replacement, and says why ----
const longEntry = `@article{longone,\n  author = {Smith, John},\n  title = {A Real Paper},\n  doi = {10.1000/real},\n  date = {2020},\n  abstract = {${'words '.repeat(500)}},\n}\n`;
store.writeFile(id, 'main', 'refs.bib', store.readFile(id, 'main', 'refs.bib').toString('utf8') + longEntry);
store.writeFile(id, 'main', root, store.readFile(id, 'main', root).toString('utf8').replace('\\cite{web}', '\\cite{web,longone}'));
await gitops.commitAll(id, 'main', 'long', 'Ada Lovelace');
clearLookupCache();
run.startCheck(id, 'main', 'Ada Lovelace', true, { lookups: lookups() });
await run.idle();
v = await run.checkView(id, 'main');
const longFlag = v.result.flags.find((f) => f.key === 'longone');
eq([longFlag.cls, longFlag.replacement], ['author mismatch', null], 'flagged, but no replacement');
check(/too long for a review suggestion/.test(longFlag.replacementNote), 'and the panel can say why');

// ---- one run per project and per person; the time limit; a purged project stores nothing ----
await gitops.createBranch(id, 'draft', 'main');
const other = await store.createProject('Other', {});
let release;
const held = new Promise((r) => { release = r; });
const slow = new Lookups(100, { fetch: async (url) => { await held; return fakeFetch(url); }, sleep: async () => {} });
clearLookupCache();
check(run.startCheck(id, 'main', 'Ada Lovelace', true, { lookups: slow, person: 'ada' }).started, 'a run starts');
eq(run.startCheck(id, 'draft', 'Ada Lovelace', true, { person: 'bob' }), { started: false, reason: 'project' }, 'another branch of the same project waits');
eq(run.startCheck(other.id, 'main', 'Ada Lovelace', true, { person: 'ada' }), { started: false, reason: 'person' }, 'the same person\'s check of another project waits');
await store.deleteProject(id);
release();
await run.idle();
check(!fs.existsSync(path.join(tmp, 'meta', 'refcheck', id)), 'a run that outlived its project stores nothing');

process.env.ALDINE_REFERENCE_CHECK_MAX_MINUTES = '0.05';
store.writeFile(other.id, 'main', 'main.tex', '\\documentclass{article}\\addbibresource{r.bib}\\begin{document}\\cite{a,b,c}\\end{document}\n');
store.writeFile(other.id, 'main', 'r.bib', '@article{a, title = {A real paper}, doi = {10.1000/real}}\n@article{b, title = {B}, doi = {10.1000/b9}}\n@article{c, title = {C}, doi = {10.1000/c9}}\n');
await gitops.commitAll(other.id, 'main', 'seed', 'Ada Lovelace');
clearLookupCache();
const sleepy = new Lookups(100, { fetch: async (url) => { await new Promise((r) => setTimeout(r, 3200)); return fakeFetch(url); }, sleep: async () => {} });
run.startCheck(other.id, 'main', 'Ada Lovelace', true, { lookups: sleepy });
await run.idle();
v = await run.checkView(other.id, 'main');
eq(v.result.lookups.state, 'partial', 'the run stopped at its time limit');
check(/minute limit/.test(v.result.lookups.message) && v.result.counts.notChecked >= 1, `the rest is not checked (${v.result.lookups.message})`);
delete process.env.ALDINE_REFERENCE_CHECK_MAX_MINUTES;
await store.deleteProject(other.id);

console.log('refcheck run: ALL PASSED');
process.exit(0);
