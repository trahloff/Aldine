import { useEffect, useId, useRef, useState } from 'react';
import Modal from './Modal';
import { SettingsGroup, SettingsRow } from './SettingsGroup';
import { api, ApiError, AdminUserRow, AdminResetResult } from '../api';
import { dateTime } from '../util/dates';
import { storageLine } from '../util/storage';
import { overStorage, signsInWith } from '../util/adminAccounts';

/**
 * One account on the admin page: its status and the actions an administrator
 * may take on it. Every action asks first; deleting asks for the address to
 * be typed. The server applies the same guard rails, this dialog only says
 * why an action is not offered.
 */

type View = 'main' | 'sign-out' | 'disable' | 'enable' | 'approve' | 'confirm-email' | 'reset' | 'reset-done' | 'delete';

interface Props {
  user: AdminUserRow;
  /** Every account on the page, for the delete dialog's new-owner picker. */
  accounts: AdminUserRow[];
  /** The signed-in administrator's id. */
  meId: string | null;
  /** ALDINE_ADMIN_EMAILS, lowercased. */
  admins: string[];
  sendsEmail: boolean;
  passwordAuth: boolean;
  onChanged(row: AdminUserRow): void;
  onDeleted(message: string): void;
  /** Done with nothing left to show here: closes the dialog and says so on the page. */
  onNotice(message: string): void;
  onClose(): void;
}

const errorText = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Try again.');

const since = (iso: string) => dateTime(iso);

