import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { trustProxyOff } from './util.js';
import { db } from './db/index.js';
import type { EmailPending, TokenRecord, TourRecord, User } from './db/types.js';
import { config } from './config.js';
import { refusedBecause } from './signinlog.js';
import * as mail from './email.js';
import { providers, type OAuthProfile } from './oauth.js';
import { DEFAULT_LABEL as OIDC_DEFAULT_LABEL } from './oidc.js';
import { DEFAULT_LDAP_LABEL, ldapNamesAdmins } from './ldap.js';
import { samlNamesAdmins } from './saml.js';
import { discardCodesForUser, whileRevoking } from './oauth/codes.js';
import { subkey } from './output-signing.js';
import { firstExpiry, renewIfDue, sessionLimits, sessionOver, tokensNeedSignInMs } from './sessions.js';
import { avatarVersion, removeAvatar } from './avatars.js';
import { forgetNames, rememberName } from './earliernames.js';
import { removeAllPersonalRepos } from './templaterepos.js';
import { confirmedAddresses, recipientKeys, stateOf, isEmailAddress } from './invites.js';

/** A provider's name for use inside a sentence ("sign in with single sign-on"). */
const providerLabel = (id: string) => {
  const label = providers.find((p) => p.id === id)?.label ?? id;
  if (label === DEFAULT_LDAP_LABEL) return `your ${label.toLowerCase()}`;
  return label === OIDC_DEFAULT_LABEL ? label.toLowerCase() : label;
};

/**
 * Optional, env-gated auth (AUTH_ENABLED=1). When off, every request is
 * anonymous with full access and none of this runs — the single-tenant default.
 *
 * Persistence goes through the DataStore (JSON or Postgres); this module owns
 * only the security logic: scrypt hashing, revocable sessions, reset tokens,
 * and cookie shaping.
 */

/**
 * AUTH_ENABLED as an on/off switch, case-insensitive: 1/true/yes/on, or
 * 0/false/no/off/unset/empty. Anything else throws: a misspelt "on" must stop
 * the server, never leave every project open to whoever reaches it.
 */
export function parseAuthEnabled(raw: string | undefined): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(v)) return true;
  if (['', '0', 'false', 'no', 'off'].includes(v)) return false;
  throw new Error(`AUTH_ENABLED=${JSON.stringify(String(raw).slice(0, 40))} is not a value Aldine knows. Use 1 to turn accounts on, or leave it unset (or 0) for a single-tenant server without sign-in.`);
}
export const AUTH_ENABLED = (() => {
  try {
    return parseAuthEnabled(process.env.AUTH_ENABLED);
  } catch (err) {
    console.error(`[aldine] ${(err as Error).message}`);
    process.exit(1);
  }
})();

/** The boot lines on accounts: always one saying whether they are on, and a
 *  warning when they are off but ALDINE_PUBLIC_URL names a host other than
 *  this machine, or TRUST_PROXY says a reverse proxy serves it to others. */
export function authBootLines(env: NodeJS.ProcessEnv = process.env, on = parseAuthEnabled(env.AUTH_ENABLED)): { info: string; warning: string | null } {
  if (on) return { info: '[aldine] accounts: on (AUTH_ENABLED)', warning: null };
  const info = '[aldine] accounts: off. Everyone who reaches this server can open, change and delete every project';
  let host = '';
  try { host = env.ALDINE_PUBLIC_URL ? new URL(env.ALDINE_PUBLIC_URL).hostname.replace(/^\[|\]$/g, '') : ''; } catch { /* not a URL */ }
  const loopback = !host || host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127\./.test(host);
  const proxied = !trustProxyOff(env.TRUST_PROXY);
  if (loopback && !proxied) return { info, warning: null };
  const where = !loopback ? `ALDINE_PUBLIC_URL is ${host}` : 'TRUST_PROXY says a reverse proxy serves it';
  return { info, warning: `[aldine] WARNING: accounts are off, but ${where}. Anyone who can reach it can read and change every project. Set AUTH_ENABLED=1 unless only you can reach this server.` };
}
/** SSO-only mode: disable all password endpoints (register/login/reset/change) — sign-in is exclusively via a configured OAuth provider. */
export const SSO_ONLY = process.env.ALDINE_SSO_ONLY === '1' || process.env.ALDINE_SSO_ONLY === 'true';
/**
 * Instance administrators, by email (ALDINE_ADMIN_EMAILS, comma-separated).
 * Env rather than a role column: the operator who controls the process
 * controls admin, there is no bootstrap problem on a fresh install, and it
 * needs no migration on either datastore. Compared case-insensitively.
 */
export const ADMIN_EMAILS = new Set(
  (process.env.ALDINE_ADMIN_EMAILS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
);

/**
 * Who may create an account (ALDINE_SIGNUP). `open`, the default: anyone who
 * reaches the server. `approval`: every account created from then on waits
 * until an administrator approves it on /admin, unless an open invitation
 * names its confirmed address or ORCID iD (admittedByInvitation); accounts
 * that already exist are not touched. Any other value means `approval`, the stricter of the two,
 * and is warned about at boot (as OIDC_EMAIL_VERIFIED falls back to `require`).
 */
export type SignupMode = 'open' | 'approval';
export function signupMode(env: NodeJS.ProcessEnv = process.env): SignupMode {
  const v = (env.ALDINE_SIGNUP || '').trim().toLowerCase();
  return v === '' || v === 'open' ? 'open' : 'approval';
}
export const SIGNUP_MODE = signupMode();

/** Boot warnings: an ALDINE_SIGNUP value it does not know, and approval
 *  that cannot work (no accounts at all, or nobody to approve). */
export function signupConfigWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env.ALDINE_SIGNUP || '').trim();
  const out: string[] = [];
  if (raw && raw.toLowerCase() !== 'open' && raw.toLowerCase() !== 'approval') {
    out.push(`[aldine] ALDINE_SIGNUP=${JSON.stringify(raw.slice(0, 40))} is neither "open" nor "approval"; using "approval"`);
  }
  if (signupMode(env) !== 'approval') return out;
  let accounts = false;
  try { accounts = parseAuthEnabled(env.AUTH_ENABLED); } catch { /* refused at boot */ }
  if (!accounts) {
    out.push('[aldine] ALDINE_SIGNUP=approval has no effect: AUTH_ENABLED is off, so there are no accounts and everyone who reaches this server can use it');
  } else if (!(env.ALDINE_ADMIN_EMAILS || '').split(',').some((s) => s.trim())) {
    out.push('[aldine] ALDINE_SIGNUP=approval, but ALDINE_ADMIN_EMAILS is empty: new accounts wait for an approval nobody can give. Add your address to ALDINE_ADMIN_EMAILS and restart');
  }
  return out;
}

/**
 * The account waits for an administrator's approval: it was created disabled
 * under ALDINE_SIGNUP=approval and nobody has enabled it since. No column of
 * its own: such an account has disabledAt equal to createdAt, which Disable
 * on /admin never writes (disableAccount stamps a later moment). Both datastores keep
 * the two as the same ISO string.
 */
export const awaitingApproval = (u: { createdAt: string; disabledAt?: string }) => !!u.disabledAt && u.disabledAt === u.createdAt;

export const COOKIE = 'aldine_session';
// Scoped to the base path so a neighbouring app on the same host never sees it.
export const COOKIE_PATH = config.basePath || '/';
const RESET_TTL_MS = 60 * 60 * 1000; // 1 hour
export const CONFIRM_TTL_DAYS = 7;

export type { User } from './db/types.js';
/** `emailPending` is present (true) only while a password sign-up has not
 *  confirmed its address; isMember and isAdmin then ignore the address. */
/** `avatar`: version of the stored profile picture, served at /api/users/:id/avatar. */
/** `commitEmail`: the account's own commit author address. Only for the
 *  person themself (their /api/auth/me) and the commits their requests make. */
/** `guest`: someone without an account, here on one project's share link
 *  (guest.ts); never set for an account. */
/** `commentMail`: 'off' when the person turned off mention and assignment
 *  emails. Like `commitEmail`, only for the person themself. */
/** `tour`: how far the person got through the onboarding tour; only for the person themself. */
/** `emails`: the account's confirmed further addresses (lowercased). Share
 *  entries and invitations naming one are the account's; only for the person
 *  themself and the checks their requests meet. */
export interface PublicUser { id: string; email: string | null; name: string; provider?: string; orcid?: string; emailPending?: true; emails?: string[]; avatar?: string; commitEmail?: string; commentMail?: 'off'; tour?: TourRecord; groupAdmin?: true; guest?: true }

