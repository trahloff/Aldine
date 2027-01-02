import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { withBase } from '../basePath';
import { api, ApiError, ProjectSummary, type ShareCollaborator, type ShareLinkInfo, type ShareRole } from '../api';
import { useToast } from './Toast';
import { useAuth } from './Auth';
import Modal from './Modal';
import { useDialogs } from './Dialogs';
import { MenuButton, type MenuEntry } from './Menu';
import { AvatarFace } from './AvatarFace';
import { IconCheck, IconChevronDown, IconChevronRight, IconCopy, IconEllipsis, IconLink, IconPlus } from './Icons';
import { addedEntries, invitationStatus, inviteSummary, isOrcidEntry, type InviteReport, type OwnerInvitation } from '../util/invites';
import { initials } from '../util/homeList';
import { ACCESSIBLE_ENTRY } from '../access/report';

/** Mirrors the server's collaborator filter (the share route) so an address it
 *  would silently discard is reported here instead of vanishing. */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// An ORCID iD invites a researcher who signed in with ORCID and has no public email.
const ORCID_RE = /^\d{4}-\d{4}-\d{4}-\d{3}[\dXx]$/;
const MAX_COLLABORATORS = 50;
/** How long a copy button shows its check. */
const COPIED_MS = 1200;

/** Who may open the project, and with which role: the owner's call, and only
 *  with sign-in. An address or iD added here is invited and joins the list
 *  when its person accepts. Everything applies where it is chosen. */
