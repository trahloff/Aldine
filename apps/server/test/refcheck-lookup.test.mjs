/**
 * Reference check lookups (refcheck-lookup.ts) against a fake fetch: the
 * order of R13.4, backoff on 429 with Retry-After, a busy or unreachable
 * service failing fast, the cache, and Crossref's polite pool address
 * going to Crossref only.
 */
import { check, eq } from './assert.mjs';

process.env.CROSSREF_API_BASE = 'http://cr.test';
process.env.ARXIV_API_BASE = 'http://ax.test';
process.env.OPENALEX_API_BASE = 'http://oa.test';
process.env.DBLP_API_BASE = 'http://db.test';
process.env.DOI_API_BASE = 'http://doi.test';
process.env.ALDINE_CROSSREF_MAILTO = 'admin@example.org';

const L = await import('../src/refcheck-lookup.ts');
const rc = await import('../src/refcheck.ts');

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const crossrefWork = (o = {}) => ({ message: { DOI: '10.1000/real', title: ['Attention Is All You Need'], author: [{ family: 'Vaswani', given: 'Ashish' }], issued: { 'date-parts': [[2017]] }, 'container-title': ['NeurIPS'], type: 'proceedings-article', ...o } });

/** A fake fetch: `routes` maps a URL prefix to a handler; every request is logged. */
function fake(routes) {
  const log = [];
  const f = async (url, init) => {
    log.push({ url: String(url), ua: init?.headers?.['user-agent'] });
    for (const [prefix, h] of Object.entries(routes)) if (String(url).startsWith(prefix)) return h(String(url), log.length);
    throw new TypeError('fetch failed');
  };
  return { f, log };
}
let clock = 0;
const slept = [];
const deps = (f) => ({ fetch: f, now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } });
const view = (src) => { const { entries } = rc.parseBibliography(src, 'r.bib'); rc.inheritFields(entries); return rc.entryView(entries[0]); };

// ---- DOI: Crossref first, structured JSON; mailto to Crossref only ----
{
  L.clearLookupCache();
  const { f, log } = fake({ 'http://cr.test/works/': () => json(crossrefWork()) });
  const lk = new L.Lookups(100, deps(f));
  const out = await L.checkEntry(view('@inproceedings{v, author = {Vaswani, A.}, title = {Attention is all you need}, year = {2017}, booktitle = {NeurIPS}, doi = {10.1000/REAL}}'), lk);
  eq(out.cls, 'ok', 'a DOI that resolves to the same paper is ok');
  eq(out.trail, [{ service: 'Crossref', by: 'DOI', outcome: 'found' }], 'the trail says how it was found');
  check(log[0].url === 'http://cr.test/works/10.1000%2Freal?mailto=admin%40example.org', 'Crossref gets the DOI and the polite-pool address');
  check(log[0].ua.includes('mailto:admin@example.org'), 'and the address in its User-Agent');
}

// ---- a DOI Crossref does not have: OpenAlex next; neither: not found ----
{
  L.clearLookupCache();
  const { f, log } = fake({ 'http://cr.test/': () => json({}, 404), 'http://oa.test/works/doi:': () => json({}, 404), 'http://doi.test/ra/': () => json([{ DOI: '10.9999/nope', status: 'DOI does not exist' }]) });
  const out = await L.checkEntry(view('@article{x, author = {Doe, J.}, title = {A Fabricated Paper}, doi = {10.9999/nope}}'), new L.Lookups(100, deps(f)));
  eq(out.cls, 'not found', 'a DOI registered nowhere is not found');
  eq(out.trail.map((t) => `${t.service}:${t.outcome}`), ['Crossref:not registered', 'OpenAlex:not registered', 'doi.org:not registered'], 'Crossref, then OpenAlex, then doi.org');
  check(log.some((l) => l.url === 'http://doi.test/ra/10.9999%2Fnope'), 'doi.org is asked which agency registered it');
  check(!log.some((l) => l.url.startsWith('http://oa.test') && l.url.includes('mailto')), 'the Crossref address never goes to OpenAlex');
  check(log.every((l) => l.url.startsWith('http://cr.test') || !(l.ua ?? '').includes('mailto')), 'nor in a User-Agent to anyone else');
}