/** Session and OAuth-state cookies get the Secure flag when the deployment is HTTPS. */
export const SECURE_COOKIES = (process.env.ALDINE_PUBLIC_URL || '').startsWith('https') || process.env.COOKIE_SECURE === '1';

export function pub(u: User): PublicUser {
  const avatar = avatarVersion(u.id);
  const emails = confirmedExtras(u);
  return { id: u.id, email: u.email, name: u.name, provider: u.provider, orcid: orcidOf(u), ...(u.emailPending ? { emailPending: true as const } : {}), ...(emails.length ? { emails } : {}), ...(avatar ? { avatar } : {}), ...(u.commitEmail ? { commitEmail: u.commitEmail } : {}), ...(u.commentMail === 'off' ? { commentMail: 'off' as const } : {}), ...(u.tour ? { tour: u.tour } : {}), ...(isGroupAdmin(u) ? { groupAdmin: true as const } : {}) };
}
/** The account's further addresses that are confirmed. */
export const confirmedExtras = (u: Pick<User, 'emails'>): string[] => (u.emails ?? []).filter((e) => !e.pending).map((e) => e.email);
/** Every confirmed address of the account, its own first (confirmedAddresses). */
export const addressesOf = (u: User): string[] => confirmedAddresses({ email: u.email, ...(u.emailPending ? { emailPending: true as const } : {}), emails: confirmedExtras(u) });

/**
 * The account an address belongs to: the one that has it as its address
 * (confirmed or not, as sign-up has always treated it), else the one that has
 * it as a confirmed further address. A further address still pending belongs
 * to nobody.
 */
export async function findAccountByAddress(emailLower: string): Promise<User | null> {
  return (await db().findUserByEmail(emailLower)) ?? db().findUserByExtraEmail(emailLower);
}

/** The ORCID iD behind an `orcid:…` subject, for display and author metadata. */
export function orcidOf(u: { subject?: string }): string | undefined {
  return u.subject?.startsWith('orcid:') ? u.subject.slice('orcid:'.length) : undefined;
}

/** The account's ORCID iD: its own subject, or the ORCID connected to a
 *  password account from Sign-in methods. Invitations and share entries
 *  naming the iD match it while the connection lasts. */
export async function orcidFor(u: User): Promise<string | undefined> {
  const own = orcidOf(u);
  if (own || u.provider) return own;
  const link = (await db().listSignInLinks(u.id)).find((l) => l.provider === 'orcid');
  return link ? orcidOf(link) : undefined;
}
/** pub(), with a connected ORCID iD as `orcid`. */
export async function pubFull(u: User): Promise<PublicUser> {
  const p = pub(u);
  if (p.orcid || u.provider) return p;
  const orcid = await orcidFor(u);
  return orcid ? { ...p, orcid } : p;
}

// Asynchronous (libuv thread pool): one scrypt call costs tens of
// milliseconds, and a synchronous one stalls every request and collab socket
// on the node while it runs.
const scrypt = promisify(crypto.scrypt) as (password: string, salt: string, keylen: number) => Promise<Buffer>;
async function hashPassword(password: string, salt: string): Promise<string> {
  return (await scrypt(password, salt, 64)).toString('hex');
}
async function verifyPassword(password: string, user: User): Promise<boolean> {
  const a = Buffer.from(await hashPassword(password, user.salt), 'hex');
  const b = Buffer.from(user.hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Longest display name an account keeps, from the sign-up form or a provider profile. */
export const NAME_MAX = 100;
/** A display name as stored: a string with no control characters, at most
 *  NAME_MAX UTF-16 units, never ending in half a surrogate pair. Every user
 *  write on the JSON datastore serialises every account, so the length is
 *  bounded here rather than by the request body limit. */
export function cleanName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, NAME_MAX).replace(/[\ud800-\udbff]$/, '').trim();
}

/** Longest note a sign-up that waits for approval keeps ("what will you use Aldine for?"). */
export const NOTE_MAX = 500;
/** A sign-up note as stored: one line, no control characters, empty when
 *  there is none. Throws when it is longer than NOTE_MAX: the form stops
 *  there, so a longer one is not a person's note to shorten silently. */
export function cleanNote(note: unknown): string {
  if (typeof note !== 'string') return '';
  const clean = note.replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
  if (clean.length > NOTE_MAX) throw new Error(`Keep the note to ${NOTE_MAX} characters or fewer.`);
  return clean;
}

/** A fresh one-time confirmation link: the secret for the link, the digest for the store. */
/** Older links kept working on an instance that sends no email. */
const EARLIER_LINKS = 5;
function newConfirmation(now = Date.now()): { token: string; pending: EmailPending } {
  const token = crypto.randomBytes(24).toString('base64url');
  return { token, pending: { hash: tokenDigest(token), expiresAt: new Date(now + CONFIRM_TTL_DAYS * 864e5).toISOString() } };
}

/** Create an account. A password account starts with its address pending;
 *  signUp() is the entry point that also hands back the link's secret. */
export async function register(email: string | null, password: string, name?: string, provider?: string, subject?: string): Promise<PublicUser> {
  return pub((await createAccount(email, password, name, provider, subject)).user);
}

/** Password sign-up. `confirmToken` goes into the confirmation link only,
 *  never into a response. An account `awaiting` approval gets no session.
 *  `note` is kept only on an account that waits. */
export async function signUp(email: string, password: string, name?: string, note?: unknown): Promise<{ user: PublicUser; confirmToken: string; awaiting: boolean; hash: string }> {
  const r = await createAccount(email, password, name, undefined, undefined, cleanNote(note));
  return { user: pub(r.user), confirmToken: r.confirmToken!, awaiting: awaitingApproval(r.user), hash: r.user.hash };
}

async function createAccount(email: string | null, password: string, name?: string, provider?: string, subject?: string, note = '', groupAdmin = false): Promise<{ user: User; confirmToken: string | null }> {
  email = email ? email.trim().toLowerCase() : null;
  if (email === null && !(provider && subject)) throw new Error('Enter a valid email address');
  if (email !== null && !isEmailAddress(email)) throw new Error('Enter a valid email address');
  if (!provider && password.length < 8) throw new Error('Password must be at least 8 characters');
  if (email !== null && await findAccountByAddress(email)) throw new Error('An account with that email already exists');
  const salt = crypto.randomBytes(16).toString('hex');
  // Anyone can type any address at sign-up; a provider vouches for its own.
  const confirm = provider ? null : newConfirmation();
  const createdAt = new Date().toISOString();
  const user: User = {
    id: crypto.randomBytes(9).toString('base64url'),
    email,
    name: cleanName(name) || cleanName(email ? email.split('@')[0] : subject),
    salt,
    hash: password ? await hashPassword(password, salt) : '',
    createdAt,
    provider,
    subject,
    ...(confirm ? { emailPending: confirm.pending } : {}),
    ...(groupAdmin ? { groupAdmin: createdAt } : {}),
  };
  if (SIGNUP_MODE === 'approval' && !(await approvesItself(user))) {
    user.disabledAt = createdAt;
    if (note) user.signupNote = note;
  }
  await db().createUser(user);
  return { user, confirmToken: confirm?.token ?? null };
}

/** A new link for an address still pending. The previous link stops working
 *  unless `keepEarlier`, which keeps every unexpired one (up to
 *  EARLIER_LINKS). Null when the account has nothing to confirm. */
export async function reissueConfirmation(userId: string, keepEarlier = false): Promise<{ token: string; user: PublicUser } | null> {
  let token = '';
  const user = await db().updateUser(userId, (u) => {
    if (!u.emailPending || !u.email) return null;
    const c = nextConfirmation(u.emailPending, keepEarlier);
    token = c.token;
    return { ...u, emailPending: c.pending };
  });
  return user && token ? { token, user: pub(user) } : null;
}

/** A new link replacing `current`, which keeps working too when
 *  `keepEarlier` (with its own earlier links, up to EARLIER_LINKS). */
function nextConfirmation(current: EmailPending, keepEarlier: boolean): { token: string; pending: EmailPending } {
  const c = newConfirmation();
  if (keepEarlier) {
    const now = Date.now();
    const { earlier = [], ...latest } = current;
    const live = [{ hash: latest.hash, expiresAt: latest.expiresAt }, ...earlier].filter((l) => Date.parse(l.expiresAt) > now);
    if (live.length) c.pending.earlier = live.slice(0, EARLIER_LINKS);
  }
  return c;
}

const LINK_FAILED = 'This confirmation link has expired, was replaced by a newer one, or belongs to another account.';