export default function AdminAccountDialog({ user, accounts, meId, admins, sendsEmail, passwordAuth, onChanged, onDeleted, onNotice, onClose }: Props) {
  const [view, setView] = useState<View>('main');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revoke, setRevoke] = useState(false);
  const [reset, setReset] = useState<AdminResetResult | null>(null);
  const [copied, setCopied] = useState<'no' | 'yes' | 'selected'>('no');
  const owned = user.projects + user.trashedProjects;
  const firstMode = owned === 0 ? 'trash' : null;
  const [mode, setMode] = useState<'transfer' | 'coauthors' | 'trash' | null>(firstMode);
  const [heir, setHeir] = useState('');
  const [typed, setTyped] = useState('');
  const titleId = useId();
  const messageId = useId();
  const linkRef = useRef<HTMLInputElement>(null);

  const self = user.id === meId;
  const label = user.email ?? user.name;
  const keepWhy = self
    ? 'You cannot disable or delete your own account.'
    : user.admin
      ? `${user.email} is on ALDINE_ADMIN_EMAILS. Remove it from that list and restart the server to disable or delete this account.`
      : null;
  const onAdminList = !!user.email && admins.includes(user.email.toLowerCase());
  const confirmWhy = onAdminList
    ? 'This address is on ALDINE_ADMIN_EMAILS, so confirming it here would make the account an administrator. Its owner confirms it with the link from the sign-up email or the server log.'
    : null;
  const resetWhy = !passwordAuth
    ? 'Password sign-in is off on this server.'
    : !sendsEmail && onAdminList && !self
      ? 'This address is on ALDINE_ADMIN_EMAILS and this server sends no email: a link shown here would make whoever you give it to an administrator. Its owner resets the password from the sign-in page and gets the link from the server log.'
      : null;
  const heirs = accounts.filter((a) => a.id !== user.id && !a.disabledAt);
  const expected = label.trim().toLowerCase();
  const canDelete = !!mode && (mode !== 'transfer' || !!heir) && typed.trim().toLowerCase() === expected && !busy;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await action(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  };
  // Every way back to the actions leaves nothing of the step behind.
  const back = () => {
    setView('main');
    setError(null);
    setRevoke(false);
    setReset(null);
    setCopied('no');
    setMode(firstMode);
    setHeir('');
    setTyped('');
  };

  // Back on the actions, focus returns to the one that was taken; the panel holds it on open.
  const opener = useRef<View | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const go = (next: View) => { if (next !== 'reset-done') opener.current = next; setError(null); setView(next); };
  useEffect(() => {
    if (view !== 'main' || !opener.current) return;
    const id = opener.current === 'enable' || opener.current === 'approve' || opener.current === 'disable' ? 'admin-account-state' : `admin-${opener.current}`;
    const el = bodyRef.current?.querySelector<HTMLButtonElement>(`[data-action="${id}"]`);
    (el && !el.disabled ? el : bodyRef.current?.closest<HTMLElement>('.modal'))?.focus({ preventScroll: true });
  }, [view]);

  const copy = async () => {
    const link = linkRef.current?.value ?? '';
    try {
      await navigator.clipboard.writeText(link);
      setCopied('yes');
    } catch {
      // no clipboard (plain http, or refused): the link is selected for the keyboard
      linkRef.current?.focus();
      linkRef.current?.select();
      setCopied('selected');
    }
  };

  // A step names itself after the header's title and is described by its message, so moving into it is announced.
  const step = { role: 'group', 'aria-labelledby': titleId, 'aria-describedby': messageId } as const;
  const confirmStep = (body: React.ReactNode, confirmLabel: string, onConfirm: () => Promise<void>, danger = false, extra?: React.ReactNode) => (
    <form {...step} onSubmit={(e) => { e.preventDefault(); run(onConfirm); }} data-testid="admin-action-step">
      <p className="modal__sub" id={messageId} data-testid="admin-action-message">{body}</p>
      {extra}
      {error && <p className="admin__error" role="alert" data-testid="admin-action-error">{error}</p>}
      <div className="modal__row">
        {/* a red answer starts on Cancel; any other on itself */}
        <button type="button" className="btn" onClick={back} autoFocus={danger} data-testid="admin-action-cancel">Cancel</button>
        <button type="submit" className={`btn ${danger ? 'btn--danger' : 'btn--primary'}`} disabled={busy} autoFocus={!danger} data-testid="admin-action-confirm">{confirmLabel}</button>
      </div>
    </form>
  );

  const resetLink = view === 'reset-done' && reset?.link ? new URL(reset.link, window.location.origin).toString() : null;
  const title = view === 'disable' ? `Disable ${user.name}?`
    : view === 'sign-out' ? `Sign ${user.name} out everywhere?`
    : view === 'enable' ? `Enable ${user.name}?`
      : view === 'approve' ? `Approve ${user.name}?`
        : view === 'confirm-email' ? `Confirm ${user.email}?`
          : view === 'reset' ? (sendsEmail ? `Email ${user.name} a reset link?` : `Create a reset link for ${user.name}?`)
            : view === 'reset-done' ? (resetLink ? 'Reset link' : 'Reset email sent')
              : view === 'delete' ? `Delete ${user.name}?`
                : user.name;

  let content: React.ReactNode;
  if (view === 'disable') {
    content = confirmStep(
      'They are signed out everywhere at once and cannot sign in again, with a password or single sign-on. Their access tokens and connected agents stop working while the account is disabled. Their projects stay, and collaborators keep access.',
      'Disable account',
      async () => { onChanged(await api.adminDisable(user.id, revoke)); back(); },
      true,
      <label className="admin-account__check">
        <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} data-testid="admin-disable-revoke" />
        <span>Also revoke their access tokens and agent connections for good, so enabling the account does not bring them back</span>
      </label>,
    );
  } else if (view === 'sign-out') {
    content = confirmStep(
      'Every browser they are signed in with is signed out at once, and open documents close. They can sign in again.',
      'Sign out everywhere',
      async () => { onChanged(await api.adminSignOut(user.id, revoke)); onNotice(`${label} is signed out everywhere${revoke ? ', and their access tokens and agent connections are revoked' : ''}.`); },
      false,
      <label className="admin-account__check">
        <input type="checkbox" checked={revoke} onChange={(e) => setRevoke(e.target.checked)} data-testid="admin-sign-out-revoke" />
        <span>Also revoke their access tokens and agent connections for good</span>
      </label>,
    );
  } else if (view === 'enable') {
    content = confirmStep(
      'They can sign in again. Access tokens and agent connections that were not revoked work again.',
      'Enable account',
      async () => { onChanged(await api.adminEnable(user.id)); back(); },
    );
  } else if (view === 'approve') {
    content = confirmStep(
      `They can sign in from now on.${sendsEmail && user.email ? ` Aldine emails ${user.email} to tell them.` : ''}`,
      'Approve account',
      async () => { onChanged(await api.adminEnable(user.id)); back(); },
    );
  } else if (view === 'confirm-email') {
    content = confirmStep(
      'Confirm it only when you know the address belongs to this person: projects shared with it appear in their list at once.',
      'Confirm address',
      async () => { onChanged(await api.adminConfirmEmail(user.id)); back(); },
    );
  } else if (view === 'reset') {
    content = confirmStep(
      sendsEmail
        ? `Aldine sends ${user.email} the mail the “Forgot password” form sends. The link works once, for an hour.`
        : `This server sends no email, so you get the link to pass on yourself. It works once, for an hour, and whoever opens it can set the password: send it to ${user.email} only.`,
      sendsEmail ? 'Email reset link' : 'Create reset link',
      async () => { setReset(await api.adminResetLink(user.id)); go('reset-done'); },
    );
  } else if (view === 'reset-done' && reset) {
    content = (
      <div {...step} data-testid="admin-reset-result">
        {resetLink ? (
          <>
            <p className="modal__sub" id={messageId}>Pass this link on to {user.email}. It works once, for an hour, and is not shown again.</p>
            <div className="admin-account__link">
              <input ref={linkRef} className="input" readOnly value={resetLink} aria-label="Reset link" data-testid="admin-reset-link-value" onFocus={(e) => e.target.select()} />
              <button type="button" className="btn" autoFocus onClick={copy} data-testid="admin-reset-link-copy">{copied === 'yes' ? 'Copied' : 'Copy link'}</button>
            </div>
            {copied === 'selected' && <p className="settings-form__hint" role="status">The link is selected: copy it with your keyboard.</p>}
          </>
        ) : (
          <p className="modal__sub" id={messageId} data-testid="admin-reset-sent">Sent to {reset.to}. The link in it works once, for an hour.</p>
        )}
        <div className="modal__row">
          <button type="button" className="btn btn--primary" onClick={back} autoFocus={!resetLink} data-testid="admin-reset-done">Done</button>
        </div>
      </div>
    );
  } else if (view === 'delete') {
    content = (
      <form
        {...step}
        data-testid="admin-delete-step"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canDelete || !mode) return;
          run(async () => {
            const r = await api.adminDeleteUser(user.id, { projects: mode, ...(mode === 'transfer' ? { transferTo: heir } : {}), confirm: typed });
            const to = accounts.find((a) => a.id === heir);
            const count = (n: number) => `${n} ${n === 1 ? 'project' : 'projects'}`;
            const what = mode === 'transfer'
              ? `${to?.email ?? to?.name ?? 'The new owner'} now owns ${count(r.transferred)}`
              : mode === 'coauthors' ? `${count(r.transferred)} went to co-authors, ${count(r.trashed)} to the trash` : `${count(r.trashed)} moved to the trash`;
            onDeleted(`Deleted ${label}. ${what}.`);
          });
        }}
      >
        <p className="modal__sub" id={messageId}>
          This cannot be undone. The account, its sessions, access tokens and agent connections are removed, and it comes off every project it was invited to.
        </p>
        {owned === 0 ? (
          <p className="modal__sub" data-testid="admin-delete-no-projects">They own no projects.</p>
        ) : (
          <fieldset className="admin-account__choice">
            <legend>
              Their {user.projects} {user.projects === 1 ? 'project' : 'projects'}{user.trashedProjects ? ` (and ${user.trashedProjects} in the trash)` : ''}:
            </legend>
            <label>
              <input type="radio" name="admin-delete-projects" checked={mode === 'transfer'} onChange={() => setMode('transfer')} data-testid="admin-delete-transfer" disabled={!heirs.length} />
              <span>Give them to another account. Their Zotero links and git tokens are removed; the new owner connects their own.</span>
            </label>
            {mode === 'transfer' && (
              <select className="input admin-account__heir" value={heir} onChange={(e) => setHeir(e.target.value)} aria-label="New owner" data-testid="admin-delete-transfer-to">
                <option value="">Choose the new owner…</option>
                {heirs.map((a) => <option key={a.id} value={a.id}>{a.name}{a.email ? ` — ${a.email}` : ''}</option>)}
              </select>
            )}
            <label>
              <input type="radio" name="admin-delete-projects" checked={mode === 'coauthors'} onChange={() => setMode('coauthors')} data-testid="admin-delete-coauthors" />
              <span>Give shared projects to a co-author: the first person on the share list who can edit. Projects without one go to the trash, and the trash purges them on schedule.</span>
            </label>
            <label>
              <input type="radio" name="admin-delete-projects" checked={mode === 'trash'} onChange={() => setMode('trash')} data-testid="admin-delete-trash" />
              <span>Move them to the trash. With the owner gone nobody can restore them, and the trash purges them on schedule.</span>
            </label>
            {!!user.projectsByAddress && mode !== 'transfer' && (
              <p className="modal__sub" data-testid="admin-delete-by-address">
                {user.projectsByAddress} {user.projectsByAddress === 1 ? 'project' : 'projects'} can still be edited by anyone signed in who has {user.projectsByAddress === 1 ? 'its address, and it has' : 'their addresses, and they have'} no co-author to go to: only giving them to another account keeps {user.projectsByAddress === 1 ? 'it' : 'them'} out of the trash.
              </p>
            )}
          </fieldset>
        )}
        <label htmlFor="admin-delete-confirm" className="modal__sub admin-account__type">Type <strong>{label}</strong> to confirm</label>
        <input
          id="admin-delete-confirm"
          className="input"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          data-testid="admin-delete-confirm-input"
        />
        {error && <p className="admin__error" role="alert" data-testid="admin-action-error">{error}</p>}
        <div className="modal__row">
          <button type="button" className="btn" onClick={back} autoFocus data-testid="admin-action-cancel">Cancel</button>
          <button type="submit" className="btn btn--danger" disabled={!canDelete} data-testid="admin-delete-submit">Delete account</button>
        </div>
      </form>
    );
  } else {
    const status = user.awaitingApproval ? `Waiting for approval since ${since(user.createdAt)}` : user.disabledAt ? `Disabled since ${since(user.disabledAt)}` : 'Active';
    const projects = `${user.projects} ${user.projects === 1 ? 'project' : 'projects'}${user.trashedProjects ? `, ${user.trashedProjects} in the trash` : ''}`;
    content = (
      <div className="admin-account">
        <p className="admin-account__email">{user.email ?? 'No email address'}</p>
        {!!user.emails?.length && (
          <ul className="admin-account__emails settings-row__meta" aria-label="Further email addresses" data-testid="admin-account-emails">
            {user.emails.map((e) => <li key={e.email}>{e.email} · {e.confirmed ? 'confirmed' : 'not confirmed, counts for nothing'}</li>)}
          </ul>
        )}
        <p className="admin-account__meta settings-row__meta" data-testid="admin-account-facts">
          {user.email && <span>{user.emailPending ? 'Address not confirmed' : 'Address confirmed'}</span>}
          <span data-testid="admin-account-status">{status}</span>
          <span>{signsInWith(user)}</span>
          <span>{user.lastSeenAt ? `Last seen ${since(user.lastSeenAt)}` : 'Last seen never'}</span>
          <span>{projects}</span>
          <span>Account ID <code data-testid="admin-account-id">{user.id}</code></span>
          {user.storageBytes !== undefined && (
            <span className={overStorage(user) ? 'admin__over' : undefined} data-testid="admin-account-storage">
              {storageLine(user.storageBytes, user.storageLimitBytes ?? 0)}{overStorage(user) ? ', over the limit' : ''}
            </span>
          )}
        </p>
        {user.signupNote && (
          <figure className="admin-account__note">
            <figcaption>Sign-up note</figcaption>
            <blockquote data-testid="admin-account-note">{user.signupNote}</blockquote>
          </figure>
        )}
        <SettingsGroup testId="admin-account-actions">
          {user.awaitingApproval ? (
            <SettingsRow label="Approve account" hint="Lets them sign in. To turn them away, delete the account.">
              <button className="btn btn--tinted" onClick={() => go('approve')} data-action="admin-account-state" data-testid="admin-approve">Approve…</button>
            </SettingsRow>
          ) : user.disabledAt ? (
            <SettingsRow label="Enable account" hint="Lets them sign in again.">
              <button className="btn" onClick={() => go('enable')} data-action="admin-account-state" data-testid="admin-enable">Enable…</button>
            </SettingsRow>
          ) : (
            <SettingsRow label="Disable account" hint={keepWhy ?? 'Signs them out everywhere and stops every sign-in. Reversible.'} disabled={!!keepWhy}>
              <button className="btn" onClick={() => go('disable')} disabled={!!keepWhy} data-action="admin-account-state" data-testid="admin-disable">Disable…</button>
            </SettingsRow>
          )}
          {!user.disabledAt && !user.awaitingApproval && (
            <SettingsRow label="Sign out everywhere" hint={self ? 'This is your own account. Another administrator can do this, and so does changing your password.' : 'Ends every session. They can sign in again.'} disabled={self}>
              <button className="btn" onClick={() => { setRevoke(true); go('sign-out'); }} disabled={self} data-action="admin-sign-out" data-testid="admin-sign-out">Sign out…</button>
            </SettingsRow>
          )}
          {user.emailPending && (
            <SettingsRow label="Confirm address" hint={confirmWhy ?? 'For a server without email, in place of the link from the log.'} disabled={!!confirmWhy}>
              <button className="btn" onClick={() => go('confirm-email')} disabled={!!confirmWhy} data-action="admin-confirm-email" data-testid="admin-confirm-email">Confirm…</button>
            </SettingsRow>
          )}
          {user.password && (
            <SettingsRow label="Reset password" hint={resetWhy ?? (sendsEmail ? `Mails ${user.email} a link to set a new password.` : 'Gives you a link to set a new password, to pass on.')} disabled={!!resetWhy}>
              <button className="btn" onClick={() => go('reset')} disabled={!!resetWhy} data-action="admin-reset" data-testid="admin-reset-link">{sendsEmail ? 'Email link…' : 'Create link…'}</button>
            </SettingsRow>
          )}
          <SettingsRow label="Delete account" hint={keepWhy ?? 'Removes the account for good. You choose what happens to its projects.'} disabled={!!keepWhy}>
            <button className="btn btn--danger-quiet" onClick={() => go('delete')} disabled={!!keepWhy} data-action="admin-delete" data-testid="admin-delete">Delete…</button>
          </SettingsRow>
        </SettingsGroup>
      </div>
    );
  }

  return (
    <Modal
      onClose={view === 'main' ? onClose : back}
      label={`Manage ${label}`}
      title={title}
      titleId={titleId}
      closeTestId="admin-account-close"
      initialFocus="panel"
      scrollKey={view}
      className="admin-account-dialog"
      testId="admin-account-dialog"
      dismissable={!resetLink}
    >
      <div ref={bodyRef}>{content}</div>
    </Modal>
  );
}
