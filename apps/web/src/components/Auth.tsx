import { createContext, useContext, useEffect, useRef, useState, type JSX } from 'react';
import { useLocation } from 'react-router-dom';
import { BASE_PATH, withBase } from '../basePath';
import { api, ApiError, AuthUser, OAuthProviderInfo, type AccessibleEngines, type GuestInfo } from '../api';
import Wordmark from './Wordmark';
import { OperatorCredit, SignupAgreement, SupportLink } from './Operator';
import { INSTANCE } from '../instance';
import { useDocumentTitle } from '../util/documentTitle';
import { appSignInStarts, projectSignInStarts } from '../util/signInStart';
import { projectOfPath } from '../util/projectResume';
import { keepShareLink, pendingShareLink } from '../util/shareLink';
import GuestJoin, { type LinkOffer } from './GuestJoin';
import DirectorySignIn, { directoryAccount } from './DirectorySignIn';
import { safeSession } from '../util/safeStorage';
import { useToast, useToastDismiss } from './Toast';

/** The outcome of following a confirmation link, for the banner to show. */
export interface EmailNotice { tone: 'ok' | 'error'; text: string }

interface AuthState {
  loading: boolean;
  authEnabled: boolean;
  user: AuthUser | null;
  /** Instance administrator (server allow-list); gates the /admin link only,
   *  the server enforces the routes. */
  admin: boolean;
  /** Whether the server has said what this account may do: until then
   *  `admin` is only not known to be true. `askRights` asks again. */
  rights: 'known' | 'asking' | 'failed';
  askRights(): void;
  providers: OAuthProviderInfo[];
  passwordAuth: boolean;
  /** ALDINE_MCP=1 on this server — the Agent access card must not advertise a connector URL that answers 404. */
  mcpEnabled: boolean;
  /** The instance lets the agent push and pull, where a project's owner allows it. */
  mcpSync: boolean;
  /** The instance runs the experimental runner and this account may use it (docs/RUNNER.md). */
  runner: boolean;
  /** The onboarding tour is on for this instance (ALDINE_TOUR=0 turns it off). */
  tourOn: boolean;
  /** With which engines this server makes accessible PDFs; null when it makes none. */
  accessible: AccessibleEngines | null;
  /** ALDINE_PUBLIC_URL as the server knows it (null when unset). */
  publicUrl: string | null;
  /** Confirmation links go out by mail (otherwise the operator relays them from the log). */
  sendsEmail: boolean;
  /** ALDINE_SIGNUP=approval: new accounts wait until an administrator approves them. */
  signupApproval: boolean;
  /** Largest project ZIP the server imports, in MB (ALDINE_IMPORT_MAX_MB). */
  importMaxMb: number;
  /** The server connects to outside services: literature search, Zotero. */
  outside: boolean;
  emailNotice: EmailNotice | null;
  clearEmailNotice(): void;
  setUser(u: AuthUser | null): void;
  refresh(): Promise<void>;
  /** Not signed in, and a guest in this project through a share link: the
   *  project's page opens, nothing else does (GuestScope). */
  guest: GuestInfo | null;
  setGuest(g: GuestInfo | null): void;
}

/** What a server that does not report its limit accepts (every release before ALDINE_IMPORT_MAX_MB). */
const DEFAULT_IMPORT_MAX_MB = 60;

const Ctx = createContext<AuthState>({ loading: true, authEnabled: false, user: null, admin: false, rights: 'asking', askRights: () => {}, providers: [], passwordAuth: true, mcpEnabled: false, mcpSync: false, runner: false, tourOn: false, accessible: null, publicUrl: null, sendsEmail: false, signupApproval: false, importMaxMb: DEFAULT_IMPORT_MAX_MB, outside: true, emailNotice: null, clearEmailNotice: () => {}, setUser: () => {}, refresh: async () => {}, guest: null, setGuest: () => {} });