/** `token` is one of the unexpired links of `p`. */
function linkMatches(p: EmailPending, token: string): boolean {
  if (!token) return false;
  const b = Buffer.from(tokenDigest(token), 'hex');
  return [p, ...(p.earlier || [])].some((l) => {
    const a = Buffer.from(l.hash, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b) && Date.parse(l.expiresAt) > Date.now();
  });
}

/** Confirm the address of `userId` (the signed-in account) with the link's
 *  secret. Confirming an address already confirmed is not an error. */
export async function confirmEmail(userId: string, token: string): Promise<PublicUser> {
  return (await confirmAddress(userId, token)).user;
}

/**
 * Confirm, with the link's secret, the address of `userId` (the signed-in
 * account) that the link was sent to: the account's own address or a
 * further one. `address`: the one confirmed now; null when nothing on the
 * account waited for a link, which is not an error. A further address that
 * another account took meanwhile stays unconfirmed.
 */
export async function confirmAddress(userId: string, token: string): Promise<{ user: PublicUser; address: string | null }> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const waiting = (user.emails ?? []).filter((e) => e.pending);
  const p = user.emailPending;
  if (!p && !waiting.length) return { user: pub(user), address: null };
  if (p && linkMatches(p, token)) {
    await db().setEmailPending(user.id, null);
    delete user.emailPending;
    return { user: pub(user), address: user.email };
  }
  const extra = waiting.find((e) => linkMatches(e.pending!, token));
  if (!extra) throw new Error(LINK_FAILED);
  const r = await db().confirmUserEmail(user.id, extra.email);
  if (r === 'taken') {
    // Said only to whoever holds a link mailed to the address. A password
    // sign-up nobody confirmed is reclaimed with a reset to the address:
    // following it proves the address and opens that account, which can be
    // deleted from its Account settings.
    const holder = await db().findUserByEmail(extra.email);
    if (holder && holder.id !== user.id && holder.emailPending && hasPassword(holder)) {
      throw new Error(`Someone signed up with ${extra.email} and never confirmed it. If the address is yours, use “Forgot password” on the sign-in page with ${extra.email}: the reset link proves the address and opens that account, which you can delete in its Account settings. Then send a new link for ${extra.email} here.`);
    }
    throw new Error(`Another account has ${extra.email} by now, so it cannot be added to yours. Remove it from your addresses.`);
  }
  if (r === 'missing') throw new Error(LINK_FAILED);
  return { user: pub((await db().getUser(user.id)) ?? user), address: extra.email };
}

// ---------- further addresses (Account settings, Email addresses) ----------

/** Further addresses one account may have besides its own. */
export const MAX_EXTRA_EMAILS = 10;
/** Longest address RFC 5321 lets through a mail path. */
const ADDRESS_MAX = 254;

export const FURTHER_SSO_ONLY = 'This server signs in with single sign-on only, so an account keeps the one address its provider gives it.';

/** One address of the account as Account settings lists it. */
export interface AddressInfo { email: string; primary: boolean; confirmed: boolean; addedAt?: string }

export async function listAddresses(userId: string): Promise<AddressInfo[]> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  return [
    ...(user.email ? [{ email: user.email, primary: true, confirmed: !user.emailPending }] : []),
    ...(user.emails ?? []).map((e) => ({ email: e.email, primary: false, confirmed: !e.pending, addedAt: e.addedAt })),
  ];
}

/**
 * Add a further address to the account, unconfirmed until the person follows
 * the link `token` names. The caller checks it is the account's owner first
 * (confirmIdentity): a confirmed further address signs in and gets reset
 * links. An address another account has is refused in sign-up's own words,
 * so this says no more about who has an account than sign-up does.
 */
export async function addAddress(userId: string, raw: unknown): Promise<{ token: string; email: string }> {
  // Further addresses sign in with the password and take reset links, neither
  // of which exists here; and registration, which is off, is all that may
  // say whether an address has an account.
  if (SSO_ONLY) throw new Error(FURTHER_SSO_ONLY);
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  if (!user.email) throw new Error('Your account has no email address, so it cannot add further ones.');
  if (user.emailPending) throw new Error(`Confirm ${user.email} first, then add further addresses.`);
  const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!email || email.length > ADDRESS_MAX || !isEmailAddress(email)) throw new Error('Enter a valid email address');
  if (email === user.email || user.emails?.some((e) => e.email === email)) throw new Error('That address is on your account already.');
  if ((user.emails?.length ?? 0) >= MAX_EXTRA_EMAILS) throw new Error(`An account has at most ${MAX_EXTRA_EMAILS} further addresses. Remove one first.`);
  const holder = await findAccountByAddress(email);
  if (holder && holder.id !== user.id) throw new Error('An account with that email already exists');
  const c = newConfirmation();
  if (!(await db().addUserEmail(user.id, email, c.pending, new Date().toISOString()))) throw new Error('That address is on your account already.');
  return { token: c.token, email };
}

/** A new link for a further address still unconfirmed; null when it is
 *  confirmed already. `keepEarlier` as for reissueConfirmation. */
export async function reissueAddressConfirmation(userId: string, raw: string, keepEarlier = false): Promise<{ token: string; email: string } | null> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const email = raw.trim().toLowerCase();
  const e = user.emails?.find((x) => x.email === email);
  if (!e) throw new Error('That address is not on your account.');
  if (!e.pending) return null;
  const c = nextConfirmation(e.pending, keepEarlier);
  if (!(await db().setUserEmailPending(user.id, email, c.pending))) return null;
  return { token: c.token, email };
}

/** Take a further address off the account. Projects shared with it, and
 *  invitations to it, are no longer the account's; a reset link that may
 *  have gone to it stops working. Returns whether it was confirmed: the
 *  caller then ends the account's collab sockets (account.ts endSockets),
 *  whose reconnect checks access afresh. */
export async function removeAddress(userId: string, raw: string): Promise<boolean> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const email = raw.trim().toLowerCase();
  if (email === user.email) throw new Error('This is your primary address. Make another address primary first.');
  const e = user.emails?.find((x) => x.email === email);
  if (!e || !(await db().removeUserEmail(user.id, email))) throw new Error('That address is not on your account.');
  // Reset links do not record their address; every open one goes.
  if (!e.pending) await db().deleteResetsForUser(user.id);
  return !e.pending;
}

/**
 * Make a confirmed further address the account's address: where its mail
 * goes, and what ALDINE_ADMIN_EMAILS and the runner list are compared with.
 * The old address stays as a confirmed further one. Not for an account
 * created by single sign-on, whose address its provider manages.
 */
export async function makePrimaryAddress(userId: string, raw: string): Promise<PublicUser> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const email = raw.trim().toLowerCase();
  if (user.provider) throw new Error(`This account signs in with ${providerLabel(user.provider)}, which manages its primary address.`);
  if (email === user.email) return pubFull(user);
  const e = user.emails?.find((x) => x.email === email);
  if (!e) throw new Error('That address is not on your account.');
  if (e.pending || user.emailPending) throw new Error(`Confirm ${e.pending ? email : user.email} first, then make it primary.`);
  if (!(await db().makePrimaryEmail(user.id, email))) throw new Error(`Confirm ${email} first, then make it primary.`);
  // Access is unchanged (both addresses stay confirmed); reset links issued
  // before the change go, as the mail they went to is no longer where mail goes.
  await db().deleteResetsForUser(user.id);
  return pubFull((await db().getUser(user.id)) ?? user);
}

/**
 * Accounts created by single sign-on have no password and can never get one:
 * a password would let the person keep signing in after the IdP disabled
 * them or OIDC_ALLOWED_GROUPS stopped admitting them.
 */
function refuseSsoAccount(user: User): void {
  if (user.provider) throw new Error(`This account signs in with ${providerLabel(user.provider)}, which manages its password.`);
}

/** Said only to someone who just proved the identity (the password, or the
 *  provider's sign-in), so it never tells a stranger the account exists. */
export const ACCOUNT_DISABLED = 'This account is disabled. Ask the administrator of this server to enable it.';
/** Said, like ACCOUNT_DISABLED, only to someone who just proved the identity. */
export const AWAITING_APPROVAL = 'An administrator of this server approves new accounts. You can sign in once they have.';
/** A sign-in refused because the account waits for approval; `code` tells a
 *  client this refusal from a wrong password. `noteToken`: the account has no
 *  sign-up note yet, and this lets the page that says so take one
 *  (addSignupNote). Set only after the identity was proven. */
export class AwaitingApprovalError extends Error {
  readonly code = 'awaiting-approval';
  constructor(message: string, readonly noteToken?: string) { super(message); }
}

