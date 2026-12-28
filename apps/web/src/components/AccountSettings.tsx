import { createContext, KeyboardEvent as ReactKeyboardEvent, ReactNode, useContext, useEffect, useId, useRef, useState } from 'react';
import { api, AccessToken, AccountDeletion, ApiError, AuthUser, OAuthProviderInfo, PersonalTemplateRepo, ProjectSummary, RemoteConnectionRow, SignInMethods as Methods } from '../api';
import { remoteDescriptor } from '../remotes';
import { useToast } from './Toast';
import { useDialogs } from './Dialogs';
import { confirmDisconnect } from './RemoteAccess';
import { ACCOUNT_DELETED_KEY, useAuth } from './Auth';
import { directoryAccount } from './DirectorySignIn';
import { withBase } from '../basePath';
import { safeSession } from '../util/safeStorage';
import Modal from './Modal';
import Switch from './Switch';
import EmailAddresses from './EmailAddresses';
import Segmented from './Segmented';
import { SettingsGroup, SettingsRow, useRefocus, useSavedFlash } from './SettingsGroup';
import { AvatarFace } from './AvatarFace';
import { initials } from '../util/homeList';
import { IconArchive, IconChevronLeft, IconChevronRight, IconLink, IconPeople, IconShield, IconSpark } from './Icons';
import { friendlyDate } from '../util/dates';
import { ClaudeConnectSteps, useConnectorUrl } from './ClaudeConnect';
import LoadError from './LoadError';
import { storageLine } from '../util/storage';
import { useMediaQuery } from '../util/useMediaQuery';
import { startTour } from '../tour/state';

/** A confirmation shown in place of the pane it came from, with a way back:
 *  one dialog layer at a time, never a second modal stacked on this one. */
interface Confirm { title: string; testId: string; body: ReactNode }
const ConfirmContext = createContext<{ show(c: Confirm): void; hide(): void }>({ show: () => {}, hide: () => {} });
const useConfirm = () => useContext(ConfirmContext);

/** What this account's projects occupy against the server's storage limit.
 *  Shown only when the server sets one (ALDINE_STORAGE_QUOTA_MB). */
function StorageGroup() {
  const [storage, setStorage] = useState<{ usedBytes: number; limitBytes: number } | null>(null);
  useEffect(() => { api.usage().then((u) => setStorage(u.storage ?? null), () => {}); }, []);
  if (!storage || !storage.limitBytes) return null;
  const over = storage.usedBytes >= storage.limitBytes;
  return (
    <SettingsGroup
      title="Storage"
      footer={over ? <span className="settings-group__footer--error" data-testid="account-storage-over">Your projects use all of your storage. Uploads, imports, new projects and duplicates are refused until you delete files or projects, or empty the trash. Editing keeps working.</span> : undefined}
    >
      <SettingsRow label="Your projects" testId="account-storage-row">
        <span className={`settings-row__value${over ? ' settings-row__value--error' : ''}`} data-testid="account-storage">{storageLine(storage.usedBytes, storage.limitBytes)}</span>
      </SettingsRow>
    </SettingsGroup>
  );
}

/** A key stored under another ALDINE_SECRETS_KEY than the server has now. */
const KEY_UNREADABLE = 'This server can no longer read the key it saved. Disconnect and connect again, or ask the administrator.';

/** The git host accounts this user connected, each with Disconnect. A
 *  replacement token is entered where it is used: Clone from a host, or a
 *  project's Git access. */
