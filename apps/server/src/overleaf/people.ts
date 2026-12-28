import { isEmailAddress } from '../invites.js';
import type { SourceUser } from './source.js';
import type { Person } from './review.js';

/**
 * Which account here each person of Overleaf gets. The address decides, and
 * only one that Aldine had confirmed: whoever types a colleague's address at
 * sign-up must not receive that colleague's projects.
 */

export interface ExistingUser { id: string; email: string | null; name: string; pending: boolean; provider: string | null; disabled: boolean; commitEmail: string | null; further: string[] }

export interface Account {
  overleaf: SourceUser;
  state: 'existing' | 'new' | 'unusable';
  /** The account here; set for a new one once it was made. */
  id?: string;
  /** The address a share list names the person by. */
  email: string;
  name: string;
  commitEmail?: string;
  /** Nobody can sign in to it until an administrator enables it. */
  disabled?: boolean;
  /** Made by this run. */
  made?: true;
  /** Why there is no account, or what to know about the one there is. */
  note?: string;
  /** The account was here before the move, and its name is not the one Overleaf has. */
  otherName?: true;
}

const words = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).sort().join(' ');
/** Anybody can type a free address into Overleaf's settings: a person with another name may be another person. */
function otherName(u: SourceUser, here: ExistingUser): Partial<Account> {
  if (!u.name || words(u.name) === words(here.name)) return {};
  return { otherName: true, note: `“${u.name}” in Overleaf, “${here.name}” here${u.confirmed ? '' : '; Overleaf never confirmed the address'}. Is it the same person?${here.disabled ? ' The account here is disabled.' : ''}` };
}

/** What the runs so far know of the accounts: by Overleaf id, the account here. */
export interface Known {
  id: string;
  /** Written down, but not made yet when the run ended. */
  planned?: true;
  /** The move made it, so it follows Overleaf until the last run. */
  made?: true;
  /** Overleaf had it suspended or deleted at the last run. */
  shut?: true;
}

export class People {
  readonly accounts = new Map<string, Account>();
  private names: Map<string, string>;
  private hereById: Map<string, ExistingUser>;

  constructor(users: SourceUser[], existing: ExistingUser[], private known: Record<string, Known> = {}) {
    const byId = this.hereById = new Map(existing.map((u) => [u.id, u]));
    const byEmail = new Map<string, ExistingUser>();
    for (const u of existing) for (const e of u.further) byEmail.set(e, u);
    for (const u of existing) if (u.email) byEmail.set(u.email, u);
    // Of several with one address, one is that person here: who has the account already, else the oldest.
    const first = new Map<string, SourceUser>();
    const has = (u: SourceUser) => byId.has(this.known[u.id]?.id ?? '');
    for (const u of users) {
      if (u.deleted) continue;
      const other = first.get(u.email);
      if (!other || (has(u) !== has(other) ? has(u) : u.id < other.id)) first.set(u.email, u);
    }
    // Accounts that are somebody's already, and those of people who are gone from Overleaf: with the same address again, it is that person.
    const holds = new Map<string, SourceUser>();
    for (const u of users) if (!u.deleted && has(u)) holds.set(this.known[u.id].id, u);
    const left = new Set(Object.values(this.known).filter((k) => k.made && !holds.has(k.id)).map((k) => k.id));
    for (const u of users) {
      if (u.deleted) continue;
      const name = u.name || u.email.split('@')[0] || 'Unnamed';
      const make = (state: Account['state'], more: Partial<Account> = {}) => { this.accounts.set(u.id, { overleaf: u, state, email: u.email, name, ...more }); };
      const before = this.known[u.id];
      const known = byId.get(before?.id ?? '');
      const here = known ?? byEmail.get(u.email);
      const holder = first.get(u.email)!;
      if (!isEmailAddress(u.email)) make('unusable', { note: 'The address in Overleaf is not a complete email address.' });
      else if (holder !== u && !known) make('unusable', { note: `Another account in Overleaf has this address too, that of ${holder.name || holder.id}. Give one of them another address in Overleaf, then make the dump and run the move again.` });
      else if (here && !known && holds.has(here.id)) make('unusable', { note: `The account here with this address is that of ${holds.get(here.id)!.name || holds.get(here.id)!.email}, who has another address in Overleaf now. Change the address of that account here, then run the move again.` });
      else if (here?.pending && !known && !left.has(here.id)) make('unusable', { note: 'Somebody made an account here with this address and never confirmed it. Confirm or delete that account, then run the move again.' });
      else if (here) {
        make('existing', {
          id: here.id, name: here.name, email: here.email ?? u.email, ...(here.commitEmail ? { commitEmail: here.commitEmail } : {}),
          ...(here.disabled ? { disabled: true, note: 'The account here is disabled.' } : {}), ...(before?.made ? {} : otherName(u, here)),
        });
      }
      else if (before && !before.planned) make('unusable', { note: 'The account was deleted here since the last run.' });
      else make('new', u.suspended ? { disabled: true, note: 'Suspended in Overleaf. The account here is disabled until an administrator enables it.' } : {});
    }
    this.names = new Map(users.map((u) => [u.id, u.name || u.email.split('@')[0]]));
  }

  /** The account here of somebody an earlier run brought, also when Overleaf has deleted them since. */
  account(id: string): { id: string; email: string | null; name: string } | null {
    const a = this.accounts.get(id);
    return (a?.id ? { id: a.id, email: a.email, name: a.name } : null) ?? this.hereById.get(this.known[id]?.id ?? '') ?? null;
  }

  usable(id: string): Account | null {
    const a = this.accounts.get(id);
    return a && a.state !== 'unusable' ? a : null;
  }

  /** Who wrote something: the account here, else the name Overleaf has. */
  person(id: string | null): Person {
    // The word is Overleaf's own for somebody who came by a link without an account.
    if (id === null || id === 'anonymous-user') return { name: 'Anonymous' };
    const a = this.accounts.get(id);
    if (a) return { name: a.name, ...(a.id && a.state !== 'unusable' ? { id: a.id } : {}) };
    // Deleted there since an earlier run: what they wrote stays theirs.
    const here = this.account(id);
    return here ? { name: here.name, id: here.id } : { name: this.names.get(id) || 'Former Overleaf user' };
  }
}