// ---- old-style arXiv id ----
{
  L.clearLookupCache();
  const feed = '<feed><entry><id>http://arxiv.org/abs/hep-th/9901001v1</id><title>Old Style Paper</title><published>1999-01-01T00:00:00Z</published><author><name>Ann Lee</name></author></entry></feed>';
  const { f, log } = fake({ 'http://ax.test/api/query': () => new Response(feed, { status: 200 }) });
  const out = await L.checkEntry(view('@misc{o, author = {Lee, Ann}, title = {Old style paper}, year = {1999}, eprint = {hep-th/9901001}, archiveprefix = {arXiv}}'), new L.Lookups(100, deps(f)));
  eq(out.cls, 'ok', 'an old-style arXiv id resolves');
  check(log[0].url.includes('id_list=hep-th%2F9901001'), 'arXiv is asked for that id');
  L.clearLookupCache();
  const empty = fake({ 'http://ax.test/api/query': () => new Response('<feed></feed>', { status: 200 }) });
  eq((await L.checkEntry(view('@misc{o, title = {X}, eprint = {2401.99999}}'), new L.Lookups(100, deps(empty.f)))).cls, 'not found', 'an arXiv id arXiv does not have is not found');
}

// ---- no identifier: Crossref search, OpenAlex, then DBLP for CS ----
{
  L.clearLookupCache();
  const { f, log } = fake({
    'http://cr.test/works?': () => json({ message: { items: [{ title: ['Unrelated'], author: [{ family: 'X' }] }] } }),
    'http://oa.test/works?': () => json({ results: [] }),
    'http://db.test/search/publ/api': () => json({ result: { hits: { hit: { info: { title: 'Graph Neural Nets for Things.', authors: { author: [{ text: 'Kim Park 0001' }] }, venue: 'ICML', year: '2020', url: 'https://dblp.org/rec/x' } } } } }),
  });
  const out = await L.checkEntry(view('@inproceedings{g, author = {Park, Kim}, title = {Graph neural nets for things}, booktitle = {Proc. ICML}, year = {2020}}'), new L.Lookups(100, deps(f)));
  eq(out.trail.map((t) => `${t.service}:${t.outcome}`), ['Crossref:no match', 'OpenAlex:no match', 'DBLP:found'], 'search order');
  eq(out.cls, 'ok', 'DBLP found it');
  check(log[0].url.includes('query.bibliographic=Graph%20neural%20nets%20for%20things%20park'), 'Crossref gets title and first author');
  L.clearLookupCache();
  const none = fake({ 'http://cr.test/': () => json({ message: { items: [] } }), 'http://oa.test/': () => json({ results: [] }) });
  const nat = await L.checkEntry(view('@article{n, author = {Ng, A.}, title = {A paper nobody wrote}, journal = {Nature}}'), new L.Lookups(100, deps(none.f)));
  eq(nat.cls, 'not found', 'no index has it: not found');
  check(!none.log.some((l) => l.url.startsWith('http://db.test')), 'DBLP is not asked outside computer science');
  L.clearLookupCache();
  const conf = await L.checkEntry(view('@inproceedings{c, author = {Ng, A.}, title = {A workshop paper}, booktitle = {Workshop on Things}}'), new L.Lookups(100, deps(fake({ 'http://cr.test/': () => json({ message: { items: [] } }), 'http://oa.test/': () => json({ results: [] }), 'http://db.test/': () => json({ result: { hits: {} } }) }).f)));
  eq(conf.cls, 'cannot be checked', 'a conference paper without DOI no index has cannot be checked');
}

