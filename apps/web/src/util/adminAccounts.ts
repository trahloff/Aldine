import type { AdminUserRow } from '../api';

/** Every way the account signs in, in the server's words ("Password", "ORCID"). */
export const signInMethodsOf = (u: AdminUserRow): string[] => u.signInMethods ?? [u.signIn];

const list = new Intl.ListFormat('en', { type: 'disjunction' });

/** "Signs in with a password or ORCID". */
export function signsInWith(u: AdminUserRow): string {
  return `Signs in with ${list.format(signInMethodsOf(u).map((m) => (m === 'Password' ? 'a password' : m)))}`;
}

/** The account's projects take up its storage limit or more. */
export const overStorage = (u: AdminUserRow): boolean => !!u.storageLimitBytes && u.storageBytes !== undefined && u.storageBytes >= u.storageLimitBytes;

/** How a control names the account: its name, and the address where there is one. */
export const accountName = (u: AdminUserRow): string => (u.email ? `${u.name} (${u.email})` : u.name);

/** Lower case without accents, so "jose" finds "José". */
const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

/** The accounts whose name or addresses (further ones included) hold every word of `query`, in their order. */
export function filterAccounts(users: AdminUserRow[], query: string): AdminUserRow[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return users;
  return users.filter((u) => {
    const hay = fold([u.name, u.email ?? '', ...(u.emails ?? []).map((e) => e.email)].join(' '));
    return words.every((w) => hay.includes(w));
  });
}

export type AccountSortKey = 'name' | 'joined' | 'seen' | 'projects' | 'compile' | 'storage';
export interface AccountSort { key: AccountSortKey; desc: boolean }

/** What a column sorts by first, before the person clicks it again: names
 *  A to Z, everything else largest or newest first. */
export const firstDirection = (key: AccountSortKey): boolean => key !== 'name';

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const time = (iso?: string): number => (iso ? Date.parse(iso) || 0 : 0);

/** One account's value under `key`; an account never seen sorts as the oldest. */
function valueOf(u: AdminUserRow, key: AccountSortKey): number {
  switch (key) {
    case 'joined': return time(u.createdAt);
    case 'seen': return time(u.lastSeenAt);
    case 'projects': return u.projects;
    case 'compile': return u.compileSecondsThisMonth;
    case 'storage': return u.storageBytes ?? -1;
    default: return 0;
  }
}

/** Accounts waiting for approval first, each group in `sort` order, or in
 *  the server's order (oldest first) without one. Ties keep the server's order. */
export function sortAccounts(users: AdminUserRow[], sort: AccountSort | null): AdminUserRow[] {
  const rank = new Map(users.map((u, i) => [u.id, i]));
  const cmp = (a: AdminUserRow, b: AdminUserRow): number => {
    const waiting = Number(!!b.awaitingApproval) - Number(!!a.awaitingApproval);
    if (waiting) return waiting;
    if (sort) {
      const d = sort.key === 'name'
        ? collator.compare(a.name, b.name) || collator.compare(a.email ?? '', b.email ?? '')
        : valueOf(a, sort.key) - valueOf(b, sort.key);
      if (d) return sort.desc ? -d : d;
    }
    return rank.get(a.id)! - rank.get(b.id)!;
  };
  return [...users].sort(cmp);
}
