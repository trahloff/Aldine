import type { DataStore, SessionRow } from './db/types.js';

const DAY_MS = 864e5;

/** A number of days from a setting: positive, fractions allowed; `fallback` for nothing or nonsense. */
function days(raw: string | undefined, fallback: number): number {
  const n = Number((raw ?? '').trim() || NaN);
  return Number.isFinite(n) && n > 0 && n <= 3650 ? n : fallback;
}

/**
 * How long a sign-in lasts. A session lasts `idle` from its last renewal
 * (ALDINE_SESSION_IDLE_DAYS, 30), and a request renews one last renewed more
 * than a day before (a tenth of `idle` when that is less), but never past
 * `max` from the sign-in (ALDINE_SESSION_MAX_DAYS, 90): then the person signs
 * in again. The time between renewals keeps browsing from writing the
 * session row on every request. The store is an argument so the conformance
 * suite runs this against every backend.
 */
export function sessionLimits(env: NodeJS.ProcessEnv = process.env): { idle: number; max: number } {
  const max = days(env.ALDINE_SESSION_MAX_DAYS, 90) * DAY_MS;
  return { idle: Math.min(days(env.ALDINE_SESSION_IDLE_DAYS, 30) * DAY_MS, max), max };
}

/**
 * ALDINE_TOKENS_NEED_SIGNIN_DAYS: access tokens and connected assistants of an
 * account are refused once its person has not signed in for that long, and
 * work again after the next sign-in. 0, the default: they do not depend on it.
 */
export const tokensNeedSignInMs = (env: NodeJS.ProcessEnv = process.env): number => days(env.ALDINE_TOKENS_NEED_SIGNIN_DAYS, 0) * DAY_MS;

export function sessionConfigWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  return [['ALDINE_SESSION_MAX_DAYS', '90'], ['ALDINE_SESSION_IDLE_DAYS', '30'], ['ALDINE_TOKENS_NEED_SIGNIN_DAYS', 'no limit']]
    .filter(([name]) => { const raw = (env[name] ?? '').trim(); return !!raw && days(raw, -1) < 0 && !(name === 'ALDINE_TOKENS_NEED_SIGNIN_DAYS' && Number(raw) === 0); })
    .map(([name, fallback]) => `[aldine] ${name}=${JSON.stringify(env[name]!.trim().slice(0, 40))} is not a number of days above 0; using ${fallback}`);
}

/** The expiry of a session signed in at `now`. */
export const firstExpiry = (now: number) => now + sessionLimits().idle;

/** Over at `now`: past its expiry, or older than the setting allows, which may have been lowered since it was stored. */
export const sessionOver = (s: SessionRow, now: number) => s.exp < now || s.createdAt + sessionLimits().max < now;

/** The expiry `s` gets when used at `now`, or null when it is not due:
 *  over, renewed lately, or at the cap. The last renewal is `idle` before the
 *  expiry it set; when the cap cut that expiry short, no later one can be
 *  greater. */
export function renewal(s: SessionRow, now: number): number | null {
  if (sessionOver(s, now)) return null;
  const { idle, max } = sessionLimits();
  const exp = Math.min(now + idle, s.createdAt + max);
  const renewedAt = s.exp - idle;
  return exp > s.exp && now - renewedAt > Math.min(DAY_MS, idle / 10) ? exp : null;
}

/** Renew `s`, the row of `sid` as read for a request at `now`, when it is
 *  due. Returns the new expiry, or null when nothing was written: not due,
 *  or the session ended since it was read, which leaves it ended. */
export async function renewIfDue(store: DataStore, sid: string, s: SessionRow, now: number): Promise<number | null> {
  const exp = renewal(s, now);
  if (exp === null) return null;
  // A bookkeeping write never fails the request it rides on.
  return (await store.renewSession(sid, exp).catch(() => false)) ? exp : null;
}
