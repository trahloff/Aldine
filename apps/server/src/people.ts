import { AUTH_ENABLED, findAccountByAddress, pub } from './auth.js';
import { avatarVersion } from './avatars.js';
import { canEdit, roleOf } from './authz.js';
import { db } from './db/index.js';
import { earlierNames, hasEarlierNames } from './earliernames.js';
import type { Comment, ProjectMeta, User } from './db/types.js';
import { isOrcidId } from './invites.js';
import { isGuestId, linksOf } from './sharelinks.js';

/**
 * The people a review comment can @mention or be assigned to: every account
 * that can open the project now. That is the owner, the accounts its share
 * entries name, the accounts that came in through a share link, and anyone
 * who already wrote in a thread (a visitor of the project's address link is
 * recorded nowhere else). Guests have no account to notify, so never.
 * Names only: the share entries are the owner's private list of addresses.
 */
export interface Person { id: string; name: string; /** Set for someone who can open the project but not change its files. */ canEdit?: false }

const MAX_PEOPLE = 500;

/** Whether the account can answer the project's open decisions now. */
export async function canDecide(meta: ProjectMeta, userId: string): Promise<boolean> {
  const u = await db().getUser(userId);
  return !!u && !u.disabledAt && canEdit(meta, pub(u));
}

async function accountFor(entry: string): Promise<User | null> {
  if (isOrcidId(entry)) return db().findUserBySubject(`orcid:${entry.toUpperCase()}`);
  return findAccountByAddress(entry.toLowerCase());
}

export async function projectPeople(meta: ProjectMeta, threads?: Comment[]): Promise<Person[]> {
  if (!AUTH_ENABLED || !meta.ownerId) return [];
  const ids = new Set<string>([meta.ownerId]);
  for (const l of linksOf(meta)) for (const m of l.members ?? []) if (!isGuestId(m.id)) ids.add(m.id);
  for (const c of threads ?? await db().loadComments(meta.id)) {
    if (c.authorId) ids.add(c.authorId);
    for (const r of c.replies) if (r.authorId) ids.add(r.authorId);
  }
  const users = new Map<string, User>();
  for (const entry of meta.share?.collaborators ?? []) {
    const u = await accountFor(entry).catch(() => null);
    if (u) users.set(u.id, u);
  }
  for (const id of ids) {
    if (users.has(id) || isGuestId(id)) continue;
    const u = await db().getUser(id).catch(() => null);
    if (u) users.set(u.id, u);
  }
  const people: Person[] = [];
  for (const u of users.values()) {
    if (u.disabledAt || roleOf(meta, pub(u)) === null) continue;
    people.push({ id: u.id, name: u.name || 'Unnamed', ...(canEdit(meta, pub(u)) ? {} : { canEdit: false as const }) });
    if (people.length >= MAX_PEOPLE) break;
  }
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

/** `earlierNames` of an account, without those someone else in the project has now. */
export async function earlierNamesHere(meta: ProjectMeta | Promise<ProjectMeta>, userId: string): Promise<ReturnType<typeof earlierNames>> {
  if (!hasEarlierNames(userId)) return () => false;
  return earlierNames(userId, (await projectPeople(await meta)).filter((p) => p.id !== userId).map((p) => p.name));
}

/** An entry of the share list with an account: how the owner's Share dialog
 *  shows the person (`avatar` as /api/users/:id/avatar takes it). */
export interface Collaborator { entry: string; name: string; avatar?: string }

/** The owner's own list, so the entries may be named next to their accounts. */
export async function collaboratorAccounts(meta: ProjectMeta): Promise<Collaborator[]> {
  if (!AUTH_ENABLED) return [];
  const out: Collaborator[] = [];
  for (const entry of meta.share?.collaborators ?? []) {
    const u = await accountFor(entry).catch(() => null);
    if (!u || u.disabledAt) continue;
    const v = avatarVersion(u.id);
    out.push({ entry, name: u.name || entry, ...(v ? { avatar: `${u.id}/${v}` } : {}) });
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whom `text` @mentions, as a test on one of `people`: a whole name (not "@Al"
 *  inside "@Alice"), and at each place the longest that fits, so `people` is
 *  everyone in the project. The web has the same rule (MentionTextarea.tsx). */
export function namedIn(text: string, people: Person[]): (p: Person) => boolean {
  const names = [...new Set(people.map((p) => p.name.normalize('NFC')))].filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return () => false;
  const at = new RegExp(`@(${names.map(escape).join('|')})(?![\\p{L}\\p{N}\\p{M}])`, 'gu');
  const found = new Set([...text.normalize('NFC').matchAll(at)].map((m) => m[1]));
  return (p) => found.has(p.name.normalize('NFC'));
}

/** The ids in `requested` that name one of `people` and whose `@Name` the
 *  text still carries, in order, at most `max`. */
export function mentionedIn(text: string, requested: unknown, people: Person[], max = 20): string[] {
  if (!Array.isArray(requested)) return [];
  const byId = new Map(people.map((p) => [p.id, p]));
  const named = namedIn(text, people);
  const out: string[] = [];
  for (const id of requested) {
    const p = typeof id === 'string' ? byId.get(id) : undefined;
    if (!p || out.includes(p.id) || !named(p)) continue;
    out.push(p.id);
    if (out.length >= max) break;
  }
  return out;
}

/** The `mentions` of a text that was edited from `before` to `after`: without
 *  those it no longer names. An account the old text does not name either (it
 *  was renamed since, or left the project) stays. */
export function mentionsAfterEdit(mentions: string[], before: string, after: string, people: Person[]): string[] {
  const [was, is] = [namedIn(before, people), namedIn(after, people)];
  return mentions.filter((id) => {
    const p = people.find((x) => x.id === id);
    return !p || is(p) || !was(p);
  });
}