function GitHosts() {
  const [rows, setRows] = useState<RemoteConnectionRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const toast = useToast();
  const dialogs = useDialogs();
  const load = () => api.remoteConnections().then((r) => { setRows(r); setFailed(false); }, () => setFailed(true));
  useEffect(() => { load(); }, []);
  const disconnect = async (r: RemoteConnectionRow) => {
    if (!(await confirmDisconnect(r.provider, dialogs))) return;
    try { await api.remoteDisconnect(r.provider); toast(`Disconnected ${remoteDescriptor(r.provider).label}`, 'ok'); load(); }
    catch (err: any) { toast(err.message, 'error'); }
  };
  return (
    <div className="settings-group__part" data-testid="account-git-hosts">
      {failed && <div className="settings-group__block"><LoadError text="Couldn’t load your git hosts." onRetry={load} testId="account-git-hosts-error" /></div>}
      {!failed && rows?.length === 0 && (
        <SettingsRow label="Git hosts" hint="Connect one from New → Clone, or from a project’s Git access" testId="account-git-none">
          <span className="settings-row__value settings-row__value--empty">None connected</span>
        </SettingsRow>
      )}
      {rows?.map((r) => (
        <SettingsRow
          key={r.provider}
          testId={`account-git-${r.provider}`}
          label={remoteDescriptor(r.provider).label}
          hint={<>{r.login}{r.baseUrl && <> on {r.baseUrl.replace(/^https?:\/\//, '')}</>}{r.unreadable && <span data-testid={`account-git-${r.provider}-unreadable`}>. {KEY_UNREADABLE}</span>}</>}
        >
          <button className="btn" onClick={() => disconnect(r)} aria-label={`Disconnect ${remoteDescriptor(r.provider).label}`} data-testid={`account-git-${r.provider}-disconnect`}>Disconnect</button>
        </SettingsRow>
      ))}
    </div>
  );
}

/** Template repositories only this account sees in the New project gallery.
 *  Hidden when the server turned them off (max 0) or answers 404. */
function PersonalTemplates() {
  const [data, setData] = useState<{ max: number; repos: PersonalTemplateRepo[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [ref, setRef] = useState('');
  const [folder, setFolder] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const dialogs = useDialogs();
  const [addRef, backToAdd] = useRefocus<HTMLButtonElement>(adding);
  const load = () => api.personalTemplateRepos().then((r) => { setData(r); setFailed(false); }, (err) => {
    if (err instanceof ApiError && err.status === 404) setData({ max: 0, repos: [] });
    else setFailed(true);
  });
  useEffect(() => { load(); }, []);
  if (data && data.max === 0 && !data.repos.length) return null;
  const reset = () => { setAdding(false); setLabel(''); setUrl(''); setRef(''); setFolder(''); setError(''); };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!url.trim()) { setError('Enter the repository’s https:// clone URL'); return; }
    setBusy(true);
    try {
      const { repo } = await api.addPersonalTemplateRepo({ label: label.trim() || undefined, url: url.trim(), ref: ref.trim() || undefined, path: folder.trim() || undefined });
      toast(`Added ${repo.label}: ${repo.templates} ${repo.templates === 1 ? 'template' : 'templates'}, shown only to you under New project`, 'ok');
      reset();
      load();
    } catch (err: any) {
      setError(err.message);
    }
    setBusy(false);
  };
  const remove = async (r: PersonalTemplateRepo) => {
    const yes = await dialogs.confirm({ title: `Remove ${r.label}?`, body: 'Its templates leave your gallery. Projects you started from them stay as they are, and the repository itself is not touched.', confirmLabel: 'Remove' });
    if (!yes) return;
    try { await api.removePersonalTemplateRepo(r.id); toast(`Removed ${r.label}`, 'ok'); load(); }
    catch (err: any) { toast(err.message, 'error'); }
  };
  const full = !!data && data.repos.length >= data.max;
  const form = (
    <form className="settings-form" onSubmit={add} noValidate data-testid="account-templates-form">
      <input className="input" value={url} onChange={(e) => { setUrl(e.target.value); setError(''); }} placeholder="https://github.com/you/latex-templates.git" aria-label="Repository URL" autoFocus spellCheck={false} autoComplete="off" aria-invalid={error ? true : undefined} data-testid="account-templates-url" />
      <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Name in the gallery (optional)" aria-label="Name in the gallery" maxLength={60} data-testid="account-templates-label" />
      <span className="settings-form__pair">
        <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Branch (default branch)" aria-label="Branch" spellCheck={false} autoComplete="off" data-testid="account-templates-ref" />
        <input className="input" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="Folder (repository root)" aria-label="Folder" spellCheck={false} autoComplete="off" data-testid="account-templates-path" />
      </span>
      {error
        ? <p className="settings-form__error" role="alert" data-testid="account-templates-error-text">{error}</p>
        : <p className="settings-form__hint">Each template is a folder with a <code>template.json</code>, like the shared template repositories. A private repository is read with your connection to its host under Git hosts.</p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={() => { backToAdd(); reset(); }} data-testid="account-templates-cancel">Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy || undefined} data-testid="account-templates-save">{busy ? 'Cloning…' : 'Add repository'}</button>
      </span>
    </form>
  );
  return (
    <div className="settings-group__part" data-testid="account-templates">
      {failed && <div className="settings-group__block"><LoadError text="Couldn’t load your template repositories." onRetry={load} testId="account-templates-error" /></div>}
      {data?.repos.map((r) => (
        <SettingsRow
          key={r.id}
          testId={`account-template-repo-${r.id}`}
          label={r.label}
          hint={<>
            <span title={r.url}>{r.url.replace(/^https?:\/\//, '')}</span>
            {r.ok || r.available ? <span data-testid={`account-template-repo-${r.id}-count`}> · {r.templates} {r.templates === 1 ? 'template' : 'templates'}</span> : null}
            {!r.ok && r.error && <span className="settings-row__hint--error" data-testid={`account-template-repo-${r.id}-error`}> · refresh failed: {r.error}</span>}
          </>}
        >
          <button className="btn btn--text btn--danger-text" onClick={() => remove(r)} aria-label={`Remove ${r.label}`} data-testid={`account-template-repo-${r.id}-remove`}>Remove</button>
        </SettingsRow>
      ))}
      {data && (
        <SettingsRow
          label="Add a template repository"
          hint={full ? <span data-testid="account-templates-full">You can add up to {data.max}. Remove one to add another.</span> : 'Templates only you see under New project, like letters with your address'}
          below={adding ? form : undefined}
        >
          {!adding && !full && <button ref={addRef} type="button" className="btn" onClick={() => setAdding(true)} data-testid="account-templates-add">Add…</button>}
        </SettingsRow>
      )}
    </div>
  );
}

/** The Zotero key the account keeps for linking its projects: Connect to
 *  Zotero when the server offers it, else a pasted API key; Forget key, and
 *  for a key Aldine made through Zotero's sign-in, Disconnect, which also
 *  revokes it there. */
function ZoteroKey({ focus }: { focus: boolean }) {
  const [key, setKey] = useState<Awaited<ReturnType<typeof api.zoteroKey>> | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const toast = useToast();
  const dialogs = useDialogs();
  const [connectRef, backToConnect] = useRefocus<HTMLButtonElement>(pasting);
  const load = () => api.zoteroKey().then((k) => { setKey(k); setFailed(false); }, () => setFailed(true));
  useEffect(() => { load(); }, []);
  // the part has no box of its own: its first row is what scrolls into view
  useEffect(() => { if (focus && key) ref.current?.firstElementChild?.scrollIntoView({ block: 'nearest' }); }, [focus, key]);
  const connect = async () => {
    setBusy(true);
    try {
      window.location.assign((await api.zoteroOAuthStart()).url);
    } catch (err: any) { toast(err.message, 'error'); setBusy(false); }
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!typed.trim()) { setError('Paste a Zotero API key first'); return; }
    setBusy(true);
    try {
      const r = await api.saveZoteroKey(typed.trim());
      toast(`Zotero key saved for ${r.username || `user ${r.userID}`}. Link a library from any project’s Zotero panel.`, 'ok');
      setPasting(false); setTyped(''); setError('');
      load();
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };
  const forget = async () => {
    try {
      await api.forgetZoteroKey();
      toast('Aldine no longer keeps your Zotero key. Projects linked with it keep syncing until you unlink them.', 'ok');
      load();
    } catch (err: any) { toast(err.message, 'error'); }
  };
  const disconnect = async () => {
    let linked = 0;
    try { linked = (await api.zoteroKey(true)).linkedProjects ?? 0; } catch { /* the count only shapes the warning */ }
    const yes = await dialogs.confirm({
      title: 'Disconnect Zotero?',
      body: `Aldine deletes the key it made at Zotero and forgets it.${linked ? ` ${linked === 1 ? 'One project you own syncs' : `${linked} projects you own sync`} through this key and stop${linked === 1 ? 's' : ''} syncing until you link ${linked === 1 ? 'it' : 'them'} again.` : ''}`,
      confirmLabel: 'Disconnect and revoke',
    });
    if (!yes) return;
    try {
      const r = await api.forgetZoteroKey(true);
      toast(r.revoked === false
        ? 'Aldine forgot your Zotero key, but Zotero could not be reached to delete it. Delete it at zotero.org/settings/keys.'
        : 'Zotero is disconnected and the key is deleted at Zotero.', r.revoked === false ? 'error' : 'ok');
      load();
    } catch (err: any) { toast(err.message, 'error'); }
  };
  const pasteForm = (
    <form className="settings-form" onSubmit={save} noValidate data-testid="account-zotero-form">
      <input className="input" type="password" value={typed} onChange={(e) => { setTyped(e.target.value); setError(''); }} placeholder="Zotero API key" aria-label="Zotero API key" autoFocus autoComplete="off" spellCheck={false} aria-invalid={error ? true : undefined} data-testid="account-zotero-key" />
      {error
        ? <p className="settings-form__error" role="alert" data-testid="account-zotero-error-text">{error}</p>
        : <p className="settings-form__hint">Create a read-only key at <a href="https://www.zotero.org/settings/keys/new" target="_blank" rel="noreferrer">zotero.org/settings/keys</a>. Aldine keeps it for all your projects.</p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={() => { backToConnect(); setPasting(false); setTyped(''); setError(''); }}>Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy || undefined} data-testid="account-zotero-save">{busy ? 'Checking…' : 'Save key'}</button>
      </span>
    </form>
  );
  return (
    <div ref={ref} className="settings-group__part" data-testid="account-zotero">
        {failed && <div className="settings-group__block"><LoadError text="Couldn’t load your Zotero key." onRetry={load} testId="account-zotero-error" /></div>}
        {!failed && key && !key.saved && (
          <SettingsRow
            label="Zotero"
            hint={key.oauth ? 'Not connected. Zotero asks you to approve read-only access to your library and groups.' : 'Not connected'}
            testId="account-zotero-none"
            below={pasting ? pasteForm : undefined}
          >
            {key.oauth
              ? <button className="btn" onClick={connect} disabled={busy} aria-busy={busy || undefined} data-testid="account-zotero-connect">{busy ? 'Opening Zotero…' : 'Connect…'}</button>
              : !pasting && <button ref={connectRef} className="btn" onClick={() => setPasting(true)} data-testid="account-zotero-connect">Connect…</button>}
          </SettingsRow>
        )}
        {!failed && key?.saved && (
          <SettingsRow
            label="Zotero"
            hint={<>{key.viaOAuth ? 'Connected' : 'Key saved'}{key.username ? <> for {key.username}</> : null}{key.unreadable && <span data-testid="account-zotero-unreadable">. {KEY_UNREADABLE}</span>}</>}
            testId="account-zotero-saved"
          >
            {key.viaOAuth
              ? <button className="btn" onClick={disconnect} data-testid="account-zotero-disconnect">Disconnect</button>
              : <button className="btn" onClick={forget} data-testid="account-zotero-forget">Forget key</button>}
          </SettingsRow>
        )}
    </div>
  );
}

/** The password form a password manager recognises: Enter submits it, and
 *  the hidden username tells the manager which saved login to update. */
function PasswordForm({ user, onDone, onCancel }: { user: AuthUser; onDone(): void; onCancel(): void }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const change = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    setError('');
    if (next.length < 8) { setError('New password must be at least 8 characters'); return; }
    setBusy(true);
    try {
      const { revokedTokens } = await api.changePassword(current, next);
      toast(revokedTokens ? 'Password updated. Agent access was revoked: reconnect your agents and create new tokens.' : 'Password updated', 'ok');
      onDone();
      return;
    } catch (err: any) {
      setError(err.message);
    }
    setBusy(false);
  };
  return (
    <form id="change-password" className="settings-form" onSubmit={change} noValidate aria-label="Change password" data-testid="change-password-form">
      <input type="text" name="username" autoComplete="username" value={user.email ?? ''} readOnly hidden />
      <label className="settings-form__label" htmlFor="account-current-password">Current password</label>
      <input id="account-current-password" className="input" type="password" name="current-password" autoComplete="current-password" autoFocus value={current} data-testid="current-password" onChange={(e) => { setCurrent(e.target.value); setError(''); }} />
      <label className="settings-form__label" htmlFor="account-new-password">New password</label>
      <input id="account-new-password" className="input" type="password" name="new-password" autoComplete="new-password" aria-describedby="account-new-password-hint" aria-invalid={error ? true : undefined} value={next} data-testid="new-password" onChange={(e) => { setNext(e.target.value); setError(''); }} />
      {error
        ? <p className="settings-form__error" id="account-new-password-hint" role="alert" data-testid="password-error">{error}</p>
        : <p className="settings-form__hint" id="account-new-password-hint">At least 8 characters.</p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={onCancel} data-testid="change-password-cancel">Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={busy || !current || !next} aria-busy={busy || undefined} data-testid="save-password">{busy ? 'Updating…' : 'Update password'}</button>
      </span>
    </form>
  );
}

const PROVIDER_NAME: Record<string, string> = { github: 'GitHub', google: 'Google', orcid: 'ORCID' };

/** How this account signs in: its password (changed in place) or the single
 *  sign-on that owns it, and the providers a password account connected.
 *  Connect goes to the provider and comes back to this pane; a session older
 *  than ten minutes asks for the password first. */
function SignInSecurity({ user, focus, onPasswordChanged }: { user: AuthUser; focus: boolean; onPasswordChanged(): void }) {
  const isSso = !!user.provider;
  const { providers, refresh } = useAuth();
  const providerName = user.provider ? PROVIDER_NAME[user.provider] || providers.find((p) => p.id === user.provider)?.label || user.provider : '';
  // OIDC is named by the operator (OIDC_LABEL); the default label is already "Single sign-on".
  const genericSso = providerName === 'Single sign-on';
  const directory = user.provider === 'ldap';
  const [changing, setChanging] = useState(false);
  const [changeRef, backToChange] = useRefocus<HTMLButtonElement>(changing);
  const [m, setM] = useState<Methods | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<OAuthProviderInfo | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const load = () => api.signInMethods().then((r) => { setM(r); setFailed(false); }, () => setFailed(true));
  useEffect(() => { if (!isSso) load(); }, [isSso]);
  useEffect(() => { if (focus && m) ref.current?.scrollIntoView({ block: 'nearest' }); }, [focus, m]);
  useEffect(() => { if (asking) passwordRef.current?.focus(); }, [asking]);

  const connect = async (p: { id: string; label: string }, typed?: string) => {
    if (busy) return;
    setBusy(p.id);
    setError('');
    try {
      const { url } = await api.connectSignIn(p.id, typed);
      window.location.assign(url);
      return;
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'reauth-required') {
        setAsking(p);
        if (typed !== undefined) setError(err.message);
      } else {
        toast(`Could not connect ${p.label}: ${err.message}`, 'error');
      }
    }
    setBusy(null);
  };
  // A directory account (LDAP) is connected with its own name and password.
  const [joining, setJoining] = useState<OAuthProviderInfo | null>(null);
  const [directoryName, setDirectoryName] = useState('');
  const [directoryPassword, setDirectoryPassword] = useState('');
  const [needsOwn, setNeedsOwn] = useState(false);
  const closeDirectory = () => { setJoining(null); setDirectoryName(''); setDirectoryPassword(''); setPassword(''); setNeedsOwn(false); setError(''); };
  const connectDirectory = async (p: OAuthProviderInfo) => {
    if (busy) return;
    setBusy(p.id);
    setError('');
    try {
      await api.connectDirectory(p.id, directoryName.trim(), directoryPassword, needsOwn ? password : undefined);
      closeDirectory();
      toast(`Connected ${p.label}. It now signs in to this account.`, 'ok');
      await load();
      await refresh();
    } catch (err: any) {
      const reauth = err instanceof ApiError && err.code === 'reauth-required';
      if (reauth && !needsOwn) setNeedsOwn(true);
      else setError(err.message);
    }
    setBusy(null);
  };
  const disconnect = async (p: { provider: string; label: string }) => {
    if (busy) return;
    setBusy(p.provider);
    try {
      await api.disconnectSignIn(p.provider);
      toast(`Disconnected ${p.label}. It no longer signs in to this account${p.provider === 'orcid' ? '. Invitations and projects shared with your ORCID iD no longer reach it either' : ''}.`, 'ok');
      await load();
      await refresh();
    } catch (err: any) {
      toast(err.message, 'error');
    }
    setBusy(null);
  };

  const offered = !!m && m.canConnect && (m.providers.length > 0 || m.links.length > 0);
  const unlinked = m && offered ? m.providers.filter((p) => !m.links.some((l) => l.provider === p.id)) : [];
  const reauth = (p: { id: string; label: string }) => (
    <form className="settings-form" noValidate data-testid="sign-in-method-reauth" onSubmit={(e) => { e.preventDefault(); connect(p, password); }}>
      <label className="settings-form__label" htmlFor="sign-in-method-password">Enter your password to connect {p.label}</label>
      <input id="sign-in-method-password" ref={passwordRef} className="input" type="password" autoComplete="current-password" value={password}
        data-testid="sign-in-method-password-input" onChange={(e) => { setPassword(e.target.value); setError(''); }} />
      {error
        ? <p className="settings-form__error" role="alert" data-testid="sign-in-method-reauth-error">{error}</p>
        : <p className="settings-form__hint">You signed in more than 10 minutes ago, so confirm it is you.</p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={() => { setAsking(null); setPassword(''); setError(''); }}>Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={!password || !!busy} data-testid="sign-in-method-reauth-submit">Continue to {p.label}</button>
      </span>
    </form>
  );
  const directoryForm = (p: OAuthProviderInfo) => (
    <form className="settings-form" noValidate data-testid="sign-in-method-directory" aria-label={`Connect ${directoryAccount(p.label)}`} onSubmit={(e) => { e.preventDefault(); connectDirectory(p); }}>
      <label className="settings-form__label" htmlFor="connect-directory-username">{p.form?.placeholder || 'Username'}</label>
      <input id="connect-directory-username" className="input" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus maxLength={256} value={directoryName}
        data-testid="connect-directory-username" onChange={(e) => { setDirectoryName(e.target.value); setError(''); }} />
      <label className="settings-form__label" htmlFor="connect-directory-password">Password of {directoryAccount(p.label)}</label>
      <input id="connect-directory-password" className="input" type="password" autoComplete="off" value={directoryPassword}
        data-testid="connect-directory-password" onChange={(e) => { setDirectoryPassword(e.target.value); setError(''); }} />
      {needsOwn && <>
        <label className="settings-form__label" htmlFor="connect-directory-own">Your Aldine password</label>
        <input id="connect-directory-own" className="input" type="password" autoComplete="current-password" autoFocus value={password}
          data-testid="connect-directory-own" onChange={(e) => { setPassword(e.target.value); setError(''); }} />
      </>}
      {error
        ? <p className="settings-form__error" role="alert" data-testid="connect-directory-error">{error}</p>
        : needsOwn && <p className="settings-form__hint">You signed in more than 10 minutes ago, so confirm it is you.</p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={closeDirectory}>Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={!directoryName.trim() || !directoryPassword || (needsOwn && !password) || !!busy} data-testid="connect-directory-submit">Connect</button>
      </span>
    </form>
  );

  return (
    <div ref={ref}>
      <SettingsGroup
        testId="sign-in-methods"
        footer={isSso
          ? 'Your account belongs to this sign-in, so there is no password to change here.'
          : 'A connected provider signs in to this account, as your password does. Changing the password signs out your other sessions and revokes agent access.'}
      >
        {isSso ? (
          <SettingsRow label={<span data-testid="account-sign-in">{genericSso ? 'Single sign-on' : directory ? providerName : `Single sign-on (${providerName})`}</span>} hint={`Your password is managed by ${directory && providerName === 'Directory account' ? 'your institution’s directory' : genericSso ? 'your identity provider' : providerName}`} />
        ) : (
          <SettingsRow
            label={<span data-testid="account-sign-in">Email &amp; password</span>}
            hint={user.email ?? undefined}
            testId="sign-in-method-password"
            below={changing ? <PasswordForm user={user} onCancel={() => { backToChange(); setChanging(false); }} onDone={() => { setChanging(false); onPasswordChanged(); }} /> : undefined}
          >
            {!changing && <button ref={changeRef} type="button" className="btn" onClick={() => setChanging(true)} data-testid="account-password-change">Change password…</button>}
          </SettingsRow>
        )}
        {failed && <div className="settings-group__block"><LoadError text="Couldn’t load your sign-in methods." onRetry={load} testId="sign-in-methods-error" /></div>}
        {m?.links.map((l) => (
          <SettingsRow key={l.provider} testId={`sign-in-method-${l.provider}`} label={l.label} hint={`Connected ${friendlyDate(l.createdAt)}${l.configured ? '' : ' · no longer offered here'}`}>
            <button className="btn" onClick={() => disconnect(l)} disabled={busy === l.provider} aria-label={`Disconnect ${l.label}`} data-testid={`sign-in-method-${l.provider}-disconnect`}>Disconnect</button>
          </SettingsRow>
        ))}
        {unlinked.map((p) => (
          <SettingsRow key={p.id} testId={`sign-in-method-${p.id}`} label={p.label} hint="Not connected" below={joining?.id === p.id ? directoryForm(p) : asking?.id === p.id ? reauth(p) : undefined}>
            <button className="btn" onClick={() => { if (p.form) { setAsking(null); closeDirectory(); setJoining(p); } else { closeDirectory(); connect(p); } }} disabled={busy === p.id} aria-busy={busy === p.id || undefined} aria-label={`Connect ${p.label}`} data-testid={`sign-in-method-${p.id}-connect`}>Connect</button>
          </SettingsRow>
        ))}
      </SettingsGroup>
    </div>
  );
}

const EXPIRY_CHOICES = [
  { value: '', label: 'Never expires' },
  { value: '7', label: 'Expires in 7 days' },
  { value: '30', label: 'Expires in 30 days' },
  { value: '90', label: 'Expires in 90 days' },
];

/** Access tokens for agents (Claude connector onboarding lives here). Only
 *  mounted when auth is on — token routes 404 without users. */
function AgentAccess({ onSecret }: { onSecret?: (shown: boolean) => void }) {
  const [tokens, setTokens] = useState<AccessToken[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [projects, setProjects] = useState<ProjectSummary[] | null>(null);
  const [limited, setLimited] = useState(false);
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [expiry, setExpiry] = useState('');
  const [busy, setBusy] = useState(false);
  const [minted, setMinted] = useState<string | null>(null);
  useEffect(() => { onSecret?.(!!minted); }, [minted]);
  useEffect(() => () => onSecret?.(false), []);
  const formRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const mintedRef = useRef<HTMLDivElement>(null);
  const tokenRef = useRef<HTMLElement>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const [createRef, backToCreate] = useRefocus<HTMLButtonElement>(showForm);
  const connectorUrl = useConnectorUrl();

  useEffect(() => { api.listTokens().then(setTokens).catch(() => setTokens([])); }, []);
  // Project names are needed for the form's scope picker and for the scope
  // shown on a scoped token's row.
  const needProjects = showForm || !!tokens?.some((t) => t.projectIds);
  useEffect(() => {
    if (needProjects && projects === null) api.listProjects().then(setProjects).catch(() => setProjects([]));
  }, [needProjects, projects]);

  useEffect(() => {
    if (showForm) formRef.current?.scrollIntoView({ block: 'nearest' });
  }, [showForm, limited]);
  useEffect(() => {
    if (showForm) nameRef.current?.focus({ preventScroll: true });
  }, [showForm]);
  // Focus on the new token gives a keyboard user the secret at once.
  useEffect(() => {
    if (!minted) return;
    mintedRef.current?.scrollIntoView({ block: 'nearest' });
    tokenRef.current?.focus({ preventScroll: true });
  }, [minted]);

  const selectAll = (el: HTMLElement) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const copy = async (value: string, label: string, noun: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied`, 'ok');
    } catch {
      toast(`Could not copy the ${noun} — select it and copy manually`, 'error');
    }
  };

  const closeForm = () => { setShowForm(false); setNameError(''); setLimited(false); setScopeIds([]); };
  const create = async () => {
    const n = name.trim();
    if (!n) { setNameError('Give the token a name first'); nameRef.current?.focus(); toast('Give the token a name first', 'error'); return; }
    if (limited && !scopeIds.length) { toast('Pick the projects the token may open, or choose All projects', 'error'); return; }
    setBusy(true);
    try {
      const expiresAt = expiry ? new Date(Date.now() + Number(expiry) * 86400_000).toISOString() : undefined;
      const t = await api.createToken(n, limited && scopeIds.length ? scopeIds : undefined, expiresAt);
      setMinted(t.token);
      closeForm();
      setName(''); setExpiry('');
      api.listTokens().then(setTokens).catch(() => {});
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 400 && /name/i.test(err.message)) setNameError(err.message);
      toast(`Could not create the token: ${err.message}`, 'error');
    }
    setBusy(false);
  };

  const revoke = async (t: AccessToken) => {
    confirm.hide();
    try {
      await api.revokeToken(t.id);
      setTokens((cur) => cur?.filter((x) => x.id !== t.id) ?? cur);
      // its row is gone: focus moves to the group's own action
      createRef.current?.focus();
      toast(`Revoked ${t.name}`, 'ok');
    } catch (err: any) {
      toast(`Could not revoke the token: ${err.message}`, 'error');
    }
  };

  const projectName = (id: string) => projects?.find((p) => p.id === id)?.name ?? id;
  // One or two projects are named on the row itself; more become a count
  // with the names in the tooltip (see scopeNames).
  const scopeLabel = (t: AccessToken) => {
    if (!t.projectIds) return 'All projects';
    const n = t.projectIds.length;
    if (n <= 2 && projects !== null) return t.projectIds.map(projectName).join(', ');
    return `${n} project${n === 1 ? '' : 's'}`;
  };
  const scopeNames = (t: AccessToken) => t.projectIds
    ? t.projectIds.map(projectName).join(', ')
    : 'Every project you can open, now and later';

  const askRevoke = (t: AccessToken) => confirm.show({
    title: `Revoke “${t.name}”?`,
    testId: 'agent-token-revoke-dialog',
    body: (
      <>
        <p className="settings-confirm__lede">{scopeLabel(t)} · {t.lastUsedAt ? `last used ${friendlyDate(t.lastUsedAt)}` : 'never used'}</p>
        <p className="settings-confirm__text">
          Anything connected with it loses access at its next request{t.clientName !== null ? ' and the assistant will ask you to connect again' : ''}.
        </p>
        <div className="settings-form__actions">
          <button className="btn" onClick={() => confirm.hide()}>Keep it</button>
          <button className="btn btn--danger" onClick={() => revoke(t)} data-testid="agent-token-revoke-confirm">Revoke</button>
        </div>
      </>
    ),
  });

  const connections = tokens?.filter((t) => t.clientName !== null) ?? [];
  const scripted = tokens?.filter((t) => t.clientName === null) ?? [];

  const row = (t: AccessToken) => (
    <SettingsRow
      key={t.id}
      testId={`agent-token-${t.id}`}
      label={<>{t.name}{t.clientName !== null && <span className="gh-repo__badge settings-row__badge" title="Created when you connected an assistant; revoking ends the connection and the assistant asks you to connect again" data-testid="agent-token-via-connect">via Connect</span>}</>}
      hint={<span className="settings-row__meta">
        <span title={scopeNames(t)} data-testid="agent-token-scope">{scopeLabel(t)}</span>
        <span>Created {friendlyDate(t.createdAt)}</span>
        <span>{t.lastUsedAt ? `Used ${friendlyDate(t.lastUsedAt)}` : 'Never used'}</span>
        {/* A Connect session's access token rotates daily; its expiry is the
            connection's plumbing, not when Claude loses access. */}
        {t.expiresAt && t.clientName === null && <span>Expires {friendlyDate(t.expiresAt)}</span>}
        {t.clientName !== null && <span>Renews itself while in use</span>}
      </span>}
    >
      <button className="btn btn--text btn--danger-text" onClick={() => askRevoke(t)} aria-label={`Revoke ${t.name}`} data-testid="agent-token-revoke">Revoke</button>
    </SettingsRow>
  );

  const form = (
    <div ref={formRef} className="settings-form" data-testid="agent-token-form">
      <label className="settings-form__label" htmlFor="agent-token-name">Token name</label>
      <input
        id="agent-token-name"
        ref={nameRef}
        className="input"
        placeholder="e.g. Claude on my laptop"
        value={name}
        maxLength={100}
        aria-invalid={nameError ? true : undefined}
        aria-describedby={nameError ? 'agent-token-name-error' : undefined}
        data-testid="agent-token-name"
        onChange={(e) => { setName(e.target.value); setNameError(''); }}
        onKeyDown={(e) => { if (e.key === 'Enter') create(); }}
      />
      {nameError && <p id="agent-token-name-error" className="settings-form__error" role="alert" data-testid="agent-token-name-error">{nameError}</p>}
      {projects !== null && projects.length > 0 && (
        <>
          <span className="settings-form__label" id="agent-token-limit-label">Projects</span>
          <Segmented
            labelledBy="agent-token-limit-label"
            className="settings-form__seg"
            value={limited ? 'some' : 'all'}
            onChange={(v) => setLimited(v === 'some')}
            options={[
              { value: 'all', label: 'All projects', testId: 'agent-token-limit-all' },
              { value: 'some', label: 'Selected projects', testId: 'agent-token-limit-some' },
            ]}
          />
          {limited && (
            <div className="settings-checklist" role="group" aria-labelledby="agent-token-limit-label">
              {projects.map((p) => (
                <label key={p.id} className="settings-checklist__row">
                  <input
                    type="checkbox"
                    checked={scopeIds.includes(p.id)}
                    data-testid={`agent-token-scope-${p.id}`}
                    onChange={(e) => setScopeIds((cur) => e.target.checked ? [...cur, p.id] : cur.filter((id) => id !== p.id))}
                  />
                  <span className="settings-checklist__name">{p.name}</span>
                </label>
              ))}
            </div>
          )}
        </>
      )}
      <label className="settings-form__label" htmlFor="agent-token-expiry">Expiry</label>
      <select id="agent-token-expiry" className="input settings-form__select" value={expiry} data-testid="agent-token-expiry" onChange={(e) => setExpiry(e.target.value)}>
        {EXPIRY_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
      <span className="settings-form__actions">
        <button className="btn" onClick={() => { backToCreate(); closeForm(); }}>Cancel</button>
        <button className="btn btn--primary" onClick={create} disabled={busy} aria-busy={busy || undefined} data-testid="agent-token-submit">{busy ? 'Creating…' : 'Create token'}</button>
      </span>
    </div>
  );

  return (
    <>
      <SettingsGroup title="Connect an assistant">
        <div className="settings-group__block"><ClaudeConnectSteps compact /></div>
      </SettingsGroup>

      {/* Absent rather than empty: a connection appears once an assistant connected. */}
      {connections.length > 0 && (
        <SettingsGroup title={<span data-testid="agent-connections">Connections</span>}>
          {connections.map(row)}
        </SettingsGroup>
      )}

      <SettingsGroup
        title="Access tokens"
        footer="For scripts and anything without a Connect button: send a token as the Authorization bearer or the X-Aldine-Token header."
      >
        {minted && (
          <div ref={mintedRef} className="settings-group__block settings-minted" role="status" aria-live="polite">
            <p className="settings-minted__lede">You won’t see this again. Copy the token now.</p>
            <code
              ref={tokenRef}
              className="agent-token"
              tabIndex={0}
              role="textbox"
              aria-readonly="true"
              aria-label="New access token"
              data-testid="agent-token-value"
              onFocus={(e) => selectAll(e.currentTarget)}
              onClick={(e) => selectAll(e.currentTarget)}
            >{minted}</code>
            <p className="settings-form__hint">Send it as <code>Authorization: Bearer …</code> or in an <code>X-Aldine-Token</code> header to {connectorUrl}. Claude connectors don’t need a token: use Connect.</p>
            <span className="settings-form__actions">
              <button className="btn" onClick={() => setMinted(null)} data-testid="agent-token-done">Done</button>
              <button className="btn btn--primary" onClick={() => copy(minted, 'Token', 'token')} data-testid="agent-token-copy">Copy token</button>
            </span>
          </div>
        )}
        {scripted.map(row)}
        <SettingsRow label="Create an access token" hint="For a script or a tool without Connect" below={showForm ? form : undefined}>
          {!showForm && <button ref={createRef} className="btn" onClick={() => setShowForm(true)} data-testid="agent-token-create">Create…</button>}
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

const projectCount = (n: number) => `${n} ${n === 1 ? 'project' : 'projects'}`;
const peopleCount = (n: number) => `${n} ${n === 1 ? 'other person' : 'other people'}`;

/** Delete your account: names what goes, asks for the address typed out,
 *  and for the password (or a fresh sign-in) when the session is older than
 *  ten minutes. The server applies every rule again. */
function DeleteAccountView({ onCancel, onBusy }: { onCancel(): void; onBusy(busy: boolean): void }) {
  const [info, setInfo] = useState<AccountDeletion | null>(null);
  const [failed, setFailed] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.accountDeletion().then((r) => { setInfo(r); setFailed(false); }, () => setFailed(true));
  useEffect(() => { load(); }, []);
  useEffect(() => { onBusy(busy); }, [busy]);
  useEffect(() => () => onBusy(false), []);

  const matches = !!info && typed.trim().toLowerCase() === info.confirm.trim().toLowerCase();
  const canDelete = !!info && !info.refused && matches && info.reauth !== 'sign-in' && (info.reauth !== 'password' || password.length > 0) && !busy;
  const kept = info?.projects.filter((p) => p.goesTo) ?? [];
  const going = info?.projects.filter((p) => !p.goesTo) ?? [];
  const live = going.filter((p) => !p.trashed);
  const trashed = going.filter((p) => p.trashed);
  const byAddress = going.filter((p) => p.byAddress);
  const shared = going.filter((p) => p.others > 0 && !p.byAddress);
  const inTrash = `the ${projectCount(trashed.length)} in your trash`;
  const goingText = kept.length && !live.length ? inTrash.replace('the', 'The')
    : `${kept.length ? 'Your other ' : 'Your '}${projectCount(live.length)}${trashed.length ? ` and ${inTrash}` : ''}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canDelete || !info) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteAccount(typed, info.plan, info.reauth === 'password' ? password : undefined);
      safeSession.set(ACCOUNT_DELETED_KEY, kept.length ? 'handed-on' : '1');
      window.location.assign(withBase('/'));
      return;
    } catch (err: any) {
      // The ten minutes can run out while the view is open.
      if (err instanceof ApiError && err.code === 'reauth-required' && info.reauth === 'none') {
        setInfo({ ...info, reauth: /password/.test(err.message) ? 'password' : 'sign-in' });
      }
      if (err instanceof ApiError && err.code === 'plan-changed') load();
      setError(err instanceof ApiError ? err.message : 'Something went wrong. Try again.');
    }
    setBusy(false);
  };

  const signOut = async () => {
    try { await api.logout(); } catch { /* the sign-in page follows either way */ }
    window.location.assign(withBase('/'));
  };

  if (failed) return <LoadError text="Couldn’t load what deleting your account involves." onRetry={load} testId="account-delete-load-error" />;
  if (!info) return <p className="settings-confirm__text">Loading…</p>;
  if (info.refused) {
    return (
      <>
        <p className="settings-confirm__text" data-testid="account-delete-refused">{info.refused}</p>
      </>
    );
  }
  return (
    <form className="settings-confirm" onSubmit={submit} noValidate data-testid="account-delete-form">
      <p className="settings-confirm__text">
        This cannot be undone. Your account, its sessions, access tokens and agent connections are removed, and you come off every project shared with you.
      </p>
      {info.projects.length === 0 ? (
        <p className="settings-confirm__text" data-testid="account-delete-no-projects">You own no projects.</p>
      ) : going.length > 0 && (
        <p className="settings-confirm__text" data-testid="account-delete-projects">
          {goingText} {going.length === 1 ? 'is' : 'are'} deleted for good, with {going.length === 1 ? 'its' : 'their'} history.
        </p>
      )}
      {kept.length > 0 && (
        <SettingsGroup title="These go on without you" testId="account-delete-kept" footer="The new owner is the first person on the share list who can edit, or else who came in first through a link that allows editing. To delete one of these instead, move it to the trash before you delete your account.">
          {kept.map((p) => (
            <SettingsRow key={p.id} testId={`account-delete-kept-${p.id}`} label={p.name}>
              <span className="settings-row__value">{p.goesTo!.name} becomes the owner</span>
            </SettingsRow>
          ))}
        </SettingsGroup>
      )}
      {byAddress.length > 0 && (
        <SettingsGroup title="Anyone who has the address can edit these" testId="account-delete-by-address" footer={`${projectCount(byAddress.length)} can still be edited by anyone signed in who has ${byAddress.length === 1 ? 'its address; it is' : 'their addresses; they are'} deleted with the account. To let one go on, invite someone who can edit it, and wait until they accept.`}>
          {byAddress.map((p) => (
            <SettingsRow key={p.id} testId={`account-delete-by-address-${p.id}`} label={p.name}>
              <span className="settings-row__value">Deleted</span>
            </SettingsRow>
          ))}
        </SettingsGroup>
      )}
      {shared.length > 0 && (
        <SettingsGroup title="People lose access to these" testId="account-delete-shared" footer={shared.some((p) => p.trashed)
          ? 'To let one go on, restore it from the trash and make sure someone else can edit it, or export your data.'
          : 'Nobody in them can edit. To let one go on, give someone edit rights first, or export your data.'}>
          {shared.map((p) => (
            <SettingsRow key={p.id} testId={`account-delete-shared-${p.id}`} label={p.name}>
              <span className="settings-row__value">{p.trashed ? 'In your trash, ' : ''}{peopleCount(p.others)}</span>
            </SettingsRow>
          ))}
        </SettingsGroup>
      )}
      {info.projects.length > 0 && (
        <p className="settings-confirm__text">
          <a className="btn" href={api.accountExportUrl()} download data-testid="account-delete-export">Export your data</a>
        </p>
      )}
      <div className="settings-form">
        <label htmlFor="account-delete-confirm" className="settings-form__label">Type <strong>{info.confirm}</strong> to confirm</label>
        <input
          id="account-delete-confirm"
          className="input"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setError(''); }}
          data-testid="account-delete-confirm-input"
        />
        {info.reauth === 'password' && (
          <>
            <label className="settings-form__label" htmlFor="account-delete-password">Your password</label>
            <input id="account-delete-password" className="input" type="password" autoComplete="current-password" value={password}
              data-testid="account-delete-password" onChange={(e) => { setPassword(e.target.value); setError(''); }} />
            <p className="settings-form__hint">You signed in more than 10 minutes ago, so confirm it is you.</p>
          </>
        )}
        {info.reauth === 'sign-in' && (
          <p className="settings-form__hint" data-testid="account-delete-sign-in">
            You signed in more than 10 minutes ago. Sign out, sign in again, and delete the account within 10 minutes.{' '}
            <button type="button" className="link-button" onClick={signOut} data-testid="account-delete-sign-out">Sign out</button>
          </p>
        )}
        {error && <p className="settings-form__error" role="alert" data-testid="account-delete-error">{error}</p>}
        <span className="settings-form__actions">
          <button type="button" className="btn" onClick={onCancel} disabled={busy} data-testid="account-delete-cancel">Cancel</button>
          <button type="submit" className="btn btn--danger" disabled={!canDelete} aria-busy={busy || undefined} data-testid="account-delete-submit">{busy ? 'Deleting…' : 'Delete account'}</button>
        </span>
      </div>
    </form>
  );
}

/** Export your data, and Delete account in a group of its own, last. */
function YourData({ onBusy }: { onBusy(busy: boolean): void }) {
  const confirm = useConfirm();
  const remove = () => confirm.show({
    title: 'Delete your account?',
    testId: 'account-delete-dialog',
    body: <DeleteAccountView onCancel={() => confirm.hide()} onBusy={onBusy} />,
  });
  return (
    <>
      <StorageGroup />
      <SettingsGroup testId="account-data">
        <SettingsRow label="Export your data" hint="One ZIP: your profile, comments, and every branch of the projects you own">
          <a className="btn" href={api.accountExportUrl()} download data-testid="account-export">Export</a>
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup>
        <SettingsRow label="Delete account" hint="Removes your account and your projects. Shared ones go on with a co-author who can edit">
          <button type="button" className="btn btn--danger-quiet" onClick={remove} data-testid="account-delete">Delete…</button>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}

/**
 * A value changed in place: the value, Change, and on Change a field in the
 * same row, saved on Enter or when it loses focus and put back on Escape.
 * `save` resolves to an error message to show, or null.
 */
function InlineEdit({ id, label, value, empty, placeholder, type = 'text', maxLength, autoComplete, editLabel, testId, onSave, hint }: {
  id: string;
  label: string;
  value: string;
  empty?: string;
  placeholder?: string;
  type?: string;
  maxLength: number;
  autoComplete: string;
  editLabel: string;
  testId: string;
  hint?: string;
  onSave(next: string): Promise<string | null>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, flash] = useSavedFlash();
  const hintId = useId();
  const cancelled = useRef(false);
  // Enter and Escape hand focus back to Change; a blur leaves it where it went
  const [changeRef, backToChange, stayInField] = useRefocus<HTMLButtonElement>(editing);
  const commit = async () => {
    if (cancelled.current) { cancelled.current = false; return; }
    if (busy) return;
    if (draft.trim() === value) { setEditing(false); setError(''); return; }
    setBusy(true);
    const why = await onSave(draft.trim());
    setBusy(false);
    if (why) { stayInField(); setError(why); return; }
    setEditing(false);
    setError('');
    flash();
  };
  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); backToChange(); void commit(); }
    if (e.key === 'Escape') { e.preventDefault(); backToChange(); cancelled.current = true; setEditing(false); setError(''); }
  };
  return (
    <SettingsRow
      label={label}
      htmlFor={editing ? `${id}-input` : undefined}
      hint={error || hint}
      hintId={hintId}
      hintError={!!error}
      hintTestId={error ? `${testId}-error` : undefined}
      field={editing}
      long
      saved={saved}
      testId={`${testId}-row`}
    >
      {editing ? (
        <input
          id={`${id}-input`}
          className="input"
          type={type}
          value={draft}
          maxLength={maxLength}
          autoComplete={autoComplete}
          spellCheck={false}
          autoFocus
          placeholder={placeholder}
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          aria-busy={busy || undefined}
          data-own-escape=""
          onChange={(e) => { setDraft(e.target.value); setError(''); }}
          onKeyDown={onKeyDown}
          onBlur={() => void commit()}
          data-testid={`${testId}-input`}
        />
      ) : (
        <>
          <span className={`settings-row__value${value ? '' : ' settings-row__value--empty'}`} data-testid={testId}>{value || empty}</span>
          <button ref={changeRef} type="button" className="btn btn--text" onClick={() => { cancelled.current = false; setDraft(value); setError(''); setEditing(true); }} aria-label={editLabel} data-testid={`${testId}-edit`}>{value ? 'Change' : 'Set'}</button>
        </>
      )}
    </SettingsRow>
  );
}

/** Whether a mention in a review comment, or a thread assigned to this
 *  account, sends an email. Only where the server sends email at all. */
function CommentMailGroup({ user }: { user: AuthUser }) {
  const { setUser, sendsEmail } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!sendsEmail || !user.email) return null;
  const on = user.commentMail !== 'off';
  const set = async (next: boolean) => {
    setBusy(true);
    try {
      const r = await api.updateMe({ commentMail: next });
      setUser(r.user);
      toast(next ? 'You get an email when someone mentions you or assigns you a comment' : 'No more emails about mentions and assigned comments', 'ok');
    } catch (err: any) {
      toast(`Could not change the setting: ${err.message}`, 'error');
    }
    setBusy(false);
  };
  return (
    <SettingsGroup title="Notifications">
      <SettingsRow label="Email me about comments" htmlFor="account-comment-mail" hint="When someone @mentions you or assigns you a thread" hintId="account-comment-mail-hint" testId="account-comment-mail-row">
        <Switch id="account-comment-mail" checked={on} disabled={busy} onChange={(next) => void set(next)} describedBy="account-comment-mail-hint" testId="account-comment-mail" />
      </SettingsRow>
    </SettingsGroup>
  );
}

/** Name, address and the identities co-authors and git hosts see. */
function Profile({ user, onClose }: { user: AuthUser; onClose(): void }) {
  const { setUser, tourOn } = useAuth();
  const toast = useToast();
  const saveName = async (name: string) => {
    if (!name) return 'Enter a name';
    try {
      const r = await api.updateMe({ name });
      setUser(r.user);
      toast(`Co-authors now see you as ${r.user.name}`, 'ok');
      return null;
    } catch (err: any) { return err.message as string; }
  };
  const saveCommitEmail = async (commitEmail: string) => {
    try {
      const r = await api.updateMe({ commitEmail });
      setUser(r.user);
      toast(r.user.commitEmail ? `Your commits now use ${r.user.commitEmail}` : 'Your commits no longer use a commit email', 'ok');
      return null;
    } catch (err: any) { return err.message as string; }
  };
  return (
    <>
      <SettingsGroup
        footer={user.orcid && !user.email ? 'Collaborators invite you by your ORCID iD, since this account has no email address.' : 'Co-authors see your name on your avatar, your comments and your commits.'}
      >
        <InlineEdit id="account-name" label="Name" value={user.name} maxLength={100} autoComplete="name" editLabel="Change your name" testId="account-name" onSave={saveName} />
        {!user.email && (
          <SettingsRow label="Email" long>
            <span className="settings-row__value settings-row__value--empty">None</span>
          </SettingsRow>
        )}
        {user.orcid && (
          <SettingsRow label="ORCID iD" long>
            <a className="settings-row__value" href={`https://orcid.org/${user.orcid}`} target="_blank" rel="noreferrer" data-testid="account-orcid">{user.orcid}</a>
          </SettingsRow>
        )}
      </SettingsGroup>
      {user.email && <EmailAddresses user={user} />}
      <SettingsGroup
        title="Git"
        footer="Use your host’s noreply address to keep your own private. Leave it empty to stop."
      >
        <InlineEdit
          id="account-commit-email"
          label="Commit email"
          hint="The author address on commits Aldine makes for you, so GitHub or GitLab link them to your profile"
          value={user.commitEmail ?? ''}
          empty="Not set"
          type="email"
          placeholder="12345+name@users.noreply.github.com"
          maxLength={254}
          autoComplete="off"
          editLabel={user.commitEmail ? 'Change your commit email' : 'Set a commit email'}
          testId="account-commit-email"
          onSave={saveCommitEmail}
        />
      </SettingsGroup>
      <CommentMailGroup user={user} />
      {tourOn && (
        <SettingsGroup title="Help">
          <SettingsRow label="Tour" hint="Where typesetting, the PDF, comments and History are, in about 2 minutes">
            <button type="button" className="btn" onClick={() => { onClose(); startTour(); }} data-testid="settings-tour">Show the tour</button>
          </SettingsRow>
        </SettingsGroup>
      )}
    </>
  );
}

type Pane = 'profile' | 'security' | 'connections' | 'agents' | 'data';
const PANES: { id: Pane; title: string; icon: ReactNode }[] = [
  { id: 'profile', title: 'Profile', icon: <IconPeople size="m" /> },
  { id: 'security', title: 'Sign-in and security', icon: <IconShield size="m" /> },
  { id: 'connections', title: 'Connections', icon: <IconLink size="m" /> },
  { id: 'agents', title: 'Assistants and tokens', icon: <IconSpark size="m" /> },
  { id: 'data', title: 'Data', icon: <IconArchive size="m" /> },
];
const PHONE = '(max-width: 640px)';

/** Account settings: a window with a sidebar of panes (a list that pushes
 *  its panes on a phone). Everything saves where it is changed. */
export default function AccountSettings({ user, onClose, focus }: { user: AuthUser; onClose(): void; focus?: 'sign-in' | 'zotero' | 'agents' }) {
  const phone = useMediaQuery(PHONE);
  const { outside } = useAuth();
  const first: Pane | null = focus === 'sign-in' ? 'security' : focus === 'zotero' ? 'connections' : focus === 'agents' ? 'agents' : null;
  const [chosen, setChosen] = useState<Pane | null>(first);
  const [secretShown, setSecretShown] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const tabsRef = useRef<HTMLDivElement>(null);
  const pane: Pane | null = chosen ?? (phone ? null : 'profile');
  const current = PANES.find((p) => p.id === pane);
  // A pane mounts on its first visit and stays: a token shown once, or a
  // form half filled in, survives a look at another pane.
  const [visited, setVisited] = useState<Pane[]>([]);
  useEffect(() => { if (pane && !visited.includes(pane)) setVisited((v) => [...v, pane]); }, [pane]);

  // Where focus goes once the view it was in goes away: the pane a phone
  // left (its row in the list), the control that asked a confirmation.
  const refocus = useRef<string | HTMLElement | null>(null);
  const confirmFrom = useRef<HTMLElement | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const to = refocus.current;
    if (!to) return;
    refocus.current = null;
    const el = typeof to === 'string' ? document.getElementById(to) : to;
    if (el?.isConnected) el.focus();
    else (document.getElementById(`account-tab-${pane}`) ?? backRef.current)?.focus();
  });
  // a pane pushed on a phone starts at its way back
  useEffect(() => { if (phone && pane && !confirm) backRef.current?.focus(); }, [phone, pane]);
  // a confirmation starts at its way back, the one control every one has
  useEffect(() => { if (confirm) backRef.current?.focus(); }, [confirm]);

  const choose = (next: Pane) => {
    if (confirmBusy) return;
    setConfirm(null);
    setChosen(next);
  };
  const toList = () => { refocus.current = `account-item-${pane}`; setChosen(null); };
  const showConfirm = (c: Confirm) => { confirmFrom.current = document.activeElement as HTMLElement | null; setConfirm(c); };
  const hideConfirm = () => { refocus.current = confirmFrom.current; confirmFrom.current = null; setConfirm(null); };

  const onTabKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const at = PANES.findIndex((p) => p.id === pane);
    const n = PANES.length;
    const next = e.key === 'ArrowDown' ? (at + 1) % n : e.key === 'ArrowUp' ? (at - 1 + n) % n : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    choose(PANES[next].id);
    tabsRef.current?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };

  const identity = (
    <div className="account-id">
      <span className="account-id__face" aria-hidden="true">
        <AvatarFace avatar={user.avatar ? `${user.id}/${user.avatar}` : undefined}>{initials(user.name)}</AvatarFace>
      </span>
      <span className="account-id__text">
        <span className="account-id__name">{user.name}</span>
        <span className="account-id__email" title={user.email ?? undefined} data-testid="account-email">{user.email ?? 'No email address on this account'}</span>
      </span>
    </div>
  );

  const sidebar = phone ? undefined : (
    <>
      {identity}
      <div ref={tabsRef} className="account-nav" role="tablist" aria-orientation="vertical" aria-label="Account settings" onKeyDown={onTabKey}>
        {PANES.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            id={`account-tab-${p.id}`}
            aria-selected={p.id === pane}
            aria-controls={`account-pane-${p.id}`}
            tabIndex={p.id === pane ? 0 : -1}
            className={`account-nav__item${p.id === pane ? ' is-selected' : ''}`}
            onClick={() => choose(p.id)}
            data-testid={`account-tab-${p.id}`}
          >
            {p.icon}<span>{p.title}</span>
          </button>
        ))}
      </div>
    </>
  );

  const list = (
    <>
      {identity}
      <SettingsGroup className="account-list">
        {PANES.map((p) => (
          <button key={p.id} id={`account-item-${p.id}`} type="button" className="account-list__item" onClick={() => choose(p.id)} data-testid={`account-tab-${p.id}`}>
            <span className="account-list__icon" aria-hidden="true">{p.icon}</span>
            <span className="account-list__title">{p.title}</span>
            <IconChevronRight size="s" className="account-list__chev" />
          </button>
        ))}
      </SettingsGroup>
    </>
  );

  const title = confirm ? confirm.title : pane ? current!.title : 'Account';
  // On a phone the title is centred between the way back and the close; a
  // long one leaves the back button its chevron alone.
  const back = (label: string, to: () => void, testId: string) => {
    const tight = phone && title.length > 14;
    return (
      <button ref={backRef} type="button" className={`btn btn--ghost modal__back${tight ? ' modal__back--icon' : ''}`} onClick={to} disabled={confirmBusy} aria-label={`Back to ${label}`} data-testid={testId}>
        <IconChevronLeft size="m" />{!tight && <span aria-hidden="true">{label}</span>}
      </button>
    );
  };
  const headStart = confirm
    ? back(current?.title ?? 'Account', hideConfirm, 'account-confirm-back')
    : phone && pane ? back('Account', toList, 'account-back') : undefined;

  const content = (id: Pane) => {
    switch (id) {
      case 'profile': return <Profile user={user} onClose={onClose} />;
      case 'security': return <SignInSecurity user={user} focus={focus === 'sign-in'} onPasswordChanged={onClose} />;
      case 'connections': return (
        <SettingsGroup footer="A git host you connect also reads your private template repositories.">
          <GitHosts />
          {outside && <ZoteroKey focus={focus === 'zotero'} />}
          <PersonalTemplates />
        </SettingsGroup>
      );
      case 'agents': return <AgentAccess onSecret={setSecretShown} />;
      case 'data': return <YourData onBusy={setConfirmBusy} />;
    }
  };
  const body = (
    <>
      {confirm && <div className="settings-confirm-view" data-testid={confirm.testId}>{confirm.body}</div>}
      {!confirm && !pane && list}
      {PANES.map((p) => (
        <div
          key={p.id}
          id={`account-pane-${p.id}`}
          className="settings-pane"
          role={phone ? undefined : 'tabpanel'}
          aria-labelledby={phone ? undefined : `account-tab-${p.id}`}
          hidden={!!confirm || p.id !== pane}
        >
          {(visited.includes(p.id) || p.id === pane) && content(p.id)}
        </div>
      ))}
    </>
  );

  return (
    <ConfirmContext.Provider value={{ show: showConfirm, hide: hideConfirm }}>
      <Modal
        onClose={onClose}
        label="Account settings"
        title={title}
        closeTestId="account-close"
        className="modal--settings modal--window"
        testId="account-settings"
        dismissable={!secretShown && !confirmBusy}
        initialFocus="panel"
        sidebar={sidebar}
        headStart={headStart}
        scrollKey={`${pane}|${confirm?.testId ?? ''}`}
      >
        {body}
      </Modal>
    </ConfirmContext.Provider>
  );
}
