import { bestHit, cannotCheck, compareEntry, looksLikeComputerScience, foldText, CONFERENCE, type CheckClass, type EntryView, type Service, type TrailStep, type WorkRecord } from './refcheck.js';
import { outsideFetch } from './outside.js';

const fetch = outsideFetch('Checking references at outside services');

/**
 * The reference check's lookups: Crossref (DOI and bibliographic search,
 * JSON), arXiv (ids, new and old style), OpenAlex (DOI and title search),
 * DBLP (title search). Each service is asked one request at a time with a
 * pause between requests; a 429 or 503 is retried after Retry-After (else
 * 1, 2, 4 s, at most 30 s), three times, after which the service is "busy"
 * for the rest of the run. A service that cannot be reached at all is
 * "down" for the rest of the run, so a run with no network fails fast.
 * Answers, "not registered" included, are cached per query for
 * ALDINE_REFERENCE_CHECK_CACHE_HOURS (default a week); failures are not.
 */

const env = (name: string, fallback: string) => process.env[name] || fallback;
export const CROSSREF_BASE = () => env('CROSSREF_API_BASE', 'https://api.crossref.org');
export const ARXIV_BASE = () => env('ARXIV_API_BASE', 'https://export.arxiv.org');
export const OPENALEX_BASE = () => env('OPENALEX_API_BASE', 'https://api.openalex.org');
export const DBLP_BASE = () => env('DBLP_API_BASE', 'https://dblp.org');
export const DOI_BASE = () => env('DOI_API_BASE', 'https://doi.org');

/** Longest title sent in a search: real titles are shorter, and a pasted abstract must not become a URL. */
const TITLE_MAX = 300;
const searchTitle = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
const titleKey = (t: string) => foldText(t).slice(0, TITLE_MAX);

/** The contact address for Crossref's polite pool; sent to Crossref only. */
export const crossrefMailto = () => {
  const v = (process.env.ALDINE_CROSSREF_MAILTO || '').trim();
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v) ? v : '';
};

/** Milliseconds between two requests to one service: each one's published etiquette. */
const SPACING: Record<Service, () => number> = {
  Crossref: () => (crossrefMailto() ? 120 : 220),
  arXiv: () => 3000,
  OpenAlex: () => 120,
  DBLP: () => 1000,
  'doi.org': () => 200,
};
const TIMEOUT_MS = 10_000;
const RETRIES = 3;
const BACKOFF_CAP_MS = 30_000;
const RESPONSE_CAP = 4 * 1024 * 1024;

/** `unavailable`: the service is down or busy for the rest of the run, so later lookups skip it. */
export type LookupAnswer<T> = { status: 'found'; value: T } | { status: 'none' } | { status: 'failed'; message: string; unavailable?: boolean; spent?: boolean };

const cacheTtl = () => Number(process.env.ALDINE_REFERENCE_CHECK_CACHE_HOURS || 168) * 3600_000;
const CACHE_MAX = 20_000;
const cache = new Map<string, { at: number; answer: LookupAnswer<unknown> }>();

/** Test hook. */
export function clearLookupCache(): void { cache.clear(); }

class ServiceUnavailable extends Error {
  constructor(public service: Service, public kind: 'down' | 'busy', message: string) { super(message); }
}

/** The run's request budget or time is used up: no further request is sent. */
class RunSpent extends Error {}

export interface LookupDeps {
  /** Epoch ms after which no request is sent (the run's wall-clock limit). */
  deadline?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

/** One run's view of the services: its own pacing, its own "down" and "busy" marks. */
export class Lookups {
  private next = new Map<Service, number>();
  private queue = new Map<Service, Promise<unknown>>();
  readonly unavailable = new Map<Service, 'down' | 'busy'>();
  /** Requests sent, for the run's budget. */
  sent = 0;
  private f: typeof fetch;
  private sleep: (ms: number) => Promise<void>;
  private now: () => number;
  private deadline: number;