/** How long the waiting page's note form works. */
const NOTE_TOKEN_TTL_MS = 60 * 60 * 1000;
const noteMac = (userId: string, exp: number) => crypto.createHmac('sha256', subkey('signup-note')).update(JSON.stringify([userId, exp])).digest('base64url');
/** The waiting account's leave to add its note, without a session: a single
 *  sign-on account that waits has none, and gets this on the page that says
 *  it waits. Undefined when the account has a note already. */
function noteTokenFor(u: User, now = Date.now()): string | undefined {
  if (u.signupNote) return undefined;
  const exp = now + NOTE_TOKEN_TTL_MS;
  return `${u.id}.${exp}.${noteMac(u.id, exp)}`;
}

/**
 * Add the sign-up note to the account `token` was issued for. Once: an
 * account that has a note keeps it. Refused when the token is forged or
 * expired, or the account no longer waits. Announced like a new waiting
 * account, with the note, so the administrators read it where they read the first mail.
 */
export async function addSignupNote(token: unknown, note: unknown): Promise<void> {
  const [id, expRaw, mac, extra] = typeof token === 'string' ? token.split('.') : [];
  const exp = Number(expRaw);
  const expected = id && Number.isFinite(exp) ? Buffer.from(noteMac(id, exp)) : null;
  const given = Buffer.from(mac || '');
  if (extra !== undefined || !expected || expected.length !== given.length || !crypto.timingSafeEqual(expected, given) || exp < Date.now()) {
    throw new Error('This form has expired. Sign in again to add your note.');
  }
  const clean = cleanNote(note);
  if (!clean) throw new Error('Write a note first, or go back without one.');
  const gone = 'Your account no longer waits for approval. Sign in again.';
  const user = await db().updateUser(id, (u) => {
    if (!awaitingApproval(u)) throw new Error(gone);
    if (u.signupNote) throw new Error('Your account has a note already. The administrators read it before they approve you.');
    return { ...u, signupNote: clean };
  });
  if (!user) throw new Error(gone);
  // An address nobody confirmed mails no administrator (see announceWaiting).
  if (!user.emailPending) announceWaiting(user, true);
}

/** A confirmed address on ALDINE_ADMIN_EMAILS: the account is an
 *  administrator (as isAdmin decides), so it never waits for an approval. */
export function adminByAddress(u: { email: string | null; emailPending?: unknown }): boolean {
  return !u.emailPending && !!u.email && ADMIN_EMAILS.has(u.email.toLowerCase());
}

/** How long a directory's word that someone is an administrator holds after
 *  the sign-in that gave it. Nothing tells Aldine when the group changes, and
 *  a session lives for months. */
export const GROUP_ADMIN_MS = 7 * 86_400_000;

/** The person's directory named them an administrator when they last signed
 *  in, no longer ago than GROUP_ADMIN_MS, and is still asked who is one. */
export function isGroupAdmin(u: Pick<User, 'groupAdmin' | 'provider'>, now = Date.now()): boolean {
  if (!u.groupAdmin || !(now - Date.parse(u.groupAdmin) < GROUP_ADMIN_MS)) return false;
  return (u.provider === 'ldap' && ldapNamesAdmins()) || (u.provider === 'saml' && samlNamesAdmins());
}

/** Writes what this sign-in says about the account's administrator right and
 *  name; a provider that says nothing about them (OpenID Connect) changes nothing. */
async function applyDirectory(user: User, profile: OAuthProfile): Promise<User> {
  const name = profile.updateName ? cleanName(profile.name) : '';
  const rename = !!name && name !== user.name;
  if (profile.admin === undefined && !rename) return user;
  if (profile.admin !== undefined && profile.admin !== isGroupAdmin(user)) {
    console.log(`[aldine] ${providerLabel(user.provider ?? '')}: ${user.email ?? user.subject ?? 'no address'} [${user.id}] ${profile.admin ? 'is now an administrator' : 'is no longer an administrator'} through a directory group`);
  }
  const was = user.name;
  const saved = await changeUser(user.id, (u) => {
    if (profile.admin === true) u.groupAdmin = new Date().toISOString();
    else if (profile.admin === false) delete u.groupAdmin;
    if (rename) u.name = name;
  });
  if (rename) rememberName(user.id, was);
  return saved;
}

/**
 * A pending, unexpired invitation to one of `keys` (confirmed addresses and
 * ORCID iDs, as recipientKeys gives them), sent by an account that is not
 * disabled, to a project that is not in the trash: an approved member vouches
 * for the person, so ALDINE_SIGNUP=approval does not hold them for an
 * administrator. Never pass an address nobody confirmed.
 */
export async function admittedByInvitation(keys: string[]): Promise<boolean> {
  if (!keys.length) return false;
  const now = Date.now();
  for (const inv of await db().listInvitationsTo(keys)) {
    if (stateOf(inv, now) !== 'pending') continue;
    const [by, meta] = await Promise.all([db().getUser(inv.invitedBy), db().readMeta(inv.projectId)]);
    if (by && !by.disabledAt && meta && !meta.deletedAt) return true;
  }
  return false;
}

/** The account needs nobody's approval: an administrator's, or one an open
 *  invitation admits. An address still pending counts for neither. */
async function approvesItself(u: User): Promise<boolean> {
  if (adminByAddress(u) || isGroupAdmin(u)) return true;
  return admittedByInvitation(recipientKeys({ email: u.email, orcid: orcidOf(u), ...(u.emailPending ? { emailPending: true as const } : {}), emails: confirmedExtras(u) }));
}

/** An account that waits but approvesItself (its address was confirmed, put
 *  on the list, or invited after it was created) is approved here instead of
 *  refused: nobody else might be there to approve it. */
async function refuseDisabled(user: User): Promise<void> {
  if (awaitingApproval(user)) {
    if (!(await approvesItself(user))) throw refusedBecause(new AwaitingApprovalError(AWAITING_APPROVAL, noteTokenFor(user)), 'awaiting-approval', user.id);
    await enableAccount(user.id);
    delete user.disabledAt;
    return;
  }
  if (user.disabledAt) throw refusedBecause(new Error(ACCOUNT_DISABLED), 'disabled', user.id);
}

/**
 * A waiting account starts to count for the administrators: a single sign-on
 * account when it is created, a password account once its address is
 * confirmed, so an address nobody confirmed never mails them. Logged always;
 * mailed to every address on ALDINE_ADMIN_EMAILS when the server sends email.
 * `noteAdded`: the account waited already and has just added its note.
 */
function announceWaiting(user: User, noteAdded = false): void {
  const account = user.email ?? orcidOf(user) ?? user.subject ?? user.id;
  console.log(noteAdded
    ? `[aldine] account waiting for approval added a note: ${account} [${user.id}]`
    : `[aldine] new account waiting for approval: ${account} [${user.id}]`);
  if (!mail.emailConfigured() || !config.publicUrl) return;
  const signIn = user.provider ? providerLabel(user.provider) : 'a password';
  for (const to of ADMIN_EMAILS) {
    mail.sendMail(mail.approvalRequestMail(to, { account, signIn, instance: config.publicUrl, adminLink: `${config.publicUrl}/admin`, note: user.signupNote, noteAdded }))
      .catch((err) => console.error('[aldine] approval request email failed:', err?.message || err));
  }
}

export async function login(email: string, password: string): Promise<PublicUser> {
  return (await passwordSignIn(email, password)).user;
}

/** login, for the sign-in form. `confirmToken`: the link of a password
 *  sign-up that waits for approval. Such an account has no session to
 *  confirm its address with, and the password proves the account as a
 *  session would. `emailConfirmed`: the link was used here. `hash`: of the
 *  password that signed in, for createSession. */
export async function passwordSignIn(email: string, password: string, confirmToken?: string): Promise<{ user: PublicUser; emailConfirmed: boolean; hash: string }> {
  const user = await findAccountByAddress(email.trim().toLowerCase());
  const incorrect = 'Incorrect email or password';
  if (!user) throw refusedBecause(new Error(incorrect), 'unknown-account');
  if (user.provider || !user.hash || !(await verifyPassword(password, user))) throw refusedBecause(new Error(incorrect), 'wrong-password', user.id);
  let emailConfirmed = false;
  if (confirmToken && user.emailPending && awaitingApproval(user)) {
    try {
      await confirmEmail(user.id, confirmToken);
    } catch (err: any) {
      throw refusedBecause(new AwaitingApprovalError(`${err.message} ${AWAITING_APPROVAL}`), 'awaiting-approval', user.id);
    }
    delete user.emailPending;
    emailConfirmed = true;
    if (!(await approvesItself(user))) {
      announceWaiting(user);
      throw refusedBecause(new AwaitingApprovalError(`Your email address is confirmed. ${AWAITING_APPROVAL}`), 'awaiting-approval', user.id);
    }
  }
  await refuseDisabled(user);
  return { user: await pubFull(user), emailConfirmed, hash: user.hash };
}