// ---- 429: Retry-After honoured, then the answer ----
{
  L.clearLookupCache();
  slept.length = 0;
  let calls = 0;
  const { f } = fake({ 'http://cr.test/': () => (++calls === 1 ? json({}, 429, { 'retry-after': '2' }) : json(crossrefWork())) });
  const out = await L.checkEntry(view('@article{v, author = {Vaswani, A.}, title = {Attention is all you need}, year = {2017}, doi = {10.1000/real}}'), new L.Lookups(100, deps(f)));
  eq(calls, 2, 'retried once after the 429');
  check(slept.some((ms) => ms >= 2000), `waited the Retry-After (slept ${slept.join(',')})`);
  eq(out.trail[0].outcome, 'found', 'and got the record');
}

// ---- 429 without Retry-After: 1, 2, 4 s, then the service is busy and fails fast ----
{
  L.clearLookupCache();
  slept.length = 0;
  let calls = 0;
  const { f } = fake({ 'http://cr.test/': () => { calls++; return json({}, 429); }, 'http://oa.test/': () => json({}, 404) });
  const lk = new L.Lookups(100, deps(f));
  const out = await L.checkEntry(view('@article{x, title = {X paper}, doi = {10.1000/a}}'), lk);
  eq(calls, 4, 'three retries');
  check(slept.filter((ms) => ms >= 1000).length >= 3 && slept.includes(4000), `exponential waits (slept ${slept.join(',')})`);
  eq(out.cls, 'not checked', 'a lookup that failed is not checked, never not found');
  eq(lk.unavailable.get('Crossref'), 'busy', 'Crossref is busy for the rest of the run');
  calls = 0;
  await L.checkEntry(view('@article{y, title = {Y paper}, doi = {10.1000/b}}'), lk);
  eq(calls, 0, 'a busy service is not asked again in the same run');
}

// ---- unreachable: one try, then down ----
{
  L.clearLookupCache();
  const { f, log } = fake({});
  const lk = new L.Lookups(100, deps(f));
  const out = await L.checkEntry(view('@article{x, title = {X paper}, doi = {10.1000/a}}'), lk);
  eq(out.cls, 'not checked', 'unreachable indexes: not checked');
  eq(log.length, 2, 'one try each for Crossref and OpenAlex');
  check(lk.unavailable.get('Crossref') === 'down' && lk.unavailable.get('OpenAlex') === 'down', 'both down for the rest of the run');
}

// ---- cache: an answer is reused, a failure is not ----
{
  L.clearLookupCache();
  let calls = 0;
  const { f } = fake({ 'http://cr.test/': () => { calls++; return json(crossrefWork()); } });
  const v = view('@article{v, author = {Vaswani, A.}, title = {Attention is all you need}, year = {2017}, doi = {10.1000/real}}');
  await L.checkEntry(v, new L.Lookups(100, deps(f)));
  await L.checkEntry(v, new L.Lookups(100, deps(f)));
  eq(calls, 1, 'the second run uses the cached record');
}

// ---- a DataCite DOI no index has: cannot be checked, not "not found" ----
{
  L.clearLookupCache();
  const { f } = fake({ 'http://cr.test/': () => json({}, 404), 'http://oa.test/works/doi:': () => json({}, 404), 'http://doi.test/ra/': () => json([{ DOI: '10.5281/zenodo.1', RA: 'DataCite' }]) });
  const out = await L.checkEntry(view('@misc{z, author = {Doe, J.}, title = {A dataset}, doi = {10.5281/zenodo.1}}'), new L.Lookups(100, deps(f)));
  eq(out.cls, 'cannot be checked', 'registered but in no index');
  check(out.reasons[0].includes('DataCite'), 'the reason names the agency');
}