const CONFIRM_PARAM = 'confirm_email';
const CONFIRMED = 'Your email address is confirmed. Projects shared with it are in your list now, and invitations to it are on this page.';
/** Drop the confirmation token from the address bar, keeping everything else. */
function stripConfirmParam() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(CONFIRM_PARAM)) return;
  url.searchParams.delete(CONFIRM_PARAM);
  window.history.replaceState({}, '', url.pathname + url.search + url.hash);
}

/** The OAuth consent page validates the requesting client BEFORE asking for
 *  credentials and renders the sign-in form itself, so the provider's gate
 *  must let it mount while signed out. So does an invitation page, which
 *  says who the invitation is for before asking anyone to sign in. */
/** Set by Account settings right before it leaves for the sign-in page of an
 *  account it just deleted; read once there. */
export const ACCOUNT_DELETED_KEY = 'aldine.accountDeleted';
const ACCOUNT_DELETED = 'Your account is deleted, together with the projects you owned.';
const ACCOUNT_DELETED_HANDED_ON = 'Your account is deleted. The projects you shared with a co-author go on with them; the others are deleted too.';
const SELF_GATED_PATHS = ['/oauth/authorize'];
const SELF_GATED_PREFIXES = ['/invite/'];
/** Opens the form on "create an account": a "Request access" button elsewhere links here. */
export const SIGNUP_PATH = '/signup';
/** Longest sign-up note the server keeps (auth.NOTE_MAX). */
const NOTE_MAX = 500;

export function useAuth() { return useContext(Ctx); }

/** The project whose page this is, base path stripped, or null. */
function pageProject(): string | null {
  const path = window.location.pathname;
  return path.startsWith(BASE_PATH) ? projectOfPath(path.slice(BASE_PATH.length) || '/') : null;
}

/** A guest's access covers their project's page alone: anywhere else the
 *  app is signed out, and the sign-in form comes up. Inside the router. */
export function GuestScope({ children }: { children: React.ReactNode }) {
  const { user, guest, setGuest } = useAuth();
  const { pathname } = useLocation();
  const away = !user && !!guest && projectOfPath(pathname) !== guest.projectId;
  useEffect(() => { if (away) setGuest(null); }, [away]);
  return away ? null : <>{children}</>;
}