export function getUser(id: string): Promise<User | null> {
  return db().getUser(id);
}

/**
 * Find an OAuth user or create one: by provider subject first, then by email.
 * Only merges into an existing account created by the SAME provider — never
 * into a password account, which an attacker could pre-create for the
 * victim's address (confirming it does not make the password the victim's).
 * Prevents pre-account-hijacking. A subject-less provider with no email is a bug in
 * the provider entry, not a sign-in path.
 */
export async function findOrCreateOAuth(profile: OAuthProfile, provider: string): Promise<PublicUser> {
  const email = profile.email ? profile.email.trim().toLowerCase() : null;
  if (profile.subject) {
    const found = await db().findUserBySubject(profile.subject);
    if (found) {
      const bySubject = await applyDirectory(found, profile);
      await refuseDisabled(bySubject);
      // An account created while the IdP had no verified address for the
      // person takes the first one it reports. An address already on the
      // account is kept: project invites and shares are matched by it.
      if (!bySubject.email && email && !(await findAccountByAddress(email))) {
        const saved = await db().updateUser(bySubject.id, (u) => (u.email ? null : { ...u, email })).catch(() => null);
        if (saved) return pub(saved);
      }
      return pub(bySubject);
    }
    // An identity connected to a password account from its Sign-in methods.
    const link = await db().findSignInLink(profile.subject);
    const linked = link ? await db().getUser(link.userId) : null;
    if (linked) {
      await refuseDisabled(linked);
      return pubFull(linked);
    }
  }
  const existing = email ? await db().findUserByEmail(email) : null;
  // A further address never links a provider's identity to an account: the
  // provider did not create that account, and the person connects one
  // explicitly from Sign-in methods. Nor may it start a second account.
  const holder = !existing && email ? await db().findUserByExtraEmail(email) : null;
  if (holder) {
    const how = holder.provider ? `sign in with ${providerLabel(holder.provider)}` : hasPassword(holder) ? 'sign in with your password' : 'sign in the way you usually do';
    throw refusedBecause(new Error(`An account with this email already exists — ${how} instead.`), 'account-conflict', holder.id);
  }
  if (existing) {
    if (existing.provider !== provider) {
      const how = existing.provider ? `sign in with ${providerLabel(existing.provider)}` : 'sign in with your password';
      throw refusedBecause(new Error(`An account with this email already exists — ${how} instead.`), 'account-conflict', existing.id);
    }
    // An account already bound to one identity is never rebound to another
    // that merely shares the address: at a self-hosted IdP an address can be
    // reassigned, or (OIDC_EMAIL_VERIFIED=trust) typed in by the user.
    const notAnothers = (u: User) => {
      if (profile.subject && u.subject && u.subject !== profile.subject) {
        throw refusedBecause(new Error(`An account with this email already belongs to a different ${providerLabel(provider)} identity — ask the administrator for help.`), 'account-conflict', existing.id);
      }
    };
    notAnothers(existing);
    const current = await applyDirectory(existing, profile);
    await refuseDisabled(current);
    if (profile.subject && current.subject !== profile.subject) {
      // First sign-in since the provider started reporting subjects: bind it
      // so a later change of the public email cannot detach the account.
      await changeUser(current.id, (u) => { notAnothers(u); u.subject = profile.subject; });
    }
    return pub(current);
  }
  if (email === null && !profile.subject) throw new Error(`${provider} did not share an email address`);
  const { user } = await createAccount(email, '', profile.name, provider, profile.subject, '', profile.admin === true);
  if (awaitingApproval(user)) {
    announceWaiting(user);
    throw refusedBecause(new AwaitingApprovalError(`Your account is created. ${AWAITING_APPROVAL}`, noteTokenFor(user)), 'awaiting-approval', user.id);
  }
  return pub(user);
}

/** Change the account's own record; `change` gets it as it is stored now. */
async function changeUser(userId: string, change: (user: User) => void): Promise<User> {
  const user = await db().updateUser(userId, (u) => { change(u); return u; });
  if (!user) throw new Error('User not found');
  return user;
}

/** The name co-authors see on avatars, comments and commits. */
export async function setName(userId: string, name: unknown): Promise<PublicUser> {
  const clean = cleanName(name);
  if (!clean) throw new Error('Enter a name');
  let was = '';
  const user = await changeUser(userId, (u) => { was = u.name; u.name = clean; });
  if (was !== clean) rememberName(userId, was);
  return pub(user);
}

/** Longest address RFC 5321 lets through a mail path. */
export const COMMIT_EMAIL_MAX = 254;
/** One @, no whitespace, control characters, angle brackets, quotes or
 *  commas: the value goes into `--author=Name <email>` and GIT_AUTHOR_EMAIL,
 *  where any of those would end or corrupt the ident. */
const COMMIT_EMAIL_RE = /^[^\u0000-\u0020\u007f<>@,"]+@[^\u0000-\u0020\u007f<>@,"]+$/;

/** The validated commit email, or null for an empty value (clears it). */
export function cleanCommitEmail(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') throw new Error('Enter an email address');
  const clean = v.trim();
  if (!clean) return null;
  if (clean.length > COMMIT_EMAIL_MAX) throw new Error(`Use an email address of at most ${COMMIT_EMAIL_MAX} characters`);
  if (!COMMIT_EMAIL_RE.test(clean)) throw new Error('Enter an email address like name@example.com');
  return clean;
}

/** The author email on commits this account's requests make; empty clears it. */
export async function setCommitEmail(userId: string, value: unknown): Promise<PublicUser> {
  const clean = cleanCommitEmail(value);
  return pubFull(await changeUser(userId, (u) => {
    if (clean) u.commitEmail = clean;
    else delete u.commitEmail;
  }));
}

/** Whether someone mentioning or assigning this account a review comment emails it. */
export async function setCommentMail(userId: string, on: boolean): Promise<PublicUser> {
  return pubFull(await changeUser(userId, (u) => {
    if (on) delete u.commentMail;
    else u.commentMail = 'off';
  }));
}

const TOUR_ANSWERS = new Set([null, 'done', 'skipped']);
/** The highest tour content version a browser may record: well above any
 *  release, so a stale page can never claim a version from far ahead. */
const TOUR_VERSION_MAX = 1000;

/** A TourRecord from a request body, or an Error that says what is wrong. */
export function cleanTour(v: unknown): TourRecord {
  const r = (v ?? {}) as Record<string, unknown>;
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('tour is an object');
  if (!Number.isInteger(r.version) || (r.version as number) < 1 || (r.version as number) > TOUR_VERSION_MAX) throw new Error('tour.version is a whole number from 1');
  const home = r.home ?? null, editor = r.editor ?? null;
  if (!TOUR_ANSWERS.has(home as string | null) || !TOUR_ANSWERS.has(editor as string | null)) throw new Error('tour.home and tour.editor are "done", "skipped" or null');
  return { version: r.version as number, home: home as TourRecord['home'], editor: editor as TourRecord['editor'], at: new Date().toISOString() };
}

/** Record how far the person got through the onboarding tour. */
export async function setTour(userId: string, value: unknown): Promise<PublicUser> {
  const tour = cleanTour(value);
  return pubFull(await changeUser(userId, (u) => { u.tour = tour; }));
}

// ---------- sign-in methods: single sign-on connected to a password account ----------

/** How long after signing in a session may connect a provider without the password. */
export const RECENT_SIGN_IN_MS = 10 * 60 * 1000;

/** Signed in within RECENT_SIGN_IN_MS: the sign-in the session began with,
 *  which renewals keep. */
export async function sessionIsRecent(sid: string | undefined, now = Date.now()): Promise<boolean> {
  const s = sid ? await db().getSession(sid) : null;
  return !!s && !sessionOver(s, now) && now - s.createdAt <= RECENT_SIGN_IN_MS;
}

/** A refused connect that the password, typed again, would allow. */
export class ReauthRequiredError extends Error { readonly code = 'reauth-required'; }

export interface SignInLinkInfo { provider: string; label: string; createdAt: string; configured: boolean }
export interface SignInMethods {
  /** The account signs in with its password here. */
  password: boolean;
  /** The provider an account created by single sign-on belongs to. */
  provider: string | null;
  links: SignInLinkInfo[];
  /** Providers can be connected: a password account. */
  canConnect: boolean;
  /** Connecting needs no password now (sessionIsRecent). */
  recent: boolean;
}

