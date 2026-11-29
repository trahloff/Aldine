import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 * The trailer that makes a line in references.verified, submission.checked
 * or a DECISIONS.md sign-off count (docs/PRESUBMISSION.md). Only the
 * person-only mark and sign-off routes write it, and every other commit
 * message has it stripped (gitops), so a token, an assistant or a pasted
 * message cannot produce one. The HMAC covers who, which project, file and
 * line, and the tree and parent of the commit itself: copied onto any other
 * commit (a revert, a squash, a pulled forgery) it does not verify.
 *
 * The key is its own (META_DIR/attestation-secret, or
 * ALDINE_ATTESTATION_SECRET), not the PDF-link secret: rotating that one
 * must not void every mark. The trailer names the key by a short id, so a
 * trailer from a key this server no longer has is told apart from one that
 * does not match its commit.
 */

export const ATTEST_TRAILER = 'Aldine-Attested-by';
/** Without sign-in there is no account: the instance's one anonymous person. */
export const ANONYMOUS_ATTESTER = 'anonymous';
const SECRET_FILE = 'attestation-secret';
/** Ids of every key this server has used, one per line: a trailer from one of them that is not the current one is stale, any other is not ours. */
const KEYS_FILE = 'attestation-keys';
const MIN_SECRET_BYTES = 32;
/** Trailers read from one commit: a message with thousands of them costs no more than one with eight. */
export const MAX_TRAILERS = 8;

const TRAILER_LINE = /^[ \t]*aldine-attested-by[ \t]*:.*$/gim;
const ID_RE = /^[A-Za-z0-9_.@:-]{1,128}$/;
const PARSE = /^Aldine-Attested-by:[ \t]*(\S{1,128})[ \t]+([0-9a-f]{8})[ \t]+([0-9a-f]{64})[ \t]*$/;

let key: Buffer | null = null;

/** ALDINE_ATTESTATION_SECRET, else a random key created once in META_DIR (0600). Nodes must share one or the other. */
function loadKey(): Buffer {
  if (key) return key;
  const env = process.env.ALDINE_ATTESTATION_SECRET;
  if (env) {
    if (Buffer.byteLength(env, 'utf8') < MIN_SECRET_BYTES) throw new Error(`ALDINE_ATTESTATION_SECRET must be at least ${MIN_SECRET_BYTES} characters`);
    key = Buffer.from(env, 'utf8');
    return key;
  }
  const file = path.join(config.metaRoot, SECRET_FILE);
  const read = (): Buffer | null => {
    try { const b = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'base64url'); return b.length >= MIN_SECRET_BYTES ? b : null; } catch { return null; }
  };
  key = read();
  if (key) return key;
  fs.mkdirSync(config.metaRoot, { recursive: true });
  try {
    // exclusive create: a node that lost the race reads the winner's key
    fs.writeFileSync(file, crypto.randomBytes(32).toString('base64url') + '\n', { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  key = read();
  if (!key) throw new Error(`${file} holds no usable key; delete it to have a new one made (marks signed with the old one stop counting) or set ALDINE_ATTESTATION_SECRET`);
  return key;
}

let known: Set<string> | null = null;

/** Records the current key's id among the ids this server has used, once per process. */
function rememberKey(): Set<string> {
  if (known) return known;
  const file = path.join(config.metaRoot, KEYS_FILE);
  let ids: string[] = [];
  try { ids = fs.readFileSync(file, 'utf8').split('\n').map((l) => l.trim()).filter((l) => /^[0-9a-f]{8}$/.test(l)); } catch { /* first key */ }
  known = new Set(ids);
  const id = keyId();
  if (!known.has(id)) {
    known.add(id);
    try { fs.mkdirSync(config.metaRoot, { recursive: true }); fs.appendFileSync(file, `${id}\n`, { mode: 0o600 }); } catch { /* the list is a courtesy for the reason shown, not a check */ }
  }
  return known;
}

/** Test hook: forget the loaded key, as a restart with another key would. */
export function resetKeyForTest(): void { key = null; known = null; }

/** The short id the trailer names its key by. */
export function keyId(): string {
  return crypto.createHash('sha256').update(loadKey()).digest('hex').slice(0, 8);
}

/** `message` without any attestation trailer line, however spelled. */
export function stripAttestation(message: string): string {
  if (!/aldine-attested-by/i.test(message)) return message;
  return message.replace(TRAILER_LINE, '').replace(/\n{3,}/g, '\n\n').replace(/\s+$/, '');
}

export interface AttestedLine { projectId: string; file: string; line: string; tree: string; parent: string }
export interface Trailer { userId: string; keyId: string; mac: string }

function mac(userId: string, a: AttestedLine): string {
  return crypto.createHmac('sha256', loadKey())
    .update(JSON.stringify(['v1', userId, a.projectId, a.file, a.line.replace(/\r$/, ''), a.tree, a.parent]))
    .digest('hex');
}

/** The trailer line for one attested line of a commit with this tree and parent. */
export function attestationTrailer(userId: string, a: AttestedLine): string {
  if (!ID_RE.test(userId)) throw new Error('attester id has characters a trailer cannot carry');
  rememberKey();
  return `${ATTEST_TRAILER}: ${userId} ${keyId()} ${mac(userId, a)}`;
}

/** The well-formed trailers of a commit message: from its last paragraph only, at most MAX_TRAILERS. */
export function parseTrailers(message: string): Trailer[] {
  const body = message.replace(/\s+$/, '');
  const at = body.lastIndexOf('\n\n');
  const last = at < 0 ? body : body.slice(at + 2);
  const out: Trailer[] = [];
  for (const line of last.split('\n')) {
    if (out.length >= MAX_TRAILERS) break;
    const m = PARSE.exec(line.trim());
    if (m) out.push({ userId: m[1], keyId: m[2], mac: m[3] });
  }
  return out;
}

export type Verdict = { userId: string } | { stale: true } | { mismatch: true } | null;

/**
 * Whether one of `trailers` attests this line: the user id; `stale` when a
 * trailer is signed with a key this server used before and no longer has;
 * `mismatch` otherwise (copied from another commit, the line changed, or a
 * key this server never had); null without a trailer.
 */
export function verifyTrailers(trailers: Trailer[], a: AttestedLine): Verdict {
  if (!trailers.length) return null;
  const current = keyId();
  const retired = rememberKey();
  let stale = false;
  for (const t of trailers) {
    if (t.keyId !== current) { if (retired.has(t.keyId)) stale = true; continue; }
    const want = Buffer.from(mac(t.userId, a), 'hex');
    const got = Buffer.from(t.mac, 'hex');
    if (got.length === want.length && crypto.timingSafeEqual(got, want)) return { userId: t.userId };
  }
  return stale ? { stale: true } : { mismatch: true };
}

/** The user id of a trailer in `message` that attests this line, or null. */
export function verifyAttestation(message: string, a: AttestedLine): string | null {
  const v = verifyTrailers(parseTrailers(message), a);
  return v && 'userId' in v ? v.userId : null;
}
