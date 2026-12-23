import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { metaDir } from './config.js';
import { authorEmail } from './gitops.js';

/**
 * The names an account had before, so that its commits from then are still
 * known as its own: without a commit email a commit names its author only by
 * the name of that time. Kept as digests in META_DIR, `<id>.json` per
 * account: an old name is recognised, never shown or listed.
 */
const dir = path.join(metaDir, 'earlier-names');
const MAX_NAMES = 50;
const ID_RE = /^[\w-]{1,64}$/;
const file = (userId: string) => path.join(dir, `${userId}.json`);

/** A commit's author as a digest. git drops punctuation at a name's ends ("Ada Jr."). */
export const authorDigest = (name: string, address = authorEmail(name)): string =>
  crypto.createHash('sha256').update(`${name.replace(/^[\s.,:;<>"\\']+|[\s.,:;<>"\\']+$/g, '')}\n${address}`).digest('base64url');

export function earlierNames(userId: string): Set<string> {
  if (!ID_RE.test(userId)) return new Set();
  try {
    const list: unknown = JSON.parse(fs.readFileSync(file(userId), 'utf8'));
    return new Set(Array.isArray(list) ? list.filter((d): d is string => typeof d === 'string') : []);
  } catch { return new Set(); }
}

/** A rename never fails for this: without the file the old name reads as someone else's, as before. */
export function rememberName(userId: string, name: string): void {
  if (!name || !ID_RE.test(userId)) return;
  const now = earlierNames(userId);
  const digest = authorDigest(name);
  now.delete(digest);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file(userId)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
    fs.writeFileSync(tmp, JSON.stringify([...now, digest].slice(-MAX_NAMES)));
    fs.renameSync(tmp, file(userId));
  } catch (err: any) {
    console.warn(`[aldine] earlier name of account ${userId} not kept: ${err?.message ?? err}`);
  }
}

export function forgetNames(userId: string): void {
  if (ID_RE.test(userId)) fs.rmSync(file(userId), { force: true });
}