const configured = (id: string) => providers.some((p) => p.id === id && p.configured());
function refuseSsoLink(user: User): void {
  if (user.provider) throw new Error(`This account signs in with ${providerLabel(user.provider)} and cannot connect another way to sign in.`);
}

export async function signInMethods(userId: string, sid: string | undefined): Promise<SignInMethods> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const links = (await db().listSignInLinks(userId)).map((l) => ({
    provider: l.provider,
    label: providers.find((p) => p.id === l.provider)?.label ?? l.provider,
    createdAt: l.createdAt,
    configured: configured(l.provider),
  }));
  return { password: hasPassword(user) && !SSO_ONLY, provider: user.provider ?? null, links, canConnect: hasPassword(user), recent: await sessionIsRecent(sid) };
}

/**
 * The check before a connect starts: a session from the last ten minutes, or
 * the password typed again (as Change password asks for the current one).
 * Only a password account connects: one created by single sign-on stays
 * with its provider, for the reasons refuseSsoAccount gives.
 */
export async function confirmForLink(userId: string, sid: string | undefined, password: unknown): Promise<void> {
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  refuseSsoLink(user);
  await confirmIdentity(user, sid, password);
}

/**
 * The person at the keyboard is the account's owner: the session began with
 * a sign-in in the last ten minutes, or the password was typed again. An
 * account without a password here (single sign-on, or ALDINE_SSO_ONLY) can
 * only sign in again, at its provider.
 */
export async function confirmIdentity(user: User, sid: string | undefined, password: unknown): Promise<void> {
  if (await sessionIsRecent(sid)) return;
  if (!hasPassword(user) || SSO_ONLY) {
    const how = user.provider ? ` with ${providerLabel(user.provider)}` : '';
    throw new ReauthRequiredError(`For your security, confirm it is you: sign out and sign in again${how}, then try again within 10 minutes.`);
  }
  const again = 'For your security, confirm it is you: enter your password, or sign out and sign in again.';
  if (typeof password !== 'string' || !password || password.length > 1024) throw new ReauthRequiredError(again);
  if (!(await verifyPassword(password, user))) throw new ReauthRequiredError('That password is incorrect.');
}

/** What binds a connect's state to the session that started it, so a
 *  callback in another session (or after signing out) cannot link. */