const RIGHTS_TOAST = 'account-rights';
type Me = Awaited<ReturnType<typeof api.me>>;
/** The account with the addresses it holds: the server's rights can change with either. */
const accountKey = (u: AuthUser) => JSON.stringify([u.id, u.email, !!u.emailPending, u.emails ?? []]);
const rightsIn = (me: Me) => (me.user ? { id: me.user.id, of: accountKey(me.user), admin: !!me.admin, runner: me.runner === true } : null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  /** What the server lets this account do, and the account it was asked for. */
  const [rights, setRights] = useState<{ id: string; of: string; admin: boolean; runner: boolean } | null>(null);
  /** The account the question failed for, and how often it was asked by hand. */
  const [unanswered, setUnanswered] = useState<string | null>(null);
  const [asks, setAsks] = useState(0);
  const askRights = () => { setUnanswered(null); setAsks((n) => n + 1); };
  const toast = useToast();
  const dismissToast = useToastDismiss();
  const [providers, setProviders] = useState<OAuthProviderInfo[]>([]);
  const [passwordAuth, setPasswordAuth] = useState(true);
  const [mcpEnabled, setMcpEnabled] = useState(false);
  const [mcpSync, setMcpSync] = useState(false);
  const [tourOn, setTourOn] = useState(false);
  const [accessible, setAccessible] = useState<AccessibleEngines | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [sendsEmail, setSendsEmail] = useState(false);
  const [signupApproval, setSignupApproval] = useState(false);
  const [importMaxMb, setImportMaxMb] = useState(DEFAULT_IMPORT_MAX_MB);
  const [outside, setOutside] = useState(true);
  const [emailNotice, setEmailNotice] = useState<EmailNotice | null>(null);
  const [guest, setGuest] = useState<GuestInfo | null>(null);
  const [deletedNotice] = useState<string | null>(() => {
    const deleted = safeSession.get(ACCOUNT_DELETED_KEY);
    if (!deleted) return null;
    safeSession.remove(ACCOUNT_DELETED_KEY);
    return deleted === 'handed-on' ? ACCOUNT_DELETED_HANDED_ON : ACCOUNT_DELETED;
  });
  // Arriving from a confirmation link (…/?confirm_email=…). The token stays in
  // the address bar until it is used, so a reload on the sign-in form keeps it.
  const [confirmToken, setConfirmToken] = useState<string | null>(() => new URLSearchParams(window.location.search).get(CONFIRM_PARAM));

  const refresh = async () => {
    try {
      const me = await api.me();
      const page = pageProject();
      const asGuest = me.authEnabled && !me.user && page ? (await api.guestMe(page).catch(() => ({ guest: null }))).guest : null;
      setAuthEnabled(me.authEnabled);
      setUser(me.user);
      setGuest(asGuest);
      setRights(rightsIn(me));
      setProviders(me.providers || []);
      setPasswordAuth(me.passwordAuth !== false);
      setMcpEnabled(me.mcpEnabled === true);
      setMcpSync(me.mcpSync === true);
      // a server from before the switch has the tour's offer on
      setTourOn(me.tour !== false);
      setAccessible(me.accessible ?? null);
      setPublicUrl(me.publicUrl || null);
      setSendsEmail(me.sendsEmail === true);
      setOutside(me.outside !== false);
      setImportMaxMb(typeof me.importMaxMb === 'number' && me.importMaxMb > 0 ? me.importMaxMb : DEFAULT_IMPORT_MAX_MB);
      setSignupApproval(me.signup === 'approval');
    } catch {
      setAuthEnabled(false);
      setUser(null);
      setRights(null);
    }
    setLoading(false);
  };

  useEffect(() => { refresh(); }, []);

  // Signing in and confirming an address answer with the account alone, not
  // with what it may do here. The administrators' list goes by confirmed address.
  const account = user && accountKey(user);
  useEffect(() => {
    setUnanswered(null);
    if (!account) { setRights(null); return; }
    if (rights?.of === account) return;
    let live = true;
    api.me().then((me) => {
      if (me.user?.id !== user.id) throw new Error('another account answered');
      if (live) setRights({ ...rightsIn(me)!, of: account });
    }).catch(() => {
      if (!live) return;
      setUnanswered(account);
      // the admin page says it in its own place
      if (window.location.pathname !== withBase('/admin')) toast('Could not check what your account may do on this server, so “Server admin” may be missing from the menu.', 'error', { label: 'Try again', testId: 'rights-retry', key: RIGHTS_TOAST, sticky: true, onClick: askRights });
    });
    return () => { live = false; dismissToast(RIGHTS_TOAST); };
  }, [account, asks]); // eslint-disable-line react-hooks/exhaustive-deps
  // never the rights of the account before, not even for one render
  const mine = user && rights && rights.id === user.id ? rights : null;

  // The server confirms only for the account the link was sent for, so this
  // waits until someone is signed in. The link may be for the account's own
  // address or a further one; only the server knows which. An account with
  // nothing waiting cannot tell whether the link was its own (the link's
  // digest is gone once confirmed), so the notice covers a link meant for
  // another account too; that link still works there, since nothing was spent.
  useEffect(() => {
    if (!confirmToken || !user) return;
    const token = confirmToken;
    setConfirmToken(null);
    stripConfirmParam();
    api.confirmEmail(token).then(
      (r) => {
        setUser(r.user);
        if (r.address === null) {
          setEmailNotice({ tone: 'ok', text: `The address of the account you are signed in to${r.user.email ? ` (${r.user.email})` : ''} is already confirmed. If the link is for another account, sign out, open the link again and sign in to that account.` });
        } else if (r.address && r.address !== r.user.email) {
          setEmailNotice({ tone: 'ok', text: `${r.address} is confirmed. It signs in to this account, and projects and invitations sent to it are yours now.` });
        } else {
          setEmailNotice({ tone: 'ok', text: CONFIRMED });
        }
      },
      (err: any) => setEmailNotice({ tone: 'error', text: err.message }),
    );
  }, [confirmToken, user]);

  if (loading) return <div style={{ height: '100%' }} />;

  // Show the login/reset screen when signed out, OR when a reset link was opened
  // in an already-signed-in session (otherwise the ?reset_token= link does nothing).
  const hasResetToken = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('reset_token');
  const selfGated = typeof window !== 'undefined' && (SELF_GATED_PATHS.some((p) => window.location.pathname === withBase(p))
    || SELF_GATED_PREFIXES.some((p) => window.location.pathname.startsWith(withBase(p))));
  const projectId = typeof window !== 'undefined' ? pageProject() : null;
  const guestHere = !user && !!guest && guest.projectId === projectId;
  if (authEnabled && (!user || hasResetToken) && !selfGated && !(guestHere && !hasResetToken)) {
    const forComment = !!projectId && new URLSearchParams(window.location.search).has('comment');
    const signIn = (link?: LinkOffer) => (
      <LoginScreen
        {...(link ? {
          heading: `Sign in to open “${link.project}”.`,
          registerHeading: `Create an account to open “${link.project}”.`,
          bothModes: true,
        } : projectId ? { heading: forComment ? 'Sign in to open the comment.' : 'Sign in to open the project.' } : {})}
        providers={providers}
        passwordAuth={passwordAuth}
        startWithSignUp={typeof window !== 'undefined' && window.location.pathname === withBase(SIGNUP_PATH)}
        signupApproval={signupApproval}
        sendsEmail={sendsEmail}
        onAuthed={(u) => setUser(u)}
        onStart={() => {
          // Shown in place of a project's page: an SSO sign-in comes back to it.
          const path = window.location.pathname;
          const id = path.startsWith(BASE_PATH) ? projectOfPath(path.slice(BASE_PATH.length)) : null;
          // A share link's token goes along: the provider's callback drops the query and the fragment.
          if (id) { keepShareLink(id, window.location); projectSignInStarts(id, undefined, undefined, window.location.search); } else appSignInStarts();
        }}
        notice={confirmToken && !user ? 'Sign in to confirm your email address.' : deletedNotice ?? (link ? `You’re invited to this project. ${link.can}${passwordAuth ? ' New here? Create an account first.' : ''}` : undefined)}
        confirmToken={confirmToken && !user ? confirmToken : undefined}
        onConfirmLinkUsed={(signedIn) => {
          setConfirmToken(null);
          stripConfirmParam();
          if (signedIn) setEmailNotice({ tone: 'ok', text: CONFIRMED });
        }}
      />
    );
    // A share link to the project may let people in without an account.
    const token = !user && projectId ? linkTokenOnArrival(projectId) : null;
    if (token && projectId) return <GuestJoin key={projectId} projectId={projectId} token={token} signIn={signIn} onJoined={setGuest} />;
    return signIn();
  }

  return <Ctx.Provider value={{ loading, authEnabled, user, admin: !!mine?.admin, rights: mine ? 'known' : unanswered && unanswered === account ? 'failed' : 'asking', askRights, providers, passwordAuth, mcpEnabled, mcpSync, runner: !!mine?.runner, tourOn, accessible, publicUrl, sendsEmail, signupApproval, importMaxMb, outside, emailNotice, clearEmailNotice: () => setEmailNotice(null), setUser, refresh, guest: user ? null : guest, setGuest }}>{children}</Ctx.Provider>;
}