// ---- a DOI lookup that failed is never judged by the arXiv record instead ----
{
  L.clearLookupCache();
  const feed = '<feed><entry><id>http://arxiv.org/abs/2401.01234v1</id><title>Preprint Title</title><published>2024-01-01T00:00:00Z</published><author><name>Ann Lee</name></author></entry></feed>';
  const { f, log } = fake({ 'http://cr.test/': () => json({}, 500), 'http://oa.test/works/doi:': () => json({}, 404), 'http://ax.test/': () => new Response(feed) });
  const out = await L.checkEntry(view('@article{p, author = {Lee, Ann}, title = {Preprint title}, year = {2024}, doi = {10.1000/pub}, eprint = {2401.01234}, archiveprefix = {arXiv}}'), new L.Lookups(100, deps(f)));
  eq(out.cls, 'not checked', 'Crossref failed for the DOI: not checked');
  check(!log.some((l) => l.url.startsWith('http://ax.test')), 'arXiv is not asked in its place');
  // and a replacement from an arXiv record keeps the DOI unless the DOI is registered nowhere
  const { entries } = rc.parseBibliography('@article{p, title = {Other}, doi = {10.1000/pub}, eprint = {2401.01234}}', 'r.bib');
  const arx = { source: 'arXiv', url: 'https://arxiv.org/abs/2401.01234', title: 'Preprint Title', authors: [], years: [2024], venues: [], arxiv: '2401.01234' };
  check(rc.replacementEntry(entries[0], arx, 'biblatex', ['The title differs: x']).includes('10.1000/pub'), 'the DOI stays');
  check(!rc.replacementEntry(entries[0], arx, 'biblatex', ['The title differs: x'], { doiMissing: true }).includes('10.1000/pub'), 'it goes only when it is registered nowhere');
}

// ---- long titles: cut before the URL, cache keyed on the normalised title ----
{
  L.clearLookupCache();
  let calls = 0;
  const { f, log } = fake({ 'http://cr.test/works?': () => { calls++; return json({ message: { items: [] } }); }, 'http://oa.test/works?': () => json({ results: [] }) });
  const long = 'Word '.repeat(400);
  await L.checkEntry(view(`@article{l, title = {${long}}}`), new L.Lookups(100, deps(f)));
  check(log.every((l) => decodeURIComponent(l.url).length < 600), 'a 2,000-character title is cut to 300 characters in the URL');
  await L.checkEntry(view(`@article{l2, title = {${long.toUpperCase()}!}}`), new L.Lookups(100, deps(f)));
  eq(calls, 1, 'the same title in other case and punctuation is a cache hit');
}

// ---- the budget and the time limit hold inside a lookup, not only between entries ----
{
  L.clearLookupCache();
  let calls = 0;
  const { f } = fake({ 'http://cr.test/': () => { calls++; return json({}, 404); }, 'http://oa.test/': () => { calls++; return json({}, 404); }, 'http://doi.test/': () => { calls++; return json([{}]); } });
  const lk = new L.Lookups(1, deps(f));
  const out = await L.checkEntry(view('@article{b1, title = {B}, doi = {10.1000/b1x}}'), lk);
  eq(calls, 1, 'a one-request budget sends one request, even inside one entry');
  eq(out.cls, 'not checked', 'and the entry is not checked, not "not found"');
  L.clearLookupCache();
  calls = 0;
  clock = 1000;
  const late = new L.Lookups(100, { ...deps(f), deadline: 500 });
  eq((await L.checkEntry(view('@article{b2, title = {B}, doi = {10.1000/b2x}}'), late)).cls, 'not checked', 'past the time limit nothing is asked');
  eq(calls, 0, 'not a single request');
}

// ---- budget ----
{
  L.clearLookupCache();
  const { f } = fake({ 'http://cr.test/': () => json(crossrefWork()) });
  const lk = new L.Lookups(1, deps(f));
  await L.checkEntry(view('@article{a, title = {A}, doi = {10.1000/a1}}'), lk);
  eq((await L.checkEntry(view('@article{b, title = {B}, doi = {10.1000/b1}}'), lk)).cls, 'not checked', 'past the budget an entry is not checked');
}

// ---- Crossref marks a retraction ----
{
  L.clearLookupCache();
  const { f } = fake({ 'http://cr.test/': () => json(crossrefWork({ 'updated-by': [{ type: 'retraction' }] })) });
  eq((await L.checkEntry(view('@article{v, author = {Vaswani, A.}, title = {Attention is all you need}, year = {2017}, doi = {10.1000/real}}'), new L.Lookups(100, deps(f)))).cls, 'retracted', 'retracted');
}

console.log('refcheck lookups: ALL PASSED');