export default function ShareModal({ project, canManage = true, onAccessible, accessibleNot, onClose, onSaved }: {
  project: Pick<ProjectSummary, 'id' | 'name' | 'share' | 'ownerName'>;
  canManage?: boolean;
  /** Opens the dialog of the accessible PDF, in place of this one. Absent where there is none to offer. */
  onAccessible?(): void;
  /** Why none can be made of this project now. */
  accessibleNot?: string;
  onClose(): void;
  onSaved(updated: ProjectSummary): void;
}) {
  const { authEnabled, user } = useAuth();
  const manage = canManage && authEnabled;
  const [emails, setEmails] = useState('');
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState<OwnerInvitation[]>([]);
  // What the last invite reported: who got mail, and who needs the link sent by hand.
  const [result, setResult] = useState<{ sent: string | null; manual: string | null } | null>(null);
  // The caller hears of the changes made here when the dialog closes, however it closes.
  const applied = useRef<ProjectSummary | null>(null);
  const setApplied = (p: ProjectSummary) => { applied.current = p; };
  const inputRef = useRef<HTMLInputElement>(null);
  const inviteRef = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const dialogs = useDialogs();

  // Accepting adds people to the list while the page that opened this
  // dialog still holds the old one: start from the server's.
  const [base, setBase] = useState(project.share?.collaborators || []);
  const [roles, setRoles] = useState(project.share?.roles || {});
  const [links, setLinks] = useState<ShareLinkInfo[]>(project.share?.links || []);
  const [accounts, setAccounts] = useState<Record<string, ShareCollaborator>>({});
  const [inviteRole, setInviteRole] = useState<ShareRole>('edit');
  // A change made here is newer than the server's answer to the fetches
  // below: one to the share for the project's, one to an invitation for the list's.
  const changed = useRef(false);
  const invitesChanged = useRef(false);
  const changeInvites = (list: OwnerInvitation[]) => { invitesChanged.current = true; setInvites(list); };
  const loadAccounts = () => api.collaborators(project.id)
    .then((list) => setAccounts(Object.fromEntries(list.map((c) => [c.entry.toLowerCase(), c]))))
    .catch(() => {});
  /** The account's name for an entry with access, else the entry itself. */
  const nameOf = (who: string) => accounts[who.toLowerCase()]?.name || who;
  /** The server's people, roles and links: someone accepted meanwhile, or
   *  another window changed the links. The links, or null when it failed. */
  const reload = async (): Promise<ShareLinkInfo[] | null> => {
    void loadAccounts();
    try {
      const p = await api.getProject(project.id);
      if (!p.share) return null;
      setBase(p.share.collaborators);
      setRoles(p.share.roles || {});
      setLinks(p.share.links || []);
      if (changed.current) setApplied(p);
      return p.share.links || [];
    } catch {
      return null;
    }
  };
  useEffect(() => {
    if (!manage) return;
    api.projectInvitations(project.id)
      .then((list) => { if (!invitesChanged.current) setInvites(list); })
      .catch(() => { if (!invitesChanged.current) setInvites([]); });
    api.getProject(project.id).then((p) => {
      if (!p.share || changed.current) return;
      setBase(p.share.collaborators);
      setRoles(p.share.roles || {});
      setLinks(p.share.links || []);
    }).catch(() => {});
    void loadAccounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manage, project.id]);

  const close = () => (applied.current ? onSaved(applied.current) : onClose());
  /** Done invites an address still in the field, then closes. It stays open
   *  when the address was refused, or when the invite link has to be sent by
   *  hand: the note saying so, and the row's copy button, are here. */
  const done = async () => {
    if (manage && typedEntries().length && (await invite()) !== 'closes') return;
    close();
  };

  /** A change to the links, applied already. */
  const linksChanged = (updated: ProjectSummary) => {
    changed.current = true;
    setLinks(updated.share?.links || []);
    setApplied(updated);
  };

  /** One person's role, with access or invited. */
  const changeRole = async (who: string, role: ShareRole) => {
    changed.current = true;
    try {
      const updated = await api.setRole(project.id, who, role);
      setRoles(updated.share?.roles || {});
      setApplied(updated);
      toast(`${nameOf(who)} ${ROLE_DOES[role]} now`, 'ok');
    } catch (err: any) {
      toast(`Could not change what ${nameOf(who)} can do: ${err.message}`, 'error');
    }
  };

  const typedEntries = () => emails.split(/[,;\n]/).map((e) => e.trim()).filter(Boolean);
  /** Invites what the field holds. 'closes': done, nothing left to do here;
   *  'manual': someone's invite link has to be sent by hand; false: refused or
   *  failed, and the text stays. */
  const invite = async (): Promise<'closes' | 'manual' | false> => {
    if (busy) return false;
    // Separators people actually paste: commas, semicolons, newlines.
    const typed = typedEntries();
    if (!typed.length) return 'closes';
    const bad = typed.filter((e) => !EMAIL_RE.test(e) && !ORCID_RE.test(e));
    if (bad.length) { toast(`Not an email address or ORCID iD: ${bad.join(', ')}`, 'error'); return false; }
    const list = [...base, ...addedEntries(base, typed)];
    if (list.length > MAX_COLLABORATORS) {
      toast(`Too many collaborators — ${MAX_COLLABORATORS} is the maximum, this would make ${list.length}`, 'error');
      return false;
    }
    setBusy(true);
    changed.current = true;
    try {
      const open = new Set(invites.filter((i) => i.state === 'pending').map((i) => i.to));
      const updated = await api.share(project.id, list, base, inviteRole);
      if (updated.invitations) changeInvites(updated.invitations);
      if (updated.share) setBase(updated.share.collaborators);
      setRoles(updated.share?.roles || {});
      setApplied(updated);
      setEmails('');
      // Invite turns disabled with the field empty: the field takes the focus it held.
      if (document.activeElement === inviteRef.current) inputRef.current?.focus();
      // Someone invited earlier may have accepted meanwhile: show them with access.
      void reload();
      const added = addedEntries(base, list).filter((c) => !open.has(c));
      if (added.length === 0) {
        setResult(null);
        toast(typed.length === 1 ? `${typed[0]} is invited already` : 'Everyone you typed is invited already', 'info');
        return 'closes';
      }
      const summary = inviteSummary(added, updated);
      setResult(summary);
      return summary.manual ? 'manual' : 'closes';
    } catch (err: any) {
      toast(`Could not invite: ${err.message}`, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** True once `who` is off the list. */
  const remove = async (who: string): Promise<boolean> => {
    const name = nameOf(who);
    const ok = await dialogs.confirm({
      title: `Remove ${name}?`,
      body: links.length
        ? `${name} loses access to “${project.name}” right away, unless a share link you gave them still lets them in. If they have it open, their edits stop reaching the project. To let them back in, invite them again.`
        : `${name} loses access to “${project.name}” right away. If they have it open, their edits stop reaching the project. To let them back in, invite them again.`,
      confirmLabel: 'Remove access',
      danger: true,
    });
    if (!ok) return false;
    changed.current = true;
    try {
      const updated = await api.removeCollaborator(project.id, who);
      setBase(updated.share?.collaborators || []);
      setRoles(updated.share?.roles || {});
      setApplied(updated);
      toast(`Removed ${name}`, 'ok');
      return true;
    } catch (err: any) {
      toast(`Could not remove ${name}: ${err.message}`, 'error');
      return false;
    }
  };

  const hasText = emails.trim().length > 0;
  const accessible = onAccessible && <AccessibleCopy not={accessibleNot} onOpen={() => { close(); onAccessible(); }} />;

  return (
    // a phone keeps its keyboard down until the field is chosen
    <Modal onClose={close} label={`Share ${project.name}`} testId="share-modal" className={manage ? 'modal--share' : undefined} initialFocus={window.matchMedia?.('(pointer: coarse)').matches ? 'panel' : 'first'}>
      <div className="share">
        <h2>Share “{project.name}”</h2>
        {manage ? (
          <>
            <label htmlFor="share-emails" className="field__label">Invite by email or ORCID iD</label>
            <div className="share__invite-field">
              <input
                ref={inputRef}
                id="share-emails"
                className="input"
                placeholder="ada@example.edu, grace@example.edu"
                value={emails}
                autoComplete="off"
                data-testid="share-emails"
                aria-describedby="share-emails-note"
                onChange={(e) => setEmails(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void invite(); } }}
              />
              <RoleButton value={inviteRole} onChange={setInviteRole} label="What the people you invite can do" testId="share-invite-role" />
              <button ref={inviteRef} className="btn btn--tinted" disabled={!hasText} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => void invite()} data-testid="share-invite">Invite</button>
            </div>
            {/* mounted before the result arrives, so screen readers announce it */}
            <div className="share__note" id="share-emails-note" role="status">
              {result ? (
                <div data-testid="share-invite-result">
                  {result.sent && <p data-testid="share-invite-sent">{result.sent}</p>}
                  {result.manual && <p data-testid="share-invite-manual">{result.manual}</p>}
                </div>
              ) : 'They get access once they accept.'}
            </div>
            <div className="share__scroll" data-testid="share-scroll">
              <People
                projectId={project.id}
                owner={user ? { name: user.name, email: user.email, avatar: user.avatar ? `${user.id}/${user.avatar}` : undefined } : null}
                people={base}
                accounts={accounts}
                nameOf={nameOf}
                invites={invites}
                roles={roles}
                onRole={changeRole}
                onRemove={remove}
                onInvites={changeInvites}
                onReload={reload}
                fallbackFocus={() => inputRef.current}
              />
              <ShareLinks project={project} links={links} onChange={linksChanged} onReload={reload} />
              {accessible}
            </div>
          </>
        ) : (
          <>
            <NotOwner projectId={project.id} owner={project.ownerName} authEnabled={authEnabled} />
            {accessible}
          </>
        )}
        <div className="modal__row">
          <button className="btn btn--primary" aria-disabled={busy || undefined} onClick={() => void done()} data-testid="share-done">Done</button>
        </div>
      </div>
    </Modal>
  );
}

/** The way to a copy of the PDF for readers who use a screen reader. */
function AccessibleCopy({ not, onOpen }: { not?: string; onOpen(): void }) {
  const id = useId();
  const { label, badge, detail } = ACCESSIBLE_ENTRY;
  return (
    <button type="button" className="share__accessible" onClick={() => { if (!not) onOpen(); }} aria-disabled={not ? true : undefined} aria-labelledby={`${id}-label`} aria-describedby={`${id}-detail`} data-testid="share-accessible">
      <span className="share__who">
        <span id={`${id}-label`}>{label} <span className="badge">{badge}</span></span>
        <span className="share__detail share__detail--wrap" id={`${id}-detail`}>{not ?? detail}</span>
      </span>
      <IconChevronRight />
    </button>
  );
}

/** Someone who cannot change the sharing: who can, and the address to pass on to the people who already may open it. */
function NotOwner({ projectId, owner, authEnabled }: { projectId: string; owner?: string; authEnabled: boolean }) {
  const toast = useToast();
  const [copied, copy] = useCopied();
  const url = shareLinkUrl(projectId, {});
  return (
    <>
      <p className="modal__sub" data-testid="share-not-owner">
        {authEnabled
          ? `Only ${owner || 'the owner'} can invite people and create share links. The project’s address opens it for everyone who already has access.`
          : 'This server has no accounts: anyone who can reach it opens the project at its address.'}
      </p>
      <button className="btn" data-testid="share-copy-address"
        onClick={() => void copy(url).then((ok) => toast(ok ? 'Address copied' : 'Could not copy the address: copy it from the address bar', ok ? 'ok' : 'error'))}>
        {copied ? <IconCheck /> : <IconLink />}
        Copy the project’s address
      </button>
    </>
  );
}

/** Copies text; `copied` is true for a moment after a copy that worked. */
function useCopied(): [boolean, (text: string) => Promise<boolean>] {
  const [copied, setCopied] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [copied, async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    return true;
  }];
}