/** The share link token project `projectId`'s page came with, kept for
 *  the session and dropped from the address bar (a reload keeps it; a
 *  referrer or a bookmark does not get it). */
function linkTokenOnArrival(projectId: string): string | null {
  const rest = keepShareLink(projectId, window.location);
  if (rest !== null) window.history.replaceState(window.history.state, '', window.location.pathname + rest.search + rest.hash);
  return pendingShareLink(projectId);
}

type Mode = 'login' | 'register' | 'forgot' | 'reset';

const PROVIDER_ICON: Record<string, JSX.Element> = {
  orcid: (
    <svg width="15" height="15" viewBox="0 0 256 256" aria-hidden="true"><circle cx="128" cy="128" r="128" fill="#A6CE39"/><path fill="#fff" d="M86.3 186.2H70.9V79.1h15.4v107.1zM108.9 79.1h41.6c39.6 0 57 28.3 57 53.6 0 27.5-21.5 53.6-56.8 53.6h-41.8V79.1zm15.4 93.3h24.5c34.9 0 42.9-26.5 42.9-39.7 0-21.5-13.7-39.7-43.7-39.7h-23.7v79.4zM88.7 56.8c0 5.5-4.5 10.1-10.1 10.1s-10.1-4.6-10.1-10.1c0-5.6 4.5-10.1 10.1-10.1s10.1 4.6 10.1 10.1z"/></svg>
  ),
  github: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
  ),
  oidc: (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="5.5" cy="10.5" r="3"/><path d="M7.6 8.4 14 2m-2.5 2.5 1.8 1.8M9.8 6.2l1.4 1.4"/></svg>
  ),
  google: (
    <svg width="15" height="15" viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.47.89 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>
  ),
};

