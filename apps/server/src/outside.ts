/**
 * ALDINE_OUTSIDE_SERVICES=off: this server asks no outside service anything.
 * Literature search, look-up by DOI or arXiv id, Zotero, the reference
 * check's look-ups, profile pictures, publishers' kits, the AI error fix,
 * metadata documents of assistants and public git hosts are off together;
 * each has its host in docs/OUTSIDE_SERVICES.md. What the administrator names
 * in a setting of its own stays: the identity provider, the mail server, git
 * hosts, an AI service of one's own, template repositories, error reports.
 *
 * Every module that sends such a request takes its `fetch` from here, so the
 * switch cannot be missed by a new call in it; outside-services.test.mjs
 * knows every file that opens a connection. Read per call, for the tests.
 */
export function outsideOff(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = (env.ALDINE_OUTSIDE_SERVICES || '').trim().toLowerCase();
  // A value nobody knows is the stricter of the two, and is warned about.
  return v !== '' && !['on', '1', 'true', 'yes'].includes(v);
}

export class OutsideOffError extends Error {
  readonly code = 'outside-off';
  constructor(what: string) { super(`${what} is switched off on this server: it does not connect to outside services.`); }
}

export function assertOutside(what: string): void {
  if (outsideOff()) throw new OutsideOffError(what);
}

/**
 * fetch for one outside service; `what` names it in the refusal, as the start
 * of a sentence. `stays` tells whether it goes to a host the administrator
 * named: that is asked with the setting off too, and may send on to nobody.
 */
export const outsideFetch = (what: string, stays: () => boolean = () => false): typeof fetch => async (input, init) => {
  if (outsideOff() && stays()) return globalThis.fetch(input, { ...init, redirect: 'error' });
  assertOutside(what);
  return globalThis.fetch(input, init);
};

const PUBLIC_AI = ['openrouter.ai', 'openai.com', 'anthropic.com'];

/**
 * The host of an AI service of one's own: ALDINE_AI_BASE_URL, which the two
 * providers with an OpenAI-compatible endpoint use. The public services are
 * nobody's own, also when their address stands there.
 */
export function ownAiHost(env: NodeJS.ProcessEnv = process.env): string | null {
  if (!env.OPENROUTER_API_KEY && !env.OPENAI_API_KEY) return null;
  let u: URL;
  try { u = new URL((env.ALDINE_AI_BASE_URL || '').trim()); } catch { return null; }
  const host = u.hostname.replace(/\.$/, '');
  return /^https?:$/.test(u.protocol) && host && !PUBLIC_AI.some((p) => host === p || host.endsWith(`.${p}`)) ? host : null;
}

export function outsideBootLines(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env.ALDINE_OUTSIDE_SERVICES || '').trim();
  if (!outsideOff(env)) return [];
  const ai = ownAiHost(env);
  const out = [`[aldine] outside services: off (ALDINE_OUTSIDE_SERVICES). Literature search, DOI look-up, Zotero, reference look-ups, profile pictures, publishers' kits${ai ? '' : ', the AI error fix'} and public git hosts are not contacted`];
  if (ai) out.push(`[aldine] the AI error fix stays on and sends to ${JSON.stringify(ai)}, named in ALDINE_AI_BASE_URL`);
  if (!['off', '0', 'false', 'no'].includes(raw.toLowerCase())) out.push(`[aldine] ALDINE_OUTSIDE_SERVICES=${JSON.stringify(raw.slice(0, 40))} is neither "on" nor "off"; using "off"`);
  return out;
}