export function linkBinding(sid: string, provider: string, state: string): string {
  return crypto.createHmac('sha256', subkey('sign-in-link')).update(JSON.stringify([sid, provider, state])).digest('base64url');
}
export function linkBindingMatches(mac: string | undefined, sid: string, provider: string, state: string): boolean {
  if (!mac) return false;
  const a = Buffer.from(mac);
  const b = Buffer.from(linkBinding(sid, provider, state));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Connect the identity the provider just vouched for to the account. Keyed by
 * the provider's subject, never the address, which an IdP may reassign. An
 * identity that is another account's (its own or connected) is refused, as
 * is a second identity at the same provider. `sid`: the session that asked;
 * when it has ended by now (a password change signs out everywhere), nothing
 * is connected.
 */
export async function linkSignIn(userId: string, provider: string, profile: OAuthProfile, sid: string): Promise<void> {
  const label = providers.find((p) => p.id === provider)?.label ?? provider;
  const user = await db().getUser(userId);
  const signInAgain = 'Sign in again, then connect it from Account settings.';
  if (!user || user.disabledAt) throw new Error(signInAgain);
  refuseSsoLink(user);
  if (!profile.subject) throw new Error(`${label} did not say which account you signed in with, so it cannot be connected.`);
  const taken = `This ${label} account already signs in to another account on this server, so it cannot be connected to yours.`;
  const link = await db().findSignInLink(profile.subject);
  if (link?.userId === userId) return;
  if (link || await db().findUserBySubject(profile.subject)) throw new Error(taken);
  if ((await db().listSignInLinks(userId)).some((l) => l.provider === provider)) {
    throw new Error(`Your account is connected to a different ${label} account already. Disconnect that one first.`);
  }
  if (!(await db().createSignInLink({ subject: profile.subject, userId, provider, createdAt: new Date().toISOString() }))) throw new Error(taken);
  if (!(await verifyToken(sid))) {
    await db().deleteSignInLink(userId, provider);
    throw new Error(signInAgain);
  }
}

/** Disconnect a provider, unless nothing else would sign the account in:
 *  the password (`passwordSignIn`, off under ALDINE_SSO_ONLY) or another
 *  connected provider this server still offers. */
export async function unlinkSignIn(userId: string, provider: string, passwordSignIn = !SSO_ONLY): Promise<void> {
  const label = providers.find((p) => p.id === provider)?.label ?? provider;
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  const links = await db().listSignInLinks(userId);
  if (!links.some((l) => l.provider === provider)) throw new Error(`${label} is not connected to this account.`);
  const others = (passwordSignIn && hasPassword(user) ? 1 : 0) + links.filter((l) => l.provider !== provider && configured(l.provider)).length;
  if (others === 0) throw new Error(`${label} is the only way to sign in to this account, so it stays connected.`);
  await db().deleteSignInLink(userId, provider);
}

/** `revokedTokens`: how many access tokens were revoked with the old
 *  password. `hash`: of the new one, for the caller's next session. */
export async function changePassword(userId: string, current: string, next: string): Promise<{ revokedTokens: number; hash: string }> {
  if (next.length < 8) throw new Error('New password must be at least 8 characters');
  const user = await db().getUser(userId);
  if (!user) throw new Error('User not found');
  refuseSsoAccount(user);
  if (user.hash && !(await verifyPassword(current, user))) throw new Error('Current password is incorrect');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPassword(next, salt);
  // A link mailed for the old password must not set another: those open now
  // go before the new password is stored, those asked for meanwhile after.
  await db().deleteResetsForUser(userId);
  await changeUser(userId, (u) => {
    // A reset or another change landed since `current` was checked: it is not the current one any more.
    if (u.hash !== user.hash) throw new Error('Current password is incorrect');
    u.salt = salt;
    u.hash = hash;
  });
  await db().deleteResetsForUser(userId);
  await revokeUser(userId); // sign out everywhere; caller re-issues the current session
  return { revokedTokens: await revokeAgentAccess(userId), hash };
}

/** Create a reset token. Returns {token} for self-host relay; caller may also email it. */
/** `to`: the address asked for, the account's or a confirmed further one;
 *  the link goes there, as it proves the person reads that mailbox. */
export async function requestReset(email: string): Promise<{ token: string; user: PublicUser; to: string } | null> {
  const to = email.trim().toLowerCase();
  const user = await findAccountByAddress(to);
  if (!user || !hasPassword(user)) return null; // do not leak which emails exist
  return { token: await newReset(user.id), user: pub(user), to };
}

async function newReset(userId: string): Promise<string> {
  const token = crypto.randomBytes(24).toString('base64url');
  await db().createReset(token, userId, Date.now() + RESET_TTL_MS);
  return token;
}

/** `revokedTokens`: how many access tokens were revoked with the old password. */
export async function resetPassword(token: string, next: string): Promise<{ userId: string; revokedTokens: number }> {
  if (next.length < 8) throw new Error('New password must be at least 8 characters');
  const invalid = 'This reset link is invalid or has expired';
  const r = await db().getReset(token);
  if (!r || r.exp < Date.now()) throw new Error(invalid);
  const before = await db().getUser(r.userId);
  if (!before) throw new Error('User not found');
  refuseSsoAccount(before);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = await hashPassword(next, salt);
  // The reset link reached the person through the address (or through the
  // operator, from the log), so following it proves the address. Not when
  // ALDINE_RESET_ECHO=1 handed the token to whoever asked.
  let confirms = false;
  // Used up before the password is stored: of two uses at once one gets it,
  // and a password change that began since has removed it.
  if (!(await db().deleteReset(token))) throw new Error(invalid);
  await db().deleteResetsForUser(before.id);
  const user = await changeUser(before.id, (u) => {
    if (u.hash !== before.hash) throw new Error(invalid);
    u.salt = salt;
    u.hash = hash;
    confirms = !!u.emailPending && process.env.ALDINE_RESET_ECHO !== '1';
    if (confirms) delete u.emailPending;
  });
  await db().deleteResetsForUser(user.id);
  await revokeUser(user.id);
  // An account that approvesItself does so at its next sign-in instead.
  if (confirms && awaitingApproval(user) && !(await approvesItself(user))) announceWaiting(user);
  return { userId: user.id, revokedTokens: await revokeAgentAccess(user.id) };
}

// ---------- sessions (revocable) ----------
/** `issuedAt` other than now is for the test hooks only; `idToken` comes from
 *  an OpenID Connect sign-in. `hash`: of the password the session is based on.
 *  Refused when the account has another one by now. The check comes after the
 *  session is stored: a password change stores the hash first and ends the
 *  sessions second, so one of the two always sees the other. */
export async function createSession(userId: string, issuedAt = Date.now(), idToken?: string, hash?: string): Promise<string> {
  const sid = crypto.randomBytes(24).toString('base64url');
  await db().createSession(sid, userId, firstExpiry(issuedAt), issuedAt, idToken);
  if (hash !== undefined && (await db().getUser(userId))?.hash !== hash) {
    await db().deleteSession(sid);
    throw new Error('Incorrect email or password');
  }
  if (tokensNeedSignInMs()) await noteSignIn(userId, issuedAt);
  return sid;
}

// ---------- the last sign-in, for ALDINE_TOKENS_NEED_SIGNIN_DAYS ----------
// Kept only while the setting is on, beside the account's connections, whose
// rows go with it. lastSeenAt will not do: a token's own requests move it.
const SIGN_IN_ROW = 'last-sign-in';
const noteSignIn = (userId: string, at: number) => db().setConnection(userId, SIGN_IN_ROW, { at: new Date(at).toISOString() });
export async function lastSignIn(userId: string): Promise<string | null> {
  const at = (await db().getConnection(userId, SIGN_IN_ROW))?.at;
  return typeof at === 'string' ? at : null;
}

/** The account's access tokens and assistants wait for its person to sign in
 *  again. An account without a date, from before the setting was on, gets
 *  today's: nobody's scripts stop the moment it is switched on. */
export async function awaitsSignIn(userId: string, now = Date.now()): Promise<boolean> {
  const limit = tokensNeedSignInMs();
  if (!limit) return false;
  const at = Date.parse((await lastSignIn(userId)) ?? '');
  if (Number.isNaN(at)) { await noteSignIn(userId, now); return false; }
  return now - at > limit;
}

/** Ends the session; returns its OpenID Connect ID token, if it had one, for the IdP sign-out. */
export async function destroySession(sid: string | undefined): Promise<string | undefined> {
  if (!sid) return undefined;
  const s = await db().getSession(sid);
  await db().deleteSession(sid);
  if (s) credentialsEnded(s.userId);
  return s?.idToken;
}

export async function revokeUser(userId: string): Promise<void> {
  await db().deleteSessionsForUser(userId);
  credentialsEnded(userId);
}

/** Told when sessions or tokens end, so that open collab sockets which
 *  authenticated with them close (collab.ts listens). Without `userId`:
 *  any account's may have ended. */
let credentialsEndedListener: ((userId?: string) => void) | null = null;
export function onCredentialsEnded(fn: (userId?: string) => void): void { credentialsEndedListener = fn; }
export function credentialsEnded(userId?: string): void { credentialsEndedListener?.(userId); }

/**
 * End every agent credential of the account: access tokens, OAuth refresh
 * tokens and authorization codes not yet exchanged. A new password must
 * leave no credential minted under the old one. Returns how many tokens the
 * Agent access card listed.
 */
export async function revokeAgentAccess(userId: string): Promise<number> {
  const listed = (await db().listTokensForUser(userId)).filter((t) => !t.revokedAt).length;
  await whileRevoking(userId, () => db().revokeCredentialsForUser(userId, new Date().toISOString()));
  credentialsEnded(userId);
  return listed;
}

export async function verifyToken(sid: string | undefined): Promise<PublicUser | null> {
  return (await signedIn(sid, false))?.user ?? null;
}

/** The account of a session, renewing the session when `renew` and it is
 *  due (sessions.ts). `renewedExp`: the expiry this call stored, if any. */
async function signedIn(sid: string | undefined, renew: boolean): Promise<{ user: PublicUser; renewedExp: number | null } | null> {
  if (!sid) return null;
  const now = Date.now();
  const s = await db().getSession(sid);
  if (!s || sessionOver(s, now)) return null;
  const user = await db().getUser(s.userId);
  if (!user || user.disabledAt) return null;
  return { user: await pubFull(user), renewedExp: renew ? await renewIfDue(db(), sid, s, now) : null };
}

// ---------- account administration (admin.ts decides who may) ----------

/** A password account: the only kind a reset link can serve. */
export const hasPassword = (u: User) => !u.provider && !!u.email;

/**
 * Disable an account. Its sessions end now and every credential it holds is
 * refused while it stays disabled: access tokens, OAuth refresh tokens, and
 * authorization codes not yet exchanged (dropped, they live minutes).
 * Enabling it again restores the tokens unless `revokeAgents` ended them for
 * good. Collab sockets are the caller's to close.
 */
export async function disableAccount(userId: string, revokeAgents: boolean): Promise<void> {
  // A stamp equal to createdAt means "awaiting approval" (awaitingApproval),
  // and an account disabled in the millisecond it was created would get one.
  const createdAt = Date.parse((await db().getUser(userId))?.createdAt ?? '');
  await db().setDisabled(userId, new Date(Math.max(Date.now(), createdAt + 1 || 0)).toISOString());
  await revokeUser(userId);
  discardCodesForUser(userId);
  if (revokeAgents) await revokeAgentAccess(userId);
}

/**
 * End every session of an account, and with `agents` its access tokens and
 * assistants, without locking it: the person signs in again. Collab sockets
 * are the caller's to close.
 */
export async function signOutEverywhere(userId: string, agents: boolean): Promise<void> {
  await revokeUser(userId);
  if (agents) {
    discardCodesForUser(userId);
    await revokeAgentAccess(userId);
  }
}

/**
 * Enable an account again. What a request already under way when it was
 * disabled created afterwards goes: an access token or OAuth grant minted
 * since then (none could be legitimately), and a session from a sign-in
 * whose password check was running. Whoever signs in after this does so
 * afresh.
 */
export async function enableAccount(userId: string): Promise<void> {
  const since = (await db().getUser(userId))?.disabledAt;
  if (since) {
    for (const t of await db().listTokensForUser(userId)) {
      if (!t.revokedAt && t.createdAt >= since) await revokeAccessToken(userId, t.id);
    }
  }
  await db().setDisabled(userId, null);
  await revokeUser(userId);
}

/** Confirm an address on the administrator's word, as the link would. */
export function confirmEmailForAccount(userId: string): Promise<void> {
  return db().setEmailPending(userId, null);
}

/** A reset link's secret for a password account, as the forgot-password
 *  form issues it; null for any other account. */
export async function issueReset(userId: string): Promise<{ token: string; user: PublicUser } | null> {
  const user = await db().getUser(userId);
  if (!user || !hasPassword(user)) return null;
  return { token: await newReset(user.id), user: pub(user) };
}

/** Remove the account and its credentials for good. */
export async function deleteAccount(userId: string): Promise<void> {
  discardCodesForUser(userId);
  await db().deleteUser(userId);
  removeAvatar(userId);
  forgetNames(userId);
  await removeAllPersonalRepos(userId);
}

// ---------- personal access tokens (headless agent credentials) ----------
/** The prefix makes leaked tokens identifiable in logs and secret scanners. */
export const TOKEN_PREFIX = 'aldn_';
export interface TokenScope {
  tokenId: string;
  projectIds: string[] | null;
  /** The connected client the token was issued to through Connect; null for
   *  a personal access token. */
  clientName?: string | null;
}
/** Token record without the digest — safe to serialize in API responses. */
export interface PublicToken { id: string; name: string; projectIds: string[] | null; createdAt: string; lastUsedAt: string | null; expiresAt: string | null; clientName: string | null }

// SHA-256, not scrypt: a 256-bit random token needs no slow hashing, and the
// digest doubles as the constant-time lookup key.
const tokenDigest = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

function pubToken(t: TokenRecord): PublicToken {
  return { id: t.id, name: t.name, projectIds: t.projectIds, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, expiresAt: t.expiresAt, clientName: t.clientName ?? null };
}

/** OAuth provenance of a token; both null for hand-made tokens. A rotation
 *  passes the record it replaces so the Agent access card keeps showing when
 *  the connection was made and last used, not when the token last rotated. */
export interface TokenOrigin { clientName: string | null; family: string | null; carry?: { createdAt: string; lastUsedAt: string | null } }

/** Mint a token. The plaintext value is returned exactly once — only its digest is stored. */
export async function createAccessToken(userId: string, name: string, projectIds: string[] | null, expiresAt: string | null, origin: TokenOrigin = { clientName: null, family: null }): Promise<{ token: string; record: PublicToken }> {
  const token = TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
  const record: TokenRecord = {
    id: crypto.randomBytes(9).toString('base64url'),
    userId,
    name,
    hash: tokenDigest(token),
    projectIds,
    createdAt: origin.carry?.createdAt ?? new Date().toISOString(),
    lastUsedAt: origin.carry?.lastUsedAt ?? null,
    expiresAt,
    revokedAt: null,
    clientName: origin.clientName,
    family: origin.family,
  };
  await db().createToken(record);
  return { token, record: pubToken(record) };
}

/** Digest a token or refresh-token secret for storage and lookup. */
export function secretDigest(secret: string): string { return tokenDigest(secret); }

export async function listAccessTokens(userId: string): Promise<PublicToken[]> {
  return (await db().listTokensForUser(userId)).filter((t) => !t.revokedAt).map(pubToken);
}

/** Revoke (effective on the next bearer request). False when the token isn't the caller's. */
export async function revokeAccessToken(userId: string, tokenId: string): Promise<boolean> {
  const t = await db().getToken(tokenId);
  if (!t || t.userId !== userId || t.revokedAt) return false;
  const now = new Date().toISOString();
  t.revokedAt = now;
  await db().updateToken(t);
  // An OAuth token's refresh token would otherwise mint a replacement on the
  // connector's next refresh, silently undoing the user's revoke.
  if (t.family) {
    await db().revokeRefreshFamily(t.family, now);
    await db().revokeTokensInFamily(t.family, now);
  }
  credentialsEnded(userId);
  return true;
}

/** lastUsedAt writes are throttled to once per minute per token — every bearer
 *  request would otherwise rewrite tokens.json (JsonStore write amplification). */
const LAST_USED_THROTTLE_MS = 60_000;

/** Resolve a `Bearer aldn_…` header to its user. Null for anything else —
 *  malformed, unknown, revoked, or expired — so callers can't tell which. */
export async function userFromToken(authorizationHeader: string | undefined): Promise<{ user: PublicUser; tokenScope: TokenScope } | null> {
  if (!AUTH_ENABLED || !authorizationHeader) return null;
  const m = /^Bearer\s+(aldn_[A-Za-z0-9_-]+)$/.exec(authorizationHeader.trim());
  if (!m) return null;
  const digest = tokenDigest(m[1]);
  const rec = await db().getTokenByHash(digest);
  if (!rec) return null;
  // Re-compare digests timing-safely so equality never rides on the
  // datastore's (indexed, non-constant-time) string comparison.
  const a = Buffer.from(rec.hash, 'hex');
  const b = Buffer.from(digest, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (rec.revokedAt) return null;
  if (rec.expiresAt && Date.parse(rec.expiresAt) <= Date.now()) return null;
  const user = await db().getUser(rec.userId);
  if (!user || user.disabledAt || await awaitsSignIn(user.id)) return null;
  if (!rec.lastUsedAt || Date.now() - Date.parse(rec.lastUsedAt) >= LAST_USED_THROTTLE_MS) {
    // best effort: a bookkeeping write must never fail an authenticated request.
    // touchToken, never updateToken(rec): writing this whole in-memory record
    // back would overwrite a revocation persisted since getTokenByHash —
    // silently un-revoking the token.
    await db().touchToken(rec.id, new Date().toISOString()).catch(() => {});
  }
  return { user: await pubFull(user), tokenScope: { tokenId: rec.id, projectIds: rec.projectIds, clientName: rec.clientName ?? null } };
}

// ---------- cookies ----------
export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeCookieValue(part.slice(i + 1).trim());
  }
  return out;
}
// The Cookie header carries every cookie on the host, not only ours: a
// neighbouring app's `x=100%` or a truncated `%E0%A4%A` must not turn every
// request into a 500. A value that is not valid percent-encoding is kept raw;
// it will simply fail session lookup.
function decodeCookieValue(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
export function sessionCookie(sid: string, maxAgeSeconds = Math.floor(sessionLimits().idle / 1000)): string {
  return `${COOKIE}=${sid}; HttpOnly; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=${maxAgeSeconds}${SECURE_COOKIES ? '; Secure' : ''}`;
}
export function clearCookie(): string {
  return `${COOKIE}=; HttpOnly; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=0${SECURE_COOKIES ? '; Secure' : ''}`;
}

// ---------- device cookie (per-account sign-in backoff) ----------
// OWASP's device-cookie pattern: a browser that signed in to an account
// before proves it with an entry signed for that account's id and current
// password salt, and its failed tries count on the entry's own key instead of
// the account's. Someone who knows only the address can then slow down every
// other browser, but never the ones its owner uses. A password change or reset
// replaces the salt, so every entry issued before it stops counting.
export const DEVICE_COOKIE = 'aldine_device';
const DEVICE_DAYS = 365;
/** Accounts one browser stays trusted for; the oldest entry drops out. */
const DEVICE_ENTRIES = 5;
const NONCE_RE = /^[A-Za-z0-9_-]{16}$/;
const ENTRY_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

function deviceSig(user: User, nonce: string): Buffer {
  return crypto.createHmac('sha256', subkey('device-cookie')).update(JSON.stringify([user.id, user.salt, nonce])).digest();
}
function deviceEntries(cookieHeader: string | undefined): string[] {
  const raw = parseCookies(cookieHeader)[DEVICE_COOKIE];
  return raw ? raw.split('~').slice(0, DEVICE_ENTRIES) : [];
}
/** The entry's nonce when it is a valid entry for `user`. */
function entryFor(entry: string, user: User): string | null {
  const [nonce, sig, extra] = entry.split('.');
  if (extra !== undefined || !nonce || !sig || !NONCE_RE.test(nonce)) return null;
  let got: Buffer;
  try { got = Buffer.from(sig, 'base64url'); } catch { return null; }
  const want = deviceSig(user, nonce);
  return got.length === want.length && crypto.timingSafeEqual(got, want) ? nonce : null;
}
/** Whether this browser signed in before to the account behind a provider's subject. */
export async function trustedForSubject(cookieHeader: string | undefined, subject: string): Promise<boolean> {
  const entries = deviceEntries(cookieHeader);
  if (!entries.length) return false;
  const link = await db().findSignInLink(subject);
  const user = (await db().findUserBySubject(subject)) ?? (link ? await db().getUser(link.userId) : null);
  return !!user && entries.some((entry) => entryFor(entry, user) !== null);
}
/** The nonce of this browser's entry for the account that has `email` (as
 *  typed), or null, also when no password account has it. */
export async function trustedDevice(cookieHeader: string | undefined, email: string): Promise<string | null> {
  const entries = deviceEntries(cookieHeader);
  if (!entries.length) return null;
  const user = await findAccountByAddress(email.trim().toLowerCase());
  if (!user || user.provider || !user.hash) return null;
  for (const entry of entries) {
    const nonce = entryFor(entry, user);
    if (nonce) return nonce;
  }
  return null;
}
/** Set-Cookie after a correct sign-in: a fresh entry for the account first,
 *  the browser's entries for its other accounts after it. */
export async function deviceCookie(cookieHeader: string | undefined, userId: string): Promise<string | null> {
  const user = await db().getUser(userId);
  if (!user) return null;
  const nonce = crypto.randomBytes(12).toString('base64url');
  const others = deviceEntries(cookieHeader).filter((entry) => ENTRY_RE.test(entry) && !entryFor(entry, user));
  const value = [`${nonce}.${deviceSig(user, nonce).toString('base64url')}`, ...others].slice(0, DEVICE_ENTRIES).join('~');
  return `${DEVICE_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=${COOKIE_PATH}; Max-Age=${DEVICE_DAYS * 86400}${SECURE_COOKIES ? '; Secure' : ''}`;
}

export function sidFromRequest(cookieHeader: string | undefined): string | undefined {
  return parseCookies(cookieHeader)[COOKIE];
}
export function userFromRequest(cookieHeader: string | undefined): Promise<PublicUser | null> {
  if (!AUTH_ENABLED) return Promise.resolve(null);
  return verifyToken(sidFromRequest(cookieHeader));
}
/** userFromRequest for an HTTP request, which renews the session when it is
 *  due and `renew`. `cookie`: the Set-Cookie its response carries then, so
 *  the browser keeps the cookie as long as the server keeps the session. A
 *  collab socket has no response to carry one and uses userFromRequest. */
export async function resumeSession(cookieHeader: string | undefined, renew = true): Promise<{ user: PublicUser; cookie: string | null } | null> {
  if (!AUTH_ENABLED) return null;
  const sid = sidFromRequest(cookieHeader);
  const r = await signedIn(sid, renew);
  if (!r) return null;
  const left = r.renewedExp === null ? 0 : Math.floor((r.renewedExp - Date.now()) / 1000);
  return { user: r.user, cookie: left > 0 ? sessionCookie(sid!, left) : null };
}