/** What each role lets a person do, after their name. */
const ROLE_DOES: Record<ShareRole, string> = { edit: 'can edit', review: 'can comment and suggest changes', view: 'can only view' };
const ROLE_NAME: Record<ShareRole, string> = { edit: 'Can edit', review: 'Can review', view: 'Can view' };
/** The role's meaning, as the second line of its menu item. */
const ROLE_DETAIL: Record<ShareRole, string> = { edit: 'Change the files', review: 'Comment, suggest changes and typeset', view: 'Read and typeset' };
const ROLES: ShareRole[] = ['edit', 'review', 'view'];

/** The three roles as a set of choices, each saying what it allows. */
const roleItems = (value: ShareRole, onChange: (role: ShareRole) => void, testPrefix: string): MenuEntry[] =>
  ROLES.map((r) => ({ id: r, label: ROLE_NAME[r], detail: ROLE_DETAIL[r], role: 'radio', checked: value === r, onSelect: () => { if (r !== value) onChange(r); }, testId: `${testPrefix}-${r}` }));

/** "Can edit ▾": a role that is chosen from a menu, with `extra` (Remove access) after its choices. */
function RoleButton({ value, onChange, label, testId, extra = [], busy = false }: {
  value: ShareRole; onChange(role: ShareRole): void; label: string; testId: string; extra?: MenuEntry[]; busy?: boolean;
}) {
  return (
    <MenuButton
      className="btn btn--ghost share__role"
      label={label}
      ariaLabel={`${label}: ${ROLE_NAME[value]}`}
      placement="bottom-end"
      testId={testId}
      menuTestId={`${testId}-menu`}
      sheetTitle={label}
      busy={busy}
      focusChecked
      items={() => [...roleItems(value, onChange, 'role'), ...(extra.length ? [{ kind: 'separator' } as MenuEntry, ...extra] : [])]}
    >
      {ROLE_NAME[value]}
      <IconChevronDown size="s" />
    </MenuButton>
  );
}

