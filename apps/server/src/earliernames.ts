import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { metaDir } from './config.js';
import { authorEmail } from './gitops.js';

/**
 * The names an account had before, so that its commits from then are still
 * known as its own: without a commit email a commit names its author only by
 * the name of that time. Kept in META_DIR, `<id>.json` per account, as
 * digests with the time the name was given up: an old name is recognised,
 * never shown or listed.
 */
const dir = path.join(metaDir, 'earlier-names');
const MAX_NAMES = 50;
/** An edit typed under the old name may be committed this long after the rename. */
const PENDING_MS = 5 * 60_000;
const ID_RE = /^[\w-]{1,64}$/;
const file = (userId: string) => path.join(dir, `${userId}.json`);

/** A commit's author as a digest. git drops punctuation at a name's ends ("Ada Jr."). */
const digestOf = (name: string, address: string): string =>
  crypto.createHash('sha256').update(`${name.replace(/^[\s.,:;<>"\\']+|[\s.,:;<>"\\']+$/g, '')}\n${address}`).digest('base64url');

/** digest → when the name was last given up */
function read(userId: string): Map<string, number> {
  if (!ID_RE.test(userId)) return new Map();
  try {
    const kept: unknown = JSON.parse(fs.readFileSync(file(userId), 'utf8'));
    return new Map(Object.entries(kept as object).map(([d, at]): [string, number] => [d, Date.parse(at)]).filter(([, at]) => !Number.isNaN(at)));
  } catch { return new Map(); }
}

/** For a caller that would have to look up `taken` first. */
export const hasEarlierNames = (userId: string): boolean => read(userId).size > 0;

/**
 * Whether a commit is the account's own from before a rename, by its author's
 * name and address and its date. Someone else may use the name later on, so
 * only a commit from before it was given up counts. `taken`: names other
 * people of the project have now; a commit under one of those may be theirs
 * at any time and never counts.
 */
export function earlierNames(userId: string, taken: Iterable<string> = []): (name: string, address: string, date: string) => boolean {
  const had = read(userId);
  for (const name of taken) had.delete(digestOf(name, authorEmail(name)));
  if (!had.size) return () => false;
  return (name, address, date) => {
    const until = had.get(digestOf(name, address));
    return until !== undefined && Date.parse(date) <= until + PENDING_MS;
  };
}

/** A rename never fails for this: without the file the old name reads as someone else's, as before. */
export function rememberName(userId: string, name: string, at = new Date()): void {
  if (!name || !ID_RE.test(userId)) return;
  const had = read(userId);
  const digest = digestOf(name, authorEmail(name));
  had.delete(digest);
  had.set(digest, at.getTime());
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file(userId)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries([...had].slice(-MAX_NAMES).map(([d, t]) => [d, new Date(t).toISOString()]))));
    fs.renameSync(tmp, file(userId));
  } catch (err: any) {
    console.warn(`[aldine] earlier name of account ${userId} not kept: ${err?.message ?? err}`);
  }
}

export function forgetNames(userId: string): void {
  if (ID_RE.test(userId)) fs.rmSync(file(userId), { force: true });
}
