/**
 * ALDINE_OUTSIDE_SERVICES=off: this server asks no outside service anything.
 * Literature search, look-up by DOI or arXiv id, Zotero, the reference
 * check's look-ups, profile pictures, publishers' kits, the AI error fix,
 * metadata documents of assistants and public git hosts are off together;
 * each has its host in docs/OUTSIDE_SERVICES.md. What the administrator names
 * in a setting of its own stays: the identity provider, the mail server, git
 * hosts, template repositories, error reports.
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

/** fetch for one outside service; `what` names it in the refusal, as the start of a sentence. */
export const outsideFetch = (what: string): typeof fetch => async (input, init) => {
  assertOutside(what);
  return globalThis.fetch(input, init);
};

export function outsideBootLines(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env.ALDINE_OUTSIDE_SERVICES || '').trim();
  if (!outsideOff(env)) return [];
  const out = ['[aldine] outside services: off (ALDINE_OUTSIDE_SERVICES). Literature search, DOI look-up, Zotero, reference look-ups, profile pictures, publishers\' kits, the AI error fix and public git hosts are not contacted'];
  if (!['off', '0', 'false', 'no'].includes(raw.toLowerCase())) out.push(`[aldine] ALDINE_OUTSIDE_SERVICES=${JSON.stringify(raw.slice(0, 40))} is neither "on" nor "off"; using "off"`);
  return out;
}