/** The role of `who`, one of the entries with access or invited. */
const roleOf = (roles: Record<string, 'review' | 'view'>, who: string): ShareRole => roles[who.toLowerCase()] ?? roles[who.toUpperCase()] ?? roles[who] ?? 'edit';

/** A person's row: their picture or initials, a name over a second line, and what sits at the right. */
function PersonRow({ name, detail, avatar, children, testId, to, detailTestId }: {
  name: string; detail?: string | null; avatar?: string; children: ReactNode; testId: string; to?: string; detailTestId?: string;
}) {
  return (
    <li className="share__row" data-testid={testId} data-to={to}>
      <span className="share__face" aria-hidden="true"><AvatarFace avatar={avatar}>{initials(name.includes('@') ? name.slice(0, name.indexOf('@')).replace(/[._-]+/g, ' ') : name)}</AvatarFace></span>
      <span className="share__who">
        <span className="share__name" data-testid="person-name">{name}</span>
        {detail && <span className="share__detail" data-testid={detailTestId}>{detail}</span>}
      </span>
      <span className="share__end">{children}</span>
    </li>
  );
}

/** Focus for a row that an action takes away. `mark` is called from the
 *  row's menu item, while the menu's button holds the focus again; once the
 *  row is gone, its menu button goes to the row that took its place, else to
 *  the one before, else to `fallback`, instead of dropping onto the page. */
function useRowRefocus(fallback: () => HTMLElement | null | undefined) {
  const pending = useRef<{ row: Element; list: Element; index: number } | null>(null);
  useLayoutEffect(() => {
    const p = pending.current;
    if (!p || p.row.isConnected) return;
    pending.current = null;
    const active = document.activeElement;
    if (active && active !== document.body && active.isConnected) return;
    const rows = p.list.isConnected ? Array.from(p.list.children) : [];
    const menuOf = (r: Element) => r.querySelector<HTMLElement>('.share__end button[aria-haspopup="menu"]');
    const next = [...rows.slice(p.index), ...rows.slice(0, p.index).reverse()].map(menuOf).find(Boolean);
    (next ?? fallback())?.focus();
  });
  return {
    mark() {
      const row = document.activeElement?.closest('li');
      const list = row?.parentElement;
      pending.current = row && list ? { row, list, index: Array.prototype.indexOf.call(list.children, row) } : null;
    },
    cancel() { pending.current = null; },
  };
}

/** The owner, who has accepted an invitation, and the invitations still open or
 *  turned down, each with its role and what the owner can do about it. An
 *  invite link works only for the person invited, so it is safe to send any way. */
