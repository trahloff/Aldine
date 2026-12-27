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
}

export class People {
  readonly accounts = new Map<string, Account>();
  private names: Map<string, string>;

  constructor(users: SourceUser[], existing: ExistingUser[], private known: Record<string, string> = {}) {
    const byId = new Map(existing.map((u) => [u.id, u]));
    const byEmail = new Map<string, ExistingUser>();
    for (const u of existing) for (const e of u.further) byEmail.set(e, u);
    for (const u of existing) if (u.email) byEmail.set(u.email, u);
    const taken = new Set<string>();
    for (const u of users) {
      if (u.deleted) continue;
      const name = u.name || u.email.split('@')[0] || 'Unnamed';
      const make = (state: Account['state'], more: Partial<Account> = {}) => { this.accounts.set(u.id, { overleaf: u, state, email: u.email, name, ...more }); };
      const before = this.known[u.id] ?? '';
      const here = byId.get(before.replace(/^\+/, '')) ?? byEmail.get(u.email);
      const ours = !!here && before.replace(/^\+/, '') === here.id;
      if (!isEmailAddress(u.email)) make('unusable', { note: 'The address in Overleaf is not a complete email address.' });
      else if (here?.pending && !ours) make('unusable', { note: 'Somebody made an account here with this address and never confirmed it. Confirm or delete that account, then run the move again.' });
      else if (here) make('existing', { id: here.id, name: here.name, email: here.email ?? u.email, ...(here.commitEmail ? { commitEmail: here.commitEmail } : {}), ...(here.disabled ? { disabled: true, note: 'The account here is disabled.' } : {}) });
      else if (before && !before.startsWith('+')) make('unusable', { note: 'The account was deleted here since the last run.' });
      else if (taken.has(u.email)) make('unusable', { note: 'Two accounts in Overleaf have this address.' });
      else { taken.add(u.email); make('new', u.suspended ? { disabled: true, note: 'Suspended in Overleaf. The account here is disabled until an administrator enables it.' } : {}); }
    }
    this.names = new Map(users.map((u) => [u.id, u.name || u.email.split('@')[0]]));
  }

  usable(id: string): Account | null {
    const a = this.accounts.get(id);
    return a && a.state !== 'unusable' ? a : null;
  }

  /** Who wrote something: the account here, else the name Overleaf has. */
  person(id: string | null): Person {
    if (id === null) return { name: 'Anonymous' };
    const a = this.accounts.get(id);
    if (a) return { name: a.name, ...(a.id && a.state !== 'unusable' ? { id: a.id } : {}) };
    return { name: this.names.get(id) || 'Former Overleaf user' };
  }
}