  constructor(private budget: number, deps: LookupDeps = {}) {
    this.deadline = deps.deadline ?? Infinity;
    this.f = deps.fetch ?? fetch;
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = deps.now ?? Date.now;
  }

  get exhausted(): boolean { return this.sent >= this.budget || this.now() >= this.deadline; }

  private headers(service: Service): Record<string, string> {
    const mail = crossrefMailto();
    const ua = service === 'Crossref' && mail ? `Aldine-reference-check (mailto:${mail})` : 'Aldine-reference-check';
    return { 'user-agent': ua, accept: service === 'arXiv' ? 'application/atom+xml' : 'application/json' };
  }

  /** One request, paced per service and retried on 429/503; null on 404/410. */
  private async get(service: Service, url: string): Promise<string | null> {
    const state = this.unavailable.get(service);
    if (state) throw new ServiceUnavailable(service, state, `${service} is ${state === 'down' ? 'unreachable' : 'refusing requests (rate limit)'}`);
    const prev = this.queue.get(service) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(() => this.send(service, url));
    this.queue.set(service, run);
    return run;
  }

  private async send(service: Service, url: string): Promise<string | null> {
    for (let attempt = 0; ; attempt++) {
      const state = this.unavailable.get(service);
      if (state) throw new ServiceUnavailable(service, state, `${service} is ${state === 'down' ? 'unreachable' : 'refusing requests (rate limit)'}`);
      const wait = (this.next.get(service) ?? 0) - this.now();
      if (this.sent >= this.budget) throw new RunSpent('This run reached its lookup budget');
      if (this.now() + Math.max(0, wait) >= this.deadline) throw new RunSpent('This run reached its time limit');
      if (wait > 0) await this.sleep(wait);
      this.next.set(service, this.now() + SPACING[service]());
      this.sent++;
      let res: Response;
      try {
        res = await this.f(url, { headers: this.headers(service), signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch {
        this.unavailable.set(service, 'down');
        throw new ServiceUnavailable(service, 'down', `${service} could not be reached`);
      }
      if (res.status === 429 || res.status === 503) {
        await res.body?.cancel().catch(() => undefined);
        if (attempt >= RETRIES) {
          this.unavailable.set(service, 'busy');
          throw new ServiceUnavailable(service, 'busy', `${service} kept answering ${res.status}`);
        }
        const after = Number(res.headers.get('retry-after'));
        const ms = Math.min(BACKOFF_CAP_MS, Number.isFinite(after) && after > 0 ? after * 1000 : 1000 * 2 ** attempt);
        this.next.set(service, this.now() + ms);
        continue;
      }
      if (res.status === 404 || res.status === 410) { await res.body?.cancel().catch(() => undefined); return null; }
      if (!res.ok) { await res.body?.cancel().catch(() => undefined); throw new Error(`${service} answered HTTP ${res.status}`); }
      return readCapped(res);
    }
  }

  private async cached<T>(key: string, fn: () => Promise<LookupAnswer<T>>): Promise<LookupAnswer<T>> {
    const hit = cache.get(key);
    if (hit && this.now() - hit.at < cacheTtl()) return hit.answer as LookupAnswer<T>;
    let answer: LookupAnswer<T>;
    try { answer = await fn(); } catch (err) { return { status: 'failed', message: (err as Error).message, ...(err instanceof ServiceUnavailable ? { unavailable: true } : {}), ...(err instanceof RunSpent ? { spent: true } : {}) }; }
    if (answer.status !== 'failed') {
      if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
      cache.set(key, { at: this.now(), answer });
    }
    return answer;
  }

  crossrefDoi(doi: string): Promise<LookupAnswer<WorkRecord>> {
    return this.cached<WorkRecord>(`crossref:doi:${doi}`, async () => {
      const mail = crossrefMailto();
      const body = await this.get('Crossref', `${CROSSREF_BASE()}/works/${encodeURIComponent(doi)}${mail ? `?mailto=${encodeURIComponent(mail)}` : ''}`);
      if (body === null) return { status: 'none' };
      const msg = (JSON.parse(body) as { message?: CrossrefWork }).message;
      return msg ? { status: 'found', value: fromCrossref(msg) } : { status: 'none' };
    });
  }

  crossrefSearch(title: string, author: string): Promise<LookupAnswer<WorkRecord[]>> {
    const q = `${searchTitle(title)} ${author}`.trim();
    return this.cached<WorkRecord[]>(`crossref:q:${titleKey(title)}|${author}`, async () => {
      const mail = crossrefMailto();
      const body = await this.get('Crossref', `${CROSSREF_BASE()}/works?query.bibliographic=${encodeURIComponent(q)}&rows=5${mail ? `&mailto=${encodeURIComponent(mail)}` : ''}`);
      const items = body === null ? [] : ((JSON.parse(body) as { message?: { items?: CrossrefWork[] } }).message?.items ?? []);
      return items.length ? { status: 'found', value: items.map(fromCrossref) } : { status: 'none' };
    });
  }

  arxiv(id: string): Promise<LookupAnswer<WorkRecord>> {
    return this.cached<WorkRecord>(`arxiv:${id}`, async () => {
      const body = await this.get('arXiv', `${ARXIV_BASE()}/api/query?id_list=${encodeURIComponent(id)}&max_results=1`);
      if (body === null) return { status: 'none' };
      const rec = fromArxiv(body, id);
      return rec ? { status: 'found', value: rec } : { status: 'none' };
    });
  }

  openalexDoi(doi: string): Promise<LookupAnswer<WorkRecord>> {
    return this.cached<WorkRecord>(`openalex:doi:${doi}`, async () => {
      const body = await this.get('OpenAlex', `${OPENALEX_BASE()}/works/doi:${encodeURIComponent(doi)}`);
      if (body === null) return { status: 'none' };
      return { status: 'found', value: fromOpenAlex(JSON.parse(body) as OpenAlexWork) };
    });
  }

  openalexSearch(title: string): Promise<LookupAnswer<WorkRecord[]>> {
    return this.cached<WorkRecord[]>(`openalex:q:${titleKey(title)}`, async () => {
      const body = await this.get('OpenAlex', `${OPENALEX_BASE()}/works?search=${encodeURIComponent(searchTitle(title))}&per_page=5`);
      const results = body === null ? [] : ((JSON.parse(body) as { results?: OpenAlexWork[] }).results ?? []);
      return results.length ? { status: 'found', value: results.map(fromOpenAlex) } : { status: 'none' };
    });
  }

  /** doi.org's registration-agency lookup: which agency registered the DOI, if any (DataCite DOIs are often in no index). */
  doiAgency(doi: string): Promise<LookupAnswer<string>> {
    return this.cached<string>(`doi.org:ra:${doi}`, async () => {
      const body = await this.get('doi.org', `${DOI_BASE()}/ra/${encodeURIComponent(doi)}`);
      if (body === null) return { status: 'none' };
      const ra = (JSON.parse(body) as Array<{ RA?: string }>)?.[0]?.RA;
      return ra ? { status: 'found', value: ra } : { status: 'none' };
    });
  }

  dblpSearch(title: string): Promise<LookupAnswer<WorkRecord[]>> {
    return this.cached<WorkRecord[]>(`dblp:q:${titleKey(title)}`, async () => {
      const body = await this.get('DBLP', `${DBLP_BASE()}/search/publ/api?q=${encodeURIComponent(searchTitle(title))}&format=json&h=5`);
      const hits = body === null ? [] : toArray((JSON.parse(body) as DblpAnswer).result?.hits?.hit);
      return hits.length ? { status: 'found', value: hits.map((h) => fromDblp(h.info ?? {})) } : { status: 'none' };
    });
  }
}

async function readCapped(res: Response): Promise<string> {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > RESPONSE_CAP) throw new Error('response too large');
  if (!res.body) return (await res.text()).slice(0, RESPONSE_CAP);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > RESPONSE_CAP) { await reader.cancel(); throw new Error('response too large'); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const toArray = <T>(v: T | T[] | undefined): T[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const yearOf = (d: { 'date-parts'?: Array<Array<number | null>> } | undefined) => d?.['date-parts']?.[0]?.[0] ?? null;

interface CrossrefWork {
  DOI?: string; URL?: string; title?: string[]; subtitle?: string[];
  author?: Array<{ family?: string; given?: string; name?: string }>;
  issued?: { 'date-parts'?: Array<Array<number | null>> }; 'published-print'?: { 'date-parts'?: Array<Array<number | null>> };
  'published-online'?: { 'date-parts'?: Array<Array<number | null>> }; published?: { 'date-parts'?: Array<Array<number | null>> };
  'container-title'?: string[]; 'short-container-title'?: string[]; type?: string;
  'updated-by'?: Array<{ type?: string }>; 'update-to'?: Array<{ type?: string }>;
  relation?: Record<string, unknown>; volume?: string; issue?: string; page?: string; publisher?: string;
}

export function fromCrossref(w: CrossrefWork): WorkRecord {
  const title = [w.title?.[0] ?? '', w.subtitle?.[0] ? `: ${w.subtitle[0]}` : ''].join('');
  const years = [yearOf(w.issued), yearOf(w['published-print']), yearOf(w['published-online']), yearOf(w.published)].filter((y): y is number => typeof y === 'number');
  const retracted = (w['updated-by'] ?? []).some((u) => /retraction/i.test(u.type ?? '')) || /^\s*retracted\b/i.test(w.title?.[0] ?? '');
  return {
    source: 'Crossref',
    url: w.DOI ? `https://doi.org/${w.DOI}` : (w.URL ?? ''),
    title,
    authors: (w.author ?? []).map((a) => ({ family: a.family ?? a.name ?? '', ...(a.given ? { given: a.given } : {}) })).filter((a) => a.family),
    years: [...new Set(years)],
    venues: [...(w['container-title'] ?? []), ...(w['short-container-title'] ?? [])].filter(Boolean),
    ...(w.DOI ? { doi: w.DOI } : {}),
    ...(w.type ? { type: w.type } : {}),
    ...(retracted ? { retracted: true } : {}),
    ...(w.volume ? { volume: w.volume } : {}),
    ...(w.issue ? { number: w.issue } : {}),
    ...(w.page ? { pages: w.page.replace(/-/g, '--') } : {}),
    ...(w.publisher ? { publisher: w.publisher } : {}),
  };
}

/** A "Given Family" display name split at the last word; DBLP's homonym number (" 0001") dropped. */
function splitDisplayName(n: string): { family: string; given?: string } {
  const parts = n.replace(/\s+\d{4}$/, '').trim().split(/\s+/);
  const family = parts.pop() ?? '';
  return parts.length ? { family, given: parts.join(' ') } : { family };
}

export function fromArxiv(feed: string, id: string): WorkRecord | null {
  const xml = /<entry>([\s\S]*?)<\/entry>/.exec(feed)?.[1];
  if (!xml) return null;
  const pick = (tag: string) => new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1]?.trim();
  const title = pick('title')?.replace(/\s+/g, ' ');
  const entryId = pick('id') ?? '';
  if (!title || /api\/errors/.test(entryId) || title === 'Error') return null;
  const year = Number((pick('published') ?? '').slice(0, 4));
  const doi = pick('arxiv:doi');
  const journal = pick('arxiv:journal_ref');
  return {
    source: 'arXiv',
    url: `https://arxiv.org/abs/${id}`,
    title,
    authors: [...xml.matchAll(/<name>([^<]+)<\/name>/g)].map((m) => splitDisplayName(m[1].trim())),
    years: year ? [year] : [],
    venues: journal ? [journal] : [],
    arxiv: id,
    type: 'preprint',
    ...(doi ? { doi } : {}),
  };
}

interface OpenAlexWork {
  id?: string; doi?: string | null; title?: string; display_name?: string; publication_year?: number;
  authorships?: Array<{ author?: { display_name?: string }; raw_author_name?: string }>;
  primary_location?: { source?: { display_name?: string } | null } | null; type?: string; is_retracted?: boolean;
  biblio?: { volume?: string; issue?: string; first_page?: string; last_page?: string };
}

export function fromOpenAlex(w: OpenAlexWork): WorkRecord {
  const doi = w.doi ? String(w.doi).replace(/^https?:\/\/doi\.org\//, '') : undefined;
  const venue = w.primary_location?.source?.display_name;
  const pages = w.biblio?.first_page ? `${w.biblio.first_page}${w.biblio.last_page && w.biblio.last_page !== w.biblio.first_page ? `--${w.biblio.last_page}` : ''}` : undefined;
  return {
    source: 'OpenAlex',
    url: doi ? `https://doi.org/${doi}` : String(w.id ?? ''),
    title: String(w.title ?? w.display_name ?? ''),
    authors: (w.authorships ?? []).map((a) => splitDisplayName(a.author?.display_name ?? a.raw_author_name ?? '')).filter((a) => a.family),
    years: w.publication_year ? [w.publication_year] : [],
    venues: venue ? [venue] : [],
    ...(doi ? { doi } : {}),
    ...(w.type === 'preprint' || w.type === 'posted-content' ? { type: 'preprint' } : {}),
    ...(w.is_retracted ? { retracted: true } : {}),
    ...(w.biblio?.volume ? { volume: w.biblio.volume } : {}),
    ...(w.biblio?.issue ? { number: w.biblio.issue } : {}),
    ...(pages ? { pages } : {}),
  };
}

interface DblpAnswer { result?: { hits?: { hit?: DblpHit | DblpHit[] } } }
interface DblpHit { info?: DblpInfo }
interface DblpInfo { title?: string; authors?: { author?: { text?: string } | Array<{ text?: string }> }; venue?: string | string[]; year?: string; doi?: string; url?: string; ee?: string | string[]; type?: string }

export function fromDblp(i: DblpInfo): WorkRecord {
  const venue = toArray(i.venue)[0];
  return {
    source: 'DBLP',
    url: i.url ?? (i.doi ? `https://doi.org/${i.doi}` : ''),
    title: String(i.title ?? '').replace(/\.$/, ''),
    authors: toArray(i.authors?.author).map((a) => splitDisplayName(a.text ?? '')).filter((a) => a.family),
    years: i.year ? [Number(i.year)] : [],
    venues: venue ? [venue] : [],
    ...(i.doi ? { doi: i.doi } : {}),
    ...(/informal/i.test(i.type ?? '') ? { type: 'preprint' } : {}),
  };
}

export interface EntryOutcome {
  /** `not checked`: a lookup failed (or the budget ran out) before the indexes could answer. */
  cls: CheckClass | 'not checked';
  reasons: string[];
  match: WorkRecord | null;
  trail: TrailStep[];
  /** The indexes and doi.org all said the entry's DOI is registered nowhere. */
  doiMissing?: boolean;
}

/**
 * Resolve one entry in the documented order (R13.4): its DOI on Crossref,
 * then OpenAlex (which also has DataCite DOIs); its arXiv id on arXiv; with
 * neither, its title on Crossref, then OpenAlex, then DBLP for computer
 * science. The first record found is compared (compareEntry). A DOI no
 * index has is "not found" even when its arXiv id resolves. Any failed
 * lookup makes an unanswered entry "not checked", never "not found".
 */
export async function checkEntry(v: EntryView, L: Lookups): Promise<EntryOutcome> {
  const trail: TrailStep[] = [];
  const why = cannotCheck(v);
  if (why) return { cls: 'cannot be checked', reasons: [why], match: null, trail };
  if (L.exhausted) return { cls: 'not checked', reasons: ['This run reached its lookup budget or time limit before this entry.'], match: null, trail };
  let failed = false;
  const note = <T>(service: Service, by: TrailStep['by'], a: LookupAnswer<T>, hit?: boolean) => {
    const outcome: TrailStep['outcome'] = a.status === 'failed' ? 'failed' : a.status === 'none' ? (by === 'title' ? 'no match' : 'not registered') : (hit === false ? 'no match' : 'found');
    if (a.status === 'failed') failed = true;
    trail.push({ service, by, outcome, ...(a.status === 'failed' ? { note: a.message } : {}) });
  };
  let rec: WorkRecord | null = null;
  let arxiv = v.arxiv;
  let doiMissing = false;
  const notChecked = (why: string): EntryOutcome => ({ cls: 'not checked', reasons: [why], match: null, trail });

  if (v.doi) {
    const fromDoi = /^10\.48550\/arxiv\.(.+)$/i.exec(v.doi)?.[1];
    if (fromDoi && !arxiv) arxiv = fromDoi;
    const a = await L.crossrefDoi(v.doi);
    note('Crossref', 'DOI', a);
    if (a.status === 'found') rec = a.value;
    else {
      const b = await L.openalexDoi(v.doi);
      note('OpenAlex', 'DOI', b);
      if (b.status === 'found') rec = b.value;
      // a DOI nobody answered for is not judged by a preprint record instead
      else if (a.status === 'failed' || b.status === 'failed') return notChecked('A DOI lookup failed, so the indexes could not answer for this entry.');
      else {
        const ra = await L.doiAgency(v.doi);
        trail.push({ service: 'doi.org', by: 'DOI', outcome: ra.status === 'found' ? 'registered' : ra.status === 'none' ? 'not registered' : 'failed', ...(ra.status === 'found' ? { note: ra.value } : ra.status === 'failed' ? { note: ra.message } : {}) });
        if (ra.status === 'failed') return notChecked('A DOI lookup failed, so the indexes could not answer for this entry.');
        if (ra.status === 'found') return { cls: 'cannot be checked', reasons: [`The DOI ${v.doi} is registered (${ra.value}), but neither Crossref nor OpenAlex has its metadata.`], match: null, trail };
        doiMissing = true;
      }
    }
  }
  if (!rec && arxiv) {
    const a = await L.arxiv(arxiv);
    note('arXiv', 'arXiv id', a);
    if (a.status === 'found') rec = a.value;
  }
  let askedDblp = false;
  if (!rec && !v.doi && !arxiv) {
    const searches: Array<[Service, () => Promise<LookupAnswer<WorkRecord[]>>]> = [
      ['Crossref', () => L.crossrefSearch(v.title, v.family)],
      ['OpenAlex', () => L.openalexSearch(v.title)],
    ];
    if (looksLikeComputerScience(v)) searches.push(['DBLP', () => L.dblpSearch(v.title)]);
    for (const [service, ask] of searches) {
      if (service === 'DBLP') askedDblp = true;
      const a = await ask();
      const hit = a.status === 'found' ? bestHit(v, a.value) : null;
      note(service, 'title', a, a.status === 'found' ? !!hit : undefined);
      if (hit) { rec = hit; break; }
    }
  }

  if (!rec) {
    if (failed) return { cls: 'not checked', reasons: ['A lookup failed, so the indexes could not answer for this entry.'], match: null, trail };
    if (!v.doi && !arxiv && CONFERENCE.has(v.type)) return { cls: 'cannot be checked', reasons: ['No index has this conference paper, and conference papers without a DOI are often not indexed.'], match: null, trail };
    const reason = v.doi ? `The DOI ${v.doi} is registered nowhere: not at Crossref, OpenAlex or doi.org.`
      : arxiv ? `arXiv has no paper ${arxiv}.`
      : `No record with this title was found on Crossref, OpenAlex${askedDblp ? ' or DBLP' : ''}.`;
    return { cls: 'not found', reasons: [reason], match: null, trail, ...(doiMissing ? { doiMissing } : {}) };
  }
  const c = compareEntry(v, rec);
  if (doiMissing) return { cls: 'not found', reasons: [`The DOI ${v.doi} is registered nowhere; the arXiv id leads to the record shown.`, ...c.reasons], match: rec, trail, doiMissing };
  return { cls: c.cls, reasons: c.reasons, match: rec, trail };
}