function People({ projectId, owner, people, accounts, nameOf, invites, roles, onRole, onRemove, onInvites, onReload, fallbackFocus }: {
  projectId: string;
  owner: { name: string; email: string | null; avatar?: string } | null;
  people: string[];
  accounts: Record<string, ShareCollaborator>;
  nameOf(who: string): string;
  invites: OwnerInvitation[];
  roles: Record<string, 'review' | 'view'>;
  onRole(who: string, role: ShareRole): Promise<void>;
  onRemove(who: string): Promise<boolean>;
  onInvites(list: OwnerInvitation[]): void;
  /** Fetches the people with access again: an invitation may have been accepted meanwhile. */
  onReload(): Promise<unknown>;
  fallbackFocus(): HTMLElement | null;
}) {
  const { sendsEmail } = useAuth();
  const toast = useToast();
  const refocus = useRowRefocus(fallbackFocus);
  const [busy, setBusy] = useState<string | null>(null);
  // Shown after a copy that failed (no clipboard on a plain-http address).
  const [shown, setShown] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<void>) => {
    if (busy === key) return;
    setBusy(key);
    try { await work(); } finally { setBusy(null); }
  };
  /** An invitation's menu action; `removes` when it takes the row away. */
  const act = (inv: OwnerInvitation, work: () => Promise<{ invitations: OwnerInvitation[] } & InviteReport>, said: (r: InviteReport) => string, removes = false) => {
    if (removes) refocus.mark();
    return run(inv.id, async () => {
      try {
        const r = await work();
        onInvites(r.invitations);
        toast(said(r), 'ok');
        void onReload();
      } catch (err: any) {
        refocus.cancel();
        toast(err.message, 'error');
      }
    });
  };
  const copy = async (inv: OwnerInvitation) => {
    try {
      await navigator.clipboard.writeText(inv.link);
      setShown(null);
      setCopiedId(inv.id);
      window.setTimeout(() => setCopiedId((c) => (c === inv.id ? null : c)), COPIED_MS);
      toast(`Invite link for ${inv.to} copied. It works only for them.`, 'ok');
    } catch {
      setShown(inv.id);
      toast('Could not copy the link: select it below and copy it yourself', 'error');
    }
  };
  const mailed = (r: InviteReport, to: string, what: string) => (r.invited ? `${what} emailed to ${to}` : `${what} ready: copy the invite link and send it to ${to} yourself`);

  return (
    <section className="share__section" aria-labelledby="share-people-label" data-testid="share-people">
      <h3 className="label-section share__head" id="share-people-label">People with access</h3>
      <ul role="list" className="share__list">
        {owner && (
          <PersonRow name={owner.name} detail={owner.email} avatar={owner.avatar} testId="share-owner">
            <span className="share__static">Owner</span>
          </PersonRow>
        )}
        {people.map((who) => {
          const acct = accounts[who.toLowerCase()];
          return (
            <PersonRow key={who} name={nameOf(who)} detail={acct ? who : null} avatar={acct?.avatar} testId="person-row" to={who}>
              <RoleButton value={roleOf(roles, who)} busy={busy === who} label={`What ${nameOf(who)} can do`} testId="person-role"
                onChange={(role) => void run(who, () => onRole(who, role))}
                extra={[{
                  id: 'remove', label: 'Remove access', danger: true, testId: 'person-remove',
                  onSelect: () => { refocus.mark(); void run(who, async () => { if (!(await onRemove(who))) refocus.cancel(); }); },
                }]} />
            </PersonRow>
          );
        })}
        {invites.map((inv) => (
          <li key={inv.id} className="share__row-wrap" data-testid="invite-row" data-to={inv.to}>
            <div className="share__row">
              <span className="share__face share__face--pending" aria-hidden="true">{initials(inv.to.includes('@') ? inv.to.slice(0, inv.to.indexOf('@')).replace(/[._-]+/g, ' ') : inv.to)}</span>
              <span className="share__who">
                <span className="share__name">{inv.to}</span>
                <span className={`share__detail share__state--${inv.state}`} data-testid="invite-state">{invitationStatus(inv)}</span>
              </span>
              <span className="share__end">
                {inv.state === 'pending' && (
                  <button className="btn btn--ghost btn--icon" onClick={() => void copy(inv)} aria-label={`Copy the invite link for ${inv.to}`} data-tip="Copy the invite link" data-testid="invite-copy">
                    {copiedId === inv.id ? <IconCheck /> : <IconCopy />}
                  </button>
                )}
                <RoleButton value={roleOf(roles, inv.to)} busy={busy === inv.id} label={`What ${inv.to} can do`} testId="invite-role"
                  onChange={(role) => void run(inv.id, () => onRole(inv.to, role))}
                  extra={inv.state === 'pending' ? [
                    ...(sendsEmail && !isOrcidEntry(inv.to) ? [{ id: 'resend', label: 'Resend the invitation', onSelect: () => void act(inv, () => api.resendInvitation(projectId, inv.id), (r) => mailed(r, inv.to, 'Invitation')), testId: 'invite-resend' } as MenuEntry] : []),
                    { id: 'withdraw', label: 'Withdraw the invitation', danger: true, onSelect: () => void act(inv, () => api.withdrawInvitation(projectId, inv.id), () => `Withdrew the invitation to ${inv.to}`, true), testId: 'invite-withdraw' },
                  ] : [
                    { id: 'again', label: 'Invite again', onSelect: () => void act(inv, () => api.invite(projectId, inv.to), (r) => mailed(r, inv.to, 'New invitation')), testId: 'invite-again' },
                    { id: 'remove', label: 'Remove from the list', danger: true, onSelect: () => void act(inv, () => api.withdrawInvitation(projectId, inv.id), () => `Removed ${inv.to} from the invitations`, true), testId: 'invite-remove' },
                  ]} />
              </span>
            </div>
            {shown === inv.id && <LinkField link={inv.link} to={inv.to} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The link, selected for copying by hand. */
function LinkField({ link, to }: { link: string; to: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return <input ref={ref} className="input share__link-field" readOnly value={link} aria-label={`Link for ${to}`} data-testid="invite-link" />;
}

/** The address a link opens: the project's own, with the link's token. */
export const shareLinkUrl = (projectId: string, link: Pick<ShareLinkInfo, 'token'>) =>
  `${location.origin}${withBase(`/p/${projectId}`)}${link.token ? `#link=${link.token}` : ''}`;

/** The end of the day `days` from today in the owner's time zone, as an ISO time. */
const endOfDayIn = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(23, 59, 59, 0); return d.toISOString(); };
const EXPIRY_DAYS = [7, 30, 90];
/** A date as a date field holds it, YYYY-MM-DD, in the owner's time zone. */
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const expiryText = (l: Pick<ShareLinkInfo, 'expiresAt'>) => {
  if (!l.expiresAt) return 'No expiry';
  const day = dayText(l.expiresAt);
  return new Date(l.expiresAt).getTime() <= Date.now() ? `Expired ${day}` : `Expires ${day}`;
};

/** The project's share links, one row each, made with one press and set up from the row's menu. */
function ShareLinks({ project, links, onChange, onReload }: {
  project: Pick<ProjectSummary, 'id' | 'name'>;
  links: ShareLinkInfo[];
  onChange(updated: ProjectSummary): void;
  /** Fetches the links again; null when that failed. */
  onReload(): Promise<ShareLinkInfo[] | null>;
}) {
  const toast = useToast();
  const dialogs = useDialogs();
  const createRef = useRef<HTMLButtonElement>(null);
  const refocus = useRowRefocus(() => createRef.current);
  const [busy, setBusy] = useState<string | null>(null);
  // Shown after a copy that failed (no clipboard on a plain-http address).
  const [shown, setShown] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // An unnamed link is named after when it was made: a number would follow its
  // place in the list and change when a link before it is revoked (the server
  // lists no revoked links to count). Its label also prefills a guest's name.
  // Two made in the same minute differ by the end of the id (not the token, which is the secret).
  const nameOf = (l: ShareLinkInfo) => l.label
    || (l.token ? `Link created ${new Date(l.createdAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} · ${l.id.slice(-4)}` : 'Project address');
  /** Another window revoked the link: show the list as it is now. */
  const gone = async (l: ShareLinkInfo, then = '') => {
    await onReload();
    toast(`“${nameOf(l)}” no longer exists: it was revoked in another window.${then}`, 'error');
  };

  const copy = async (link: ShareLinkInfo, made = false) => {
    let ok = true;
    try {
      // written before any request: a browser lets a page write only while the click is fresh
      await navigator.clipboard.writeText(shareLinkUrl(project.id, link));
    } catch {
      ok = false;
    }
    if (!made) {
      const now = await onReload();
      if (now && !now.some((x) => x.id === link.id)) { await gone(link, ok ? ' Don’t send the address you copied.' : ''); return; }
    }
    if (ok) {
      setShown(null);
      setCopiedId(link.id);
      window.setTimeout(() => setCopiedId((c) => (c === link.id ? null : c)), COPIED_MS);
      toast(made ? 'Link created and copied. Anyone signed in who opens it can review.' : 'Link copied', 'ok');
    } else {
      setShown(link.id);
      toast(made ? 'Link created. Copy it from below and send it yourself.' : 'Could not copy the link: select it below and copy it yourself', made ? 'ok' : 'error');
    }
  };
  /** A change to `l`; false when it did not apply. */
  const work = async (l: ShareLinkInfo, what: string, call: () => Promise<ProjectSummary>, said?: string): Promise<boolean> => {
    setBusy(l.id);
    try {
      onChange(await call());
      if (said) toast(said, 'ok');
      return true;
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 404) await gone(l);
      else toast(`Could not ${what}: ${err.message}`, 'error');
      return false;
    } finally {
      setBusy(null);
    }
  };
  const create = async () => {
    if (busy === 'new') return;
    setBusy('new');
    try {
      const r = await api.createShareLink(project.id, { role: 'review' });
      onChange(r);
      await copy(r.link, true);
    } catch (err: any) {
      toast(`Could not create the link: ${err.message}`, 'error');
    } finally {
      setBusy(null);
    }
  };
  const revoke = async (shown: ShareLinkInfo) => {
    // how many came in through it: as the server has it now, not as the list was when it opened
    const now = await onReload();
    const link = now?.find((x) => x.id === shown.id) ?? (now ? null : shown);
    if (!link) { await gone(shown); return; }
    const who = link.token ? (link.joined === 1 ? 'The person who came in through it loses' : link.joined > 1 ? `The ${link.joined} people who came in through it lose` : 'Everyone who came in through it loses') : 'Everyone who opened the project at its address, without being invited, loses';
    const ok = await dialogs.confirm({
      title: `Revoke “${nameOf(link)}”?`,
      body: `${who} access to “${project.name}” now, and anyone with it open is cut off. People you invited by email or ORCID iD keep their access. A revoked link cannot be turned back on: to let people in again, create a new link.`,
      confirmLabel: 'Revoke link',
      danger: true,
    });
    if (!ok || !(await work(link, 'revoke the link', () => api.revokeShareLink(project.id, link.id), `Revoked “${nameOf(link)}”`))) refocus.cancel();
  };
  const toggleGuests = async (link: ShareLinkInfo) => {
    if (link.guests && (link.joinedGuests ?? 0) > 0) {
      const n = link.joinedGuests ?? 0;
      const ok = await dialogs.confirm({
        title: `Turn off guests for “${nameOf(link)}”?`,
        body: `${n === 1 ? 'The guest who came in through it loses' : `The ${n} guests who came in through it lose`} access to “${project.name}” now, and anyone of them with it open is cut off. People with an account keep the access the link gave them.`,
        confirmLabel: 'Turn off guests',
        danger: true,
      });
      if (!ok) return;
    }
    await work(link, 'change the link', () => api.setShareLinkGuests(project.id, link.id, !link.guests),
      link.guests ? 'Only people with an account can use the link now' : 'Anyone with the link can join now, no account needed');
  };
  const rename = async (link: ShareLinkInfo) => {
    const name = await dialogs.prompt({
      title: 'Rename link',
      body: 'Anyone who opens the link sees this name. Leave it empty to name the link after the day it was created.',
      value: link.label ?? '',
      confirmLabel: 'Rename',
      allowEmpty: true,
    });
    if (name === null) return;
    const label = name.trim().slice(0, 80);
    if (label === (link.label ?? '')) return;
    await work(link, 'rename the link', () => api.updateShareLink(project.id, link.id, { label: label || null }),
      label ? `Renamed the link “${label}”` : 'The link has no name now');
  };
  const expire = (l: ShareLinkInfo, iso: string | null) => void work(l, 'change the expiry', () => api.updateShareLink(project.id, l.id, { expiresAt: iso }),
    iso ? `“${nameOf(l)}” expires at the end of ${dayText(iso)}` : `“${nameOf(l)}” no longer expires`);
  const pickDate = async (l: ShareLinkInfo) => {
    const value = await dialogs.prompt({
      title: 'Set expiry',
      body: 'The link stops working at the end of this day.',
      inputType: 'date',
      min: dayKey(new Date()),
      value: dayKey(new Date(l.expiresAt ?? endOfDayIn(30))),
      confirmLabel: 'Set expiry',
    });
    const m = value ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
    if (!m) return;
    const end = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
    if (end.getTime() <= Date.now()) { toast('Choose today or a later day', 'error'); return; }
    if (l.expiresAt && dayKey(new Date(l.expiresAt)) === m[0]) return;
    expire(l, end.toISOString());
  };
  const menu = (l: ShareLinkInfo): MenuEntry[] => {
    const at = l.expiresAt ? new Date(l.expiresAt) : null;
    // a preset shows as chosen on the day it was picked; later the date it ends on is the choice
    const preset = at ? EXPIRY_DAYS.find((d) => dayKey(new Date(endOfDayIn(d))) === dayKey(at)) : undefined;
    const custom = !!at && preset === undefined;
    const set = (role: ShareRole) => void work(l, 'change the link', () => api.updateShareLink(project.id, l.id, { role }), `People who open “${nameOf(l)}” ${ROLE_DOES[role]} now`);
    return [
      ...roleItems(l.role, set, 'share-link-role'),
      { kind: 'separator' },
      ...(l.token ? [{ id: 'guests', label: 'Allow guests', detail: 'No account needed; guests never typeset', role: 'checkbox', checked: !!l.guests, onSelect: () => void toggleGuests(l), testId: 'share-link-toggle-guests' } as MenuEntry] : []),
      {
        kind: 'submenu', id: 'expiry', label: 'Expiry', testId: 'share-link-expiry-menu',
        items: [
          { id: 'never', label: 'No expiry', role: 'radio', checked: !at, onSelect: () => { if (at) expire(l, null); }, testId: 'share-link-expiry-never' },
          ...EXPIRY_DAYS.map((d) => ({ id: `d${d}`, label: `Expires in ${d} days`, role: 'radio' as const, checked: preset === d, onSelect: () => { if (preset !== d) expire(l, endOfDayIn(d)); }, testId: `share-link-expiry-${d}` })),
          { id: 'custom', label: 'Set expiry…', detail: custom ? expiryText(l) : undefined, role: 'radio', checked: custom, onSelect: () => void pickDate(l), testId: 'share-link-expiry-custom' },
        ],
      },
      { id: 'rename', label: 'Rename…', onSelect: () => void rename(l), testId: 'share-link-rename' },
      { kind: 'separator' },
      { id: 'revoke', label: 'Revoke link', danger: true, onSelect: () => { refocus.mark(); void revoke(l); }, testId: 'share-link-revoke' },
    ];
  };

  return (
    <section className="share__section" aria-labelledby="share-links-label" data-testid="share-links">
      <div className="share__head">
        <h3 className="label-section" id="share-links-label">Share links</h3>
        <button ref={createRef} className="btn btn--text" aria-disabled={busy === 'new' || undefined} aria-busy={busy === 'new' || undefined} onClick={() => void create()} data-testid="share-link-create"
          data-tip="Creates a link people can review through, and copies it">
          <IconPlus /> Create link
        </button>
      </div>
      {links.length === 0 ? (
        <p className="share__empty" data-testid="share-links-empty">No links yet. Anyone signed in who opens a link gets its role.</p>
      ) : (
        <ul role="list" className="share__list">
          {links.map((l) => (
            <li key={l.id} className="share__row-wrap" data-testid="share-link-row" data-link-id={l.id}>
              <div className="share__row">
                <span className="share__face share__face--link" aria-hidden="true"><IconLink /></span>
                <span className="share__who">
                  <span className="share__name" data-testid="share-link-label">{nameOf(l)}</span>
                  <span className="share__detail share__detail--wrap">
                    <span data-testid="share-link-role">{ROLE_NAME[l.role]}</span>
                    {' · '}<span data-testid="share-link-expiry">{expiryText(l)}</span>
                    {' · '}<span data-testid="share-link-joined">{l.joined} joined{l.joinedGuests ? `, ${l.joinedGuests === 1 ? '1 guest' : `${l.joinedGuests} guests`}` : ''}</span>
                    {l.guests && <>{' · '}<span data-testid="share-link-guests">No account needed</span></>}
                  </span>
                </span>
                <span className="share__end">
                  <button className="btn btn--ghost btn--icon" onClick={() => void copy(l)} aria-label={`Copy ${nameOf(l)}`} data-tip="Copy link" data-testid="share-link-copy">
                    {copiedId === l.id ? <IconCheck /> : <IconCopy />}
                  </button>
                  <MenuButton
                    className="btn btn--ghost btn--icon"
                    label={`${nameOf(l)} options`}
                    ariaLabel={`Options for ${nameOf(l)}`}
                    tip="Role, guests, expiry, name"
                    placement="bottom-end"
                    testId="share-link-menu"
                    menuTestId="share-link-menu-list"
                    sheetTitle={nameOf(l)}
                    busy={busy === l.id}
                    items={() => menu(l)}
                  >
                    <IconEllipsis />
                  </MenuButton>
                </span>
              </div>
              {shown === l.id && <LinkField link={shareLinkUrl(project.id, l)} to={nameOf(l)} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