/** `heading`/`registerHeading` keep the caller's context ("connect Claude")
 *  on both the sign-in and the sign-up step; `notice` is an info line shown
 *  on arrival (why the person is back at the form) — `noticeTone` 'warn' for
 *  a setback (an ended session), the default green for a completed step.
 *  `initialEmail` fills the address in (the one an invitation is for).
 *  `signupApproval`: new accounts wait for an administrator, and the form
 *  says so before anyone signs up. `confirmToken` goes along with the
 *  sign-in: an account that waits for approval has no session to confirm
 *  its address with afterwards; `onConfirmLinkUsed` runs once the server
 *  used it (`signedIn` false when the account still waits). `sendsEmail`:
 *  reset links go out by mail; otherwise only the administrator has them.
 *  `invite`: the invitation this form answers; the confirmation link of an
 *  account created here leads back to it. `startWithSignUp`: open on
 *  "create an account" instead of "sign in" (SIGNUP_PATH). */
export function LoginScreen({ providers, passwordAuth, startWithSignUp, signupApproval, sendsEmail, onAuthed, onStart, heading, registerHeading, notice, noticeTone, initialEmail, confirmToken, onConfirmLinkUsed, bothModes, invite }: {
  providers: OAuthProviderInfo[];
  passwordAuth: boolean;
  startWithSignUp?: boolean;
  signupApproval?: boolean;
  sendsEmail?: boolean;
  onAuthed(u: AuthUser): void;
  /** A sign-in starts here: a provider link followed, or the form sent to sign in or register. */
  onStart?(): void;
  heading?: string;
  registerHeading?: string;
  notice?: string;
  noticeTone?: 'ok' | 'warn';
  initialEmail?: string;
  confirmToken?: string;
  onConfirmLinkUsed?(signedIn: boolean): void;
  /** Signing in and creating an account sit side by side, for someone who
   *  may have no account yet (an invitation). */
  bothModes?: boolean;
  invite?: string;
}) {
  const [mode, setMode] = useState<Mode>(startWithSignUp && !providers.some((p) => p.form) ? 'register' : 'login');
  const [email, setEmail] = useState(initialEmail ?? '');
  const [name, setName] = useState('');
  /** What the person will use Aldine for: asked only when an administrator approves sign-ups. */
  const [note, setNote] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState(notice ?? '');
  const infoLine = info && <p className={`login__info${info === notice && noticeTone === 'warn' ? ' login__info--warn' : ''}${bothModes ? ' login__info--lead' : ''}`} role="status" data-testid="auth-info">{info}</p>;
  /** The account waits for an administrator's approval: what happens next. */
  const [waiting, setWaiting] = useState('');
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  // only a 401 is the password's fault; a rate limit or a dropped connection is not
  const [badCredentials, setBadCredentials] = useState(false);
  // A throttled sign-in: the button waits out the server's Retry-After.
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const waitLeft = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  useEffect(() => {
    if (!waitUntil) return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= waitUntil) { setWaitUntil(0); window.clearInterval(t); }
    }, 250);
    return () => window.clearInterval(t);
  }, [waitUntil]);

  // The arrival notice says why the person is here; it outlasts a switch to
  // sign-up and a failed attempt.
  // With a directory its form comes first, and the form for an Aldine password
  // opens on request: two pairs of name and password on one page invite typing
  // one into the other. A link about an Aldine password opens that form.
  const directory = providers.find((p) => p.form);
  const redirects = providers.filter((p) => !p.form);
  const [ownPassword, setOwnPassword] = useState(!!confirmToken);
  const passwordForm = passwordAuth && (!directory || ownPassword || mode === 'forgot' || mode === 'reset');
  const showDirectory = !!directory && !passwordForm;

  const reset = () => { setError(''); setBadCredentials(false); setInfo((i) => (notice && i === notice ? i : '')); setWaiting(''); setWaitUntil(0); };

  // Arriving from a password-reset email link (…/?reset_token=…): pre-fill the
  // token and jump straight to the "set a new password" step.
  useEffect(() => {
    const url = new URL(window.location.href);
    const t = url.searchParams.get('reset_token');
    if (t) {
      setToken(t);
      setMode('reset');
      setInfo('Set a new password below.');
      // strip only reset_token, preserving any co-arriving query params / hash
      url.searchParams.delete('reset_token');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    }
  }, []);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || waitLeft > 0) return;
    reset();
    setBusy(true);
    if (mode === 'login' || mode === 'register') onStart?.();
    try {
      if (mode === 'login') {
        const r = await api.login(email.trim(), password, confirmToken);
        if (r.emailConfirmed) onConfirmLinkUsed?.(true);
        onAuthed(r.user);
      } else if (mode === 'register') {
        const r = await api.register(email.trim(), password, name.trim() || undefined, invite, signupApproval ? note.trim() || undefined : undefined);
        if (!r.awaitingApproval) { onAuthed(r.user); return; }
        setMode('login'); setPassword(''); setBusy(false);
        setWaiting(r.message ?? '');
        return;
      } else if (mode === 'forgot') {
        const r = await api.resetRequest(email.trim());
        if (r.token) { setToken(r.token); setMode('reset'); setInfo('Reset token issued (self-host mode). Set a new password below.'); }
        else if (sendsEmail) { setInfo('If an account exists for that email, a reset link has been sent.'); }
        else { setInfo('This server doesn’t send email. Ask the administrator for a reset link.'); }
        setBusy(false);
        return;
      } else if (mode === 'reset') {
        const { revokedTokens } = await api.resetPassword(token.trim(), password);
        setInfo(revokedTokens ? 'Password updated, and agent access was revoked. Sign in, then reconnect your agents.' : 'Password updated. You can sign in now.');
        setMode('login'); setPassword(''); setBusy(false);
        return;
      }
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'awaiting-approval') {
        setWaiting(err.message);
        if (confirmToken) onConfirmLinkUsed?.(false);
        setBusy(false);
        return;
      }
      setError(bothModes && mode === 'login' && err instanceof ApiError && err.status === 401 ? `${err.message}. If you have no account here yet, choose Create an account.` : err.message);
      // A wrong password is typed again: it is selected, ready to be replaced.
      if (mode === 'login' && err instanceof ApiError && err.status === 401) {
        setBadCredentials(true);
        requestAnimationFrame(() => { passwordRef.current?.focus(); passwordRef.current?.select(); });
      }
      if (err instanceof ApiError && err.status === 429 && err.retryAfter) { setNow(Date.now()); setWaitUntil(Date.now() + err.retryAfter * 1000); }
      setBusy(false);
    }
  };
  const approvalNote = signupApproval && <p className="login__hint login__approval" data-testid="auth-approval-note">{invite
    ? 'An administrator of this server approves new accounts before they can sign in. An account with the address or ORCID iD this invitation is for needs no approval.'
    : 'An administrator of this server approves new accounts before they can sign in.'}</p>;

  const title = mode === 'login' ? (heading ?? 'Sign in to your projects.')
    : mode === 'register' ? (registerHeading ?? 'Create an account to get started.')
    : mode === 'forgot' ? 'Reset your password.'
    : 'Set a new password.';
  useDocumentTitle(mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create an account' : 'Reset password');
  const submitLabel = mode === 'login' ? (busy ? 'Signing in…' : 'Sign in')
    : mode === 'register' ? (busy ? 'Creating account…' : 'Create account')
    : mode === 'forgot' ? (busy ? 'Sending…' : 'Send reset link')
    : (busy ? 'Setting password…' : 'Set password');

  const switchMode = () => { reset(); setMode(mode === 'login' ? 'register' : 'login'); };
  const submitButton = (
    <button type="submit" className="btn btn--primary login__submit" disabled={busy || waitLeft > 0} aria-busy={busy || undefined} data-testid="auth-submit">
      {waitLeft > 0 && !busy ? `Try again in ${waitLeft} s` : submitLabel}
    </button>
  );

  return (
    <main className="login">
      <div className="login__card">
        <h1 className="home__brand"><Wordmark height={21} /></h1>
        <p className="login__tagline">Write LaTeX together. Fast, versioned, yours.</p>
        <h2 className="login__title">{title}</h2>
        {/* someone who may have no account yet reads why they are here before the fields */}
        {bothModes && infoLine}

        {/* a reset is for a password; the providers stay on the sign-in and sign-up screens */}
        {showDirectory && !bothModes && infoLine}
        {showDirectory && <DirectorySignIn provider={directory} noteMax={NOTE_MAX} onAuthed={onAuthed} onStart={onStart} />}
        {showDirectory && redirects.length > 0 && <div className="login__or">or</div>}
        {(mode === 'login' || mode === 'register') && redirects.map((p) => (
          <a key={p.id} className="btn login__oauth" href={withBase(`/api/auth/oauth/${p.id}`)} onClick={onStart} data-testid={`oauth-${p.id}`}>
            {PROVIDER_ICON[p.id]}
            {p.label === 'Single sign-on' ? 'Continue with single sign-on' : `Continue with ${p.label}`}
          </a>
        ))}
        {(mode === 'login' || mode === 'register') && redirects.length > 0 && passwordForm && <div className="login__or">or</div>}

        {!passwordAuth && providers.length === 0 && (
          <p className="login__error" role="alert">No sign-in method is configured. {INSTANCE?.support ? <>Contact <SupportLink /></> : 'Contact the administrator.'}</p>
        )}
        {!passwordAuth && providers.length > 0 && approvalNote}
        {/* Without passwords, a first "Continue with" is how an account is created. */}
        {!passwordAuth && providers.length > 0 && <SignupAgreement action="continuing" />}

        {showDirectory && passwordAuth && (
          <p className="login__alt">
            No directory account?{' '}
            <button type="button" className="link-button" data-testid="auth-own-password" onClick={() => { reset(); setOwnPassword(true); }}>Sign in with an Aldine password</button>
          </p>
        )}
        {passwordForm && directory && (mode === 'login' || mode === 'register') && (
          <p className="login__alt login__alt--lead">
            <button type="button" className="link-button" data-testid="auth-directory" onClick={() => { reset(); setMode('login'); setOwnPassword(false); }}>Sign in with {directoryAccount(directory.label)}</button>
          </p>
        )}
        {passwordForm && (
          <>
            <form className="login__form" onSubmit={submit} noValidate aria-label={title}>
              {mode === 'register' && (
                <div className="login__field">
                  <label className="field__label" htmlFor="auth-name">Name <span className="login__optional">(optional)</span></label>
                  <input id="auth-name" className="input login__input" name="name" autoComplete="name" value={name} maxLength={100} data-testid="auth-name" autoFocus={!!initialEmail} onChange={(e) => setName(e.target.value)} />
                </div>
              )}
              {mode !== 'reset' && (
                <div className="login__field">
                  <label className="field__label" htmlFor="auth-email">Email</label>
                  <input id="auth-email" className="input login__input" type="email" name="email" autoComplete="username" inputMode="email" autoCapitalize="none" spellCheck={false} value={email} data-testid="auth-email" autoFocus={!initialEmail} onChange={(e) => setEmail(e.target.value)} />
                </div>
              )}
              {mode === 'reset' && (
                <div className="login__field">
                  <label className="field__label" htmlFor="auth-token">Reset token</label>
                  <input id="auth-token" className="input login__input" name="token" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={token} data-testid="auth-token" onChange={(e) => setToken(e.target.value)} />
                </div>
              )}
              {mode !== 'forgot' && (
                <div className={`login__field${mode === 'login' ? ' login__field--forgot' : ''}`}>
                  <label className="field__label" htmlFor="auth-password">{mode === 'reset' ? 'New password' : 'Password'}</label>
                  <input
                    ref={passwordRef}
                    id="auth-password"
                    className="input login__input"
                    type="password"
                    name="password"
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    aria-describedby={mode === 'login' ? (error ? 'auth-error' : undefined) : 'auth-password-hint'}
                    aria-invalid={(mode === 'login' && badCredentials) || undefined}
                    value={password}
                    data-testid="auth-password"
                    autoFocus={!!initialEmail && mode === 'login'}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  {/* after the input in the DOM, so Tab from the email reaches the password first; the grid puts it in the label row */}
                  {mode === 'login' && (
                    <button type="button" className="link-button login__forgot" data-testid="auth-forgot" onClick={() => { reset(); setMode('forgot'); }}>Forgot password?</button>
                  )}
                  {mode !== 'login' && <p className="login__hint" id="auth-password-hint">At least 8 characters.</p>}
                </div>
              )}

              {mode === 'register' && signupApproval && (
                <div className="login__field">
                  <label className="field__label" htmlFor="auth-note">What will you use Aldine for? <span className="login__optional">(optional)</span></label>
                  <textarea id="auth-note" className="input login__note" name="note" rows={3} value={note} maxLength={NOTE_MAX} aria-describedby="auth-note-hint" data-testid="auth-note" onChange={(e) => setNote(e.target.value)} />
                  <p className="login__hint" id="auth-note-hint">For example your research group and institution. The administrators read it before they approve your account.</p>
                </div>
              )}

              {mode === 'register' && approvalNote}
              {mode === 'register' && <SignupAgreement />}

              {error && <p className="login__error" id="auth-error" role="alert" data-testid="auth-error">{error}</p>}
              {!bothModes && infoLine}
              {waiting && <p className="login__info login__info--warn" role="status" data-testid="auth-waiting">{waiting}</p>}

              {bothModes && (mode === 'login' || mode === 'register') ? (
                <div className="login__choice">
                  {submitButton}
                  <button type="button" className="btn login__submit" data-testid="auth-switch" onClick={switchMode}>
                    {mode === 'login' ? 'Create an account' : 'Sign in instead'}
                  </button>
                </div>
              ) : submitButton}
            </form>

            {!bothModes && (mode === 'login' || mode === 'register') && (
              <p className="login__alt">
                {mode === 'login' ? 'Need an account? ' : 'Have an account? '}
                <button type="button" className="link-button" data-testid="auth-switch" onClick={switchMode}>{mode === 'login' ? 'Sign up' : 'Sign in'}</button>
              </p>
            )}
            {(mode === 'forgot' || mode === 'reset') && (
              <p className="login__alt">
                <button type="button" className="link-button" data-testid="auth-back" onClick={() => { reset(); setMode('login'); }}>Back to sign in</button>
              </p>
            )}
          </>
        )}
        <OperatorCredit />
      </div>
    </main>
  );
}
