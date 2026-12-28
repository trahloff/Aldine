import { addressKey } from './ratelimit.js';

/**
 * One log line per sign-in, refused sign-in, sign-out and change of password
 * (deploy/README.md, "The sign-in log"). It names the account by its id, and
 * nobody when no account has the typed address: what people type there can be
 * a password. Never a secret, never free text from a request or a provider.
 */

/** Why a sign-in was refused, as the log says it. */
export type SignInRefusal =
  | 'unknown-account' | 'wrong-password' | 'disabled' | 'awaiting-approval'
  /** Too many tries: at most one line a minute for each address, or a flood of tries would push older lines out of the log. */
  | 'too-many-tries'
  /** The identity provider said no, or the person cancelled there. */
  | 'provider-refused'
  /** The provider's answer did not hold: signature, expiry, group, address. */
  | 'provider-answer'
  /** The browser came back without the sign-in it started. */
  | 'state'
  /** The provider knows the person, but the account cannot be theirs. */
  | 'account-conflict';

const refusals = new WeakMap<object, { reason: SignInRefusal; account?: string }>();
/** Marks an error with the reason the log gives, which the person is not told. */
export function refusedBecause<E extends Error>(err: E, reason: SignInRefusal, account?: string): E {
  refusals.set(err, { reason, account });
  return err;
}
export const refusalOf = (err: unknown): { reason: SignInRefusal; account?: string } | undefined => (err instanceof Error ? refusals.get(err) : undefined);

type AddressMode = 'short' | 'full' | 'none';
const mode = (env: NodeJS.ProcessEnv): AddressMode | null => {
  const v = (env.ALDINE_SIGNIN_LOG_ADDRESS || '').trim().toLowerCase();
  return v === '' ? 'short' : v === 'short' || v === 'full' || v === 'none' ? v : null;
};
export const signInLogWarnings = (env: NodeJS.ProcessEnv = process.env): string[] => (mode(env) ? []
  : [`[aldine] ALDINE_SIGNIN_LOG_ADDRESS=${JSON.stringify(env.ALDINE_SIGNIN_LOG_ADDRESS!.trim().slice(0, 40))} is not "short", "full" or "none"; using "short"`]);

/** The client address as logged: `short` drops what tells one connection from its neighbours (an IPv4 /24, an IPv6 /48). */
export function loggedAddress(ip: string | undefined, env: NodeJS.ProcessEnv = process.env): string | null {
  const m = mode(env) ?? 'short';
  if (m === 'none' || !ip) return null;
  const key = addressKey(ip); // IPv4, also when mapped into IPv6, or an IPv6 /64
  const v4 = /^(\d+\.\d+\.\d+)\.\d+$/.exec(key);
  if (v4) return m === 'full' ? key : `${v4[1]}.0/24`;
  if (!key.endsWith('::/64')) return null;
  return m === 'full' ? ip.split('%')[0].toLowerCase() : `${key.split(':').slice(0, 3).join(':')}::/48`;
}

const LIMITED_EVERY_MS = 60_000;
const limitedAt = new Map<string, number>();
function saidLately(key: string, now: number): boolean {
  if (now - (limitedAt.get(key) ?? -Infinity) < LIMITED_EVERY_MS) return true;
  if (limitedAt.size >= 1000) for (const [k, at] of limitedAt) if (now - at >= LIMITED_EVERY_MS) limitedAt.delete(k);
  limitedAt.set(key, now);
  return false;
}

type Request = { ip?: string };
/** `method`: `password`, or the id of the provider. */
type Event =
  | { event: 'signed-in' | 'signed-up'; account: string; method: string }
  | { event: 'refused'; reason: SignInRefusal; account?: string; method: string }
  | { event: 'signed-out' | 'password-changed' | 'password-reset'; account: string };

export function logSignIn(req: Request, e: Event, now = Date.now()): void {
  if (e.event === 'refused' && e.reason === 'too-many-tries' && saidLately(req.ip ? addressKey(req.ip) : '', now)) return;
  const from = loggedAddress(req.ip);
  console.log(`[aldine] sign-in ${[
    e.event,
    ...('reason' in e ? [`reason=${e.reason}`] : []),
    `account=${e.account ?? 'unknown'}`,
    ...('method' in e ? [`method=${e.method}`] : []),
    ...(from ? [`from=${from}`] : []),
  ].join(' ')}`);
}

/** The line for a refused sign-in, from the error that refused it. */
export function logRefusal(req: Request, method: string, err: unknown, otherwise: SignInRefusal): void {
  logSignIn(req, { event: 'refused', method, ...(refusalOf(err) ?? { reason: otherwise }) });
}
