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
