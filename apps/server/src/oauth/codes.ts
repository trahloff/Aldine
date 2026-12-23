import crypto from 'node:crypto';

/**
 * Authorization codes. In memory on purpose: a code lives 10 minutes and is
 * exchanged by the same client seconds later, so the single-node deployment
 * shape (the documented one) needs no shared store. A multi-node deployment
 * behind a load balancer would need this map in Redis/Postgres — the
 * exchange can land on a different node than the consent did.
 *
 * Codes are keyed by SHA-256 digest, never plaintext, and a consumed code
 * stays in the map (marked used) until its TTL so a second presentation can
 * be recognised as reuse and the tokens it produced revoked (RFC 6749 §4.1.2).
 */

export const CODE_TTL_MS = 10 * 60 * 1000;

export interface CodeGrant {
  clientId: string;
  clientName: string;
  redirectUri: string;
  codeChallenge: string;
  /** RFC 8707 resource the client asked for, null when it sent none. */
  resource: string | null;
  scope: string;
  userId: string;
  projectIds: string[] | null;
  /** The browser session that consented. A new password or a disabled account
   *  ends it in the store every server shares, and this code with it: the
   *  server that did so cannot drop codes another one holds. */
  session?: string;
}

interface CodeEntry extends CodeGrant {
  hash: string;
  exp: number;
  /** Set on first exchange: the token family the code produced. */
  usedFamily: string | null;
  /** A replay landed while the first exchange was still minting (family unknown then). */
  reusedWhilePending: boolean;
}

const codes = new Map<string, CodeEntry>();
let sweeper: NodeJS.Timeout | null = null;

const digest = (code: string) => crypto.createHash('sha256').update(code).digest('hex');

function sweep(now = Date.now()): void {
  for (const [k, v] of codes) if (v.exp <= now) codes.delete(k);
}

function ensureSweeper(): void {
  if (sweeper) return;
  sweeper = setInterval(() => sweep(), 60_000);
  sweeper.unref?.();
}

/** Issue a fresh code for a consented grant. Returns the plaintext code (sent once, in the redirect). */
export function issueCode(grant: CodeGrant, now = Date.now()): string {
  ensureSweeper();
  sweep(now);
  const code = crypto.randomBytes(32).toString('base64url');
  const hash = digest(code);
  codes.set(hash, { ...grant, hash, exp: now + CODE_TTL_MS, usedFamily: null, reusedWhilePending: false });
  return code;
}

export type ConsumeResult =
  | { status: 'ok'; grant: CodeGrant; markUsed: (family: string) => boolean }
  | { status: 'reused'; family: string }
  | { status: 'unknown' };

/**
 * Look a code up for exchange. `ok` hands back the grant plus a callback the
 * caller invokes once tokens are minted (recording the family for reuse
 * detection — it returns true when a replay already landed meanwhile, and the
 * caller must then revoke the family itself); an already-exchanged code
 * reports `reused` with the family to revoke; expired and unknown codes are
 * indistinguishable.
 */
export function consumeCode(code: string, now = Date.now()): ConsumeResult {
  const key = digest(code);
  const entry = codes.get(key);
  if (!entry || entry.exp <= now) { if (entry) codes.delete(key); return { status: 'unknown' }; }
  // The lookup above is a hash-map probe; re-compare the stored digest
  // constant-time so equality never rides on string comparison timing.
  const a = Buffer.from(entry.hash, 'hex'), b = Buffer.from(key, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { status: 'unknown' };
  if (entry.usedFamily !== null) {
    if (entry.usedFamily === '') entry.reusedWhilePending = true;
    return { status: 'reused', family: entry.usedFamily };
  }
  // Burn the code before any async work so two concurrent exchanges can't both
  // succeed; '' means "exchanged, no family recorded (yet)".
  entry.usedFamily = '';
  const { hash: _h, exp: _exp, usedFamily: _u, reusedWhilePending: _r, ...grant } = entry;
  return { status: 'ok', grant, markUsed: (family) => { entry.usedFamily = family; return entry.reusedWhilePending; } };
}

/** Drop every code issued to the user: none may be exchanged once their credentials were revoked. */
export function discardCodesForUser(userId: string): void {
  for (const [k, v] of codes) if (v.userId === userId) codes.delete(k);
}

/** When each user's credentials were last revoked, for the reason
 *  removedClients is kept; `running` counts revocations not finished, and
 *  `nth` is the last finished one's place among all of them. */
const revokedUsers = new Map<string, { at: number; nth: number; running: number }>();
let revocations = 0;
/** How many revocations have finished: what userRevokedSince counts from. */
export const revocationsSoFar = (): number => revocations;

/**
 * Runs `revoke`, which ends every credential of the user in the store. On
 * Postgres a row committed while its statement runs is not in what the
 * statement sees, so whoever mints asks userRevokedSince afterwards.
 */
export async function whileRevoking(userId: string, revoke: () => Promise<void>): Promise<void> {
  for (const [k, r] of revokedUsers) if (!r.running && Date.now() - r.at > CODE_TTL_MS) revokedUsers.delete(k);
  const r = revokedUsers.get(userId) ?? { at: 0, nth: 0, running: 0 };
  revokedUsers.set(userId, r);
  r.running++;
  discardCodesForUser(userId);
  try { await revoke(); } finally { r.running--; r.at = Date.now(); r.nth = ++revocations; }
}

/** Whether the user's credentials are being revoked, or were after `since` (a revocationsSoFar() value). */
export function userRevokedSince(userId: string, since: number): boolean {
  const r = revokedUsers.get(userId);
  return !!r && (r.running > 0 || r.nth > since);
}

/** When an administrator removed each client, kept for one code lifetime:
 *  an exchange that began before the removal and mints after it has to learn
 *  of it (clientRemovedSince). Per process, like the codes themselves. */
const removedClients = new Map<string, number>();

/**
 * An administrator removed the client: no code issued to it may be exchanged
 * any more. Codes live in this process, so on a multi-node deployment a code
 * issued by another node survives; the connection it makes shows on the
 * admin page again and can be removed there.
 */
export function discardCodesForClient(clientId: string, now = Date.now()): void {
  for (const [k, v] of codes) if (v.clientId === clientId) codes.delete(k);
  for (const [k, at] of removedClients) if (now - at > CODE_TTL_MS) removedClients.delete(k);
  removedClients.set(clientId, now);
}

/** Whether the client was removed at or after `since` (a Date.now() value). */
export function clientRemovedSince(clientId: string, since: number): boolean {
  const at = removedClients.get(clientId);
  return at !== undefined && at >= since;
}

/** Test hook: drop every outstanding code. */
export function resetCodesForTests(): void {
  codes.clear();
  removedClients.clear();
  revokedUsers.clear();
}
