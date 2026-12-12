/**
 * A person's own tags on the projects of their project list. They are kept
 * on the person's project list row (ProjectOpen.tags), so nobody else who
 * shares the project sees them, and they go with the project when it is
 * deleted for good.
 */

/** Characters in one tag, counted as code points. */
export const TAG_MAX_LENGTH = 40;
/** Tags on one project. */
export const TAGS_MAX_PER_PROJECT = 10;

// Control characters left after whitespace became spaces: a tag is one line of text.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** Trimmed, with each run of whitespace one space. */
export function cleanTag(raw: string): string {
  return raw.replace(/\s+/gu, ' ').trim();
}

const key = (tag: string) => tag.toLocaleLowerCase('en');

/**
 * The tags to store for one project, or the sentence that says why not.
 * Empty entries drop out; a second spelling of a tag (any case) is dropped,
 * keeping the first; `known` are the person's tags on their other projects,
 * whose spelling a new entry takes, so "thesis" files under an existing
 * "Thesis".
 */
export function normalizeTags(input: unknown, known: Iterable<string> = []): { tags: string[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'tags must be a list of text' };
  const spelling = new Map<string, string>();
  for (const k of known) if (!spelling.has(key(k))) spelling.set(key(k), k);
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') return { error: 'tags must be a list of text' };
    const tag = cleanTag(raw);
    if (!tag) continue;
    if (CONTROL.test(tag)) return { error: 'A tag cannot contain control characters.' };
    if ([...tag].length > TAG_MAX_LENGTH) return { error: `A tag can be at most ${TAG_MAX_LENGTH} characters: “${tag}” is longer.` };
    const k = key(tag);
    if (seen.has(k)) continue;
    seen.add(k);
    tags.push(spelling.get(k) ?? tag);
  }
  if (tags.length > TAGS_MAX_PER_PROJECT) return { error: `A project can have at most ${TAGS_MAX_PER_PROJECT} tags.` };
  return { tags };
}

/** Every tag of the person's rows, each spelling once, in the order first met. */
export function tagsOf(rows: Iterable<{ tags?: string[] }>): string[] {
  const out = new Map<string, string>();
  for (const r of rows) for (const t of r.tags ?? []) if (!out.has(key(t))) out.set(key(t), t);
  return [...out.values()];
}

/**
 * One row's tags after renaming the tag `from` (any case) to `to`, or taking
 * it away when `to` is empty; null when that changes nothing. Another
 * spelling of `to` on the row takes the new one, so a rename onto an
 * existing tag merges the two everywhere.
 */
export function renameIn(tags: readonly string[], from: string, to: string): string[] | null {
  const f = key(from);
  const t = key(to);
  const out: string[] = [];
  for (const tag of tags) {
    const k = key(tag);
    const next = k === f || (to && k === t) ? to : tag;
    if (next && !out.some((o) => key(o) === key(next))) out.push(next);
  }
  return out.length === tags.length && out.every((o, i) => o === tags[i]) ? null : out;
}
