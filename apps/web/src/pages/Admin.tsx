import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, AdminStats, AdminUserRow, type AdminClientRow, type AdminClients, type SupportSetting } from '../api';
import { useAuth } from '../components/Auth';
import Wordmark from '../components/Wordmark';
import AdminAccountDialog from '../components/AdminAccountDialog';
import AccountSettings from '../components/AccountSettings';
import About from '../components/About';
import ConnectClaudeModal from '../components/ClaudeConnect';
import { AccountButton, type AccountActions } from '../components/home/HomeToolbar';
import { OperatorBadge } from '../components/Operator';
import { SettingsGroup, SettingsRow, useRefocus, useSavedFlash } from '../components/SettingsGroup';
import { IconChevronDown, IconChevronLeft, IconChevronRight, IconChevronUp, IconRefresh, IconSearch, IconX } from '../components/Icons';
import { tip, tipIfCut } from '../components/Tooltip';
import { useDialogs } from '../components/Dialogs';
import { useDocumentTitle } from '../util/documentTitle';
import { calendarDate, dateTime, monthYear, timeAgo, useMinuteTick } from '../util/dates';
import { useMediaQuery } from '../util/useMediaQuery';
import { formatMb, storageLine } from '../util/storage';
import { accountName, filterAccounts, firstDirection, overStorage, signInMethodsOf, sortAccounts, type AccountSort, type AccountSortKey } from '../util/adminAccounts';

/**
 * Instance administration: who is on this server and how busy it is, and
 * the account actions (a row opens Manage). Everything shown is metadata the
 * server already holds about accounts and projects — never a project's
 * files. The server guards the routes; this page only decides what to render.
 */

const PHONE = '(max-width: 640px)';
/** Below this the tables have no room for their columns: lists of rows instead. */
const NARROW = '(max-width: 899px)';

const KEYS_DOC = 'https://github.com/trahloff/Aldine/blob/main/deploy/README.md#keys-of-outside-services';
const keysText = (n: number) => `${n} ${n === 1 ? 'key' : 'keys'} for Zotero or a git host`;

function minutes(seconds: number): string {
  return seconds < 60 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
}

const lastSeen = (iso: string | undefined | null, now: number) => (iso ? timeAgo(iso, now, { short: true, bareDate: true }) : 'Never');
/** A date's full time, shown on hover where the cell gives only the day or how long ago. */
const exact = (iso: string | undefined | null) => (iso ? tip(dateTime(iso)) : {});

/** What a row carries in data-status; only the exceptions show on it. */
function statusOf(u: AdminUserRow): 'waiting' | 'disabled' | 'active' {
  return u.awaitingApproval ? 'waiting' : u.disabledAt ? 'disabled' : 'active';
}

const hasExceptions = (u: AdminUserRow) => !!(u.awaitingApproval || u.disabledAt || (u.email && u.emailPending));

function StatusPills({ u, storage = false }: { u: AdminUserRow; storage?: boolean }) {
  return (
    <>
      {u.awaitingApproval
        ? <span className="admin-pill admin-pill--waiting" data-testid="admin-status-waiting" {...tip('Signed up and cannot sign in until you approve the account')}>Waiting for approval</span>
        : u.disabledAt && <span className="admin-pill admin-pill--off" data-testid="admin-status-disabled" {...tip(`Disabled ${dateTime(u.disabledAt)}`)}>Disabled</span>}
      {u.email && u.emailPending && (
        <span className="admin-pill" data-testid="admin-email-pending" {...tip('Invites by email and the admin list ignore this address until it is confirmed')}>Not confirmed</span>
      )}
      {storage && overStorage(u) && <span className="admin-pill admin-pill--off">Over storage limit</span>}
    </>
  );
}

/** One number in the strip: its label, the value, and a hint line that is always there, so the values line up. */
function Stat({ label, value, hint, testId }: { label: string; value: string | number; hint?: string; testId: string }) {
  return (
    <div className="admin__stat" data-testid={testId}>
      <dt className="admin__stat-label">{label}</dt>
      <dd className="admin__stat-value">{value}</dd>
      <dd className="admin__stat-hint">{hint ?? ' '}</dd>
    </div>
  );
}

/** A horizontal scroller's edges: whether there is more to either side, for its fade and its pinned column's edge. */
function useScrollEdges() {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    const start = el.scrollLeft > 0;
    const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
  };
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { ref, edges, onScroll: measure };
}

/** A table in a card that scrolls sideways: its first column stays, and the right edge fades while there is more. */
function ScrollTable({ children, testId }: { children: ReactNode; testId?: string }) {
  const { ref, edges, onScroll } = useScrollEdges();
  return (
    <div className={`admin__table-frame${edges.start ? ' is-scrolled' : ''}${edges.end ? ' has-more' : ''}`} data-testid={testId}>
      <div className="admin__table-wrap" ref={ref} onScroll={onScroll}>{children}</div>
    </div>
  );
}

/** A press on a row opens it, unless it landed on a control of its own or ends a text selection. */
function rowClick(open: () => void) {
  return (e: ReactMouseEvent<HTMLElement>) => {
    if ((e.target as Element).closest('button, a, input, select')) return;
    if (window.getSelection()?.toString()) return;
    open();
  };
}

const SORT_CHOICES: Array<{ value: string; label: string; sort: AccountSort | null }> = [
  { value: '', label: 'Oldest first', sort: null },
  { value: 'joined', label: 'Newest first', sort: { key: 'joined', desc: true } },
  { value: 'name', label: 'Name', sort: { key: 'name', desc: false } },
  { value: 'seen', label: 'Last seen', sort: { key: 'seen', desc: true } },
  { value: 'projects', label: 'Most projects', sort: { key: 'projects', desc: true } },
  { value: 'compile', label: 'Most compile time', sort: { key: 'compile', desc: true } },
  { value: 'storage', label: 'Most storage', sort: { key: 'storage', desc: true } },
];

/** Search over names and addresses; on a narrow screen, where there are no column headers, the sort too. */
function AccountsFinder({ query, onQuery, sort, onSortChoice, narrow }: { query: string; onQuery(q: string): void; sort: AccountSort | null; onSortChoice(s: AccountSort | null): void; narrow: boolean }) {
  const id = useId();
  // a header's order the list has no name for (names Z to A) shows as Custom until another is picked
  const match = SORT_CHOICES.find((c) => (c.sort?.key ?? null) === (sort?.key ?? null) && (c.sort?.desc ?? false) === (sort?.desc ?? false));
  return (
    <div className="admin-finder">
      <div className="search-field admin-search" role="search">
        <IconSearch aria-hidden="true" />
        <label htmlFor={id} className="visually-hidden">Search accounts</label>
        <input
          id={id}
          className="admin-search__input"
          type="search"
          placeholder="Search by name or email"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); onQuery(''); } }}
          data-testid="admin-users-search"
        />
        {query && <button type="button" className="admin-search__clear" aria-label="Clear the search" onClick={() => onQuery('')} data-testid="admin-users-search-clear"><IconX /></button>}
      </div>
      {narrow && (
        <>
          <label htmlFor={`${id}-sort`} className="visually-hidden">Sort accounts</label>
          <select id={`${id}-sort`} className="input admin-finder__sort" value={match ? match.value : 'custom'} onChange={(e) => onSortChoice(SORT_CHOICES.find((c) => c.value === e.target.value)?.sort ?? null)} data-testid="admin-users-sort">
            {!match && <option value="custom" disabled>Custom</option>}
            {SORT_CHOICES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </>
      )}
    </div>
  );
}

interface AccountsProps {
  users: AdminUserRow[];
  now: number;
  /** Opens Manage; null where accounts are off and there is nothing to manage. */
  manage: ((u: AdminUserRow) => void) | null;
  labelledBy: string;
  sort: AccountSort | null;
  onSort(key: AccountSortKey): void;
}

/** A column header that sorts the accounts; a second press turns the order round. */
function SortHeader({ label, k, sort, onSort, className }: { label: string; k: AccountSortKey; sort: AccountSort | null; onSort(key: AccountSortKey): void; className?: string }) {
  const on = sort?.key === k;
  const Arrow = on && sort.desc ? IconChevronDown : IconChevronUp;
  return (
    <th scope="col" className={className} aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : undefined}>
      <button type="button" className={`admin__sort${on ? ' is-on' : ''}`} onClick={() => onSort(k)} data-testid={`admin-sort-${k}`}>
        {label}<Arrow className="admin__sort-arrow" aria-hidden="true" />
      </button>
    </th>
  );
}

function AccountsTable({ users, now, manage, labelledBy, sort, onSort }: AccountsProps) {
  return (
    <ScrollTable testId="admin-users-frame">
      <table className="admin__table admin__table--accounts" aria-labelledby={labelledBy} data-testid="admin-users">
        <thead>
          <tr>
            <SortHeader label="Person" k="name" sort={sort} onSort={onSort} className="admin__pin" />
            <th scope="col">Status</th>
            <th scope="col">Sign-in</th>
            <SortHeader label="Joined" k="joined" sort={sort} onSort={onSort} />
            <SortHeader label="Last seen" k="seen" sort={sort} onSort={onSort} />
            <SortHeader label="Projects" k="projects" sort={sort} onSort={onSort} className="admin__num" />
            <SortHeader label="Compile this month" k="compile" sort={sort} onSort={onSort} className="admin__num admin__wrap" />
            <SortHeader label="Storage" k="storage" sort={sort} onSort={onSort} className="admin__num" />
            {manage && <th scope="col" className="admin__open"><span className="visually-hidden">Manage</span></th>}
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr
              key={u.id}
              className={manage ? 'is-openable' : undefined}
              onClick={manage ? rowClick(() => manage(u)) : undefined}
              data-status={statusOf(u)}
              data-testid="admin-user-row"
            >
              <th scope="row" className="admin__pin">
                <span className="admin-person">
                  <span className="admin-person__name">
                    <span className="admin-person__text" {...tipIfCut(u.name)}>{u.name}</span>
                    {u.admin && <span className="admin__badge" {...tip('On the admin list')}>admin</span>}
                  </span>
                  <span className="admin-person__email" {...tipIfCut(u.email ?? '')}>{u.email || 'No email address'}</span>
                  {u.awaitingApproval && u.signupNote && <span className="admin__note" {...tip(u.signupNote)} data-testid="admin-signup-note">“{u.signupNote}”</span>}
                </span>
              </th>
              <td>
                {hasExceptions(u)
                  ? <span className="admin-pills"><StatusPills u={u} /></span>
                  : <span className="visually-hidden">Active</span>}
              </td>
              <td className="admin__quiet" data-testid="admin-sign-in">{signInMethodsOf(u).join(', ')}</td>
              <td className="admin__quiet"><span {...exact(u.createdAt)}>{calendarDate(u.createdAt)}</span></td>
              <td className="admin__quiet"><span {...exact(u.lastSeenAt)}>{lastSeen(u.lastSeenAt, now)}</span></td>
              <td className="admin__num">{u.projects}</td>
              <td className="admin__num">{minutes(u.compileSecondsThisMonth)}</td>
              <td className="admin__num" data-testid="admin-storage">
                {u.storageBytes === undefined ? '—' : (
                  <span className={overStorage(u) ? 'admin__over' : undefined}>{storageLine(u.storageBytes, u.storageLimitBytes ?? 0)}</span>
                )}
              </td>
              {manage && (
                <td className="admin__open">
                  <button type="button" className="btn btn--ghost btn--small btn--icon admin__open-btn" onClick={() => manage(u)} aria-label={`Manage ${accountName(u)}`} {...tip('Manage')} data-testid="admin-manage">
                    <IconChevronRight />
                  </button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollTable>
  );
}

/** The accounts on a narrow screen: two lines a row, and the whole row opens it. */
function AccountsList({ users, now, manage, labelledBy }: Omit<AccountsProps, 'sort' | 'onSort'>) {
  return (
    <ul className="admin-list" aria-labelledby={labelledBy} data-testid="admin-users">
      {users.map((u) => {
        const body = (
          <>
            <span className="admin-list__text">
              <span className="admin-list__name">
                {manage && <span className="visually-hidden">Manage </span>}
                <span className="admin-person__text" {...tipIfCut(u.name)}>{u.name}</span>
                {u.admin && <span className="admin__badge">admin</span>}
              </span>
              <span className="admin-list__email" {...tipIfCut(u.email ?? '')}>
                {u.email || 'No email address'}
                {!!u.emails?.length && <span data-testid="admin-user-more-emails">{` and ${u.emails.length} more`}</span>}
              </span>
              {(hasExceptions(u) || overStorage(u)) && <span className="admin-pills"><StatusPills u={u} storage /></span>}
              {u.awaitingApproval && u.signupNote && <span className="admin__note" data-testid="admin-signup-note">“{u.signupNote}”</span>}
            </span>
            <span className="admin-list__seen"><span className="visually-hidden">Last seen </span>{lastSeen(u.lastSeenAt, now)}</span>
            {manage && <IconChevronRight className="admin-list__chev" aria-hidden="true" />}
          </>
        );
        return (
          <li key={u.id} className="admin-list__item" data-status={statusOf(u)} data-testid="admin-user-row">
            {manage
              ? <button type="button" className="admin-list__row" onClick={() => manage(u)} data-testid="admin-manage">{body}</button>
              : <div className="admin-list__row">{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The support contact everyone sees on the sign-in page, in About and as Get
 * help… in the account menu. Saved here, it overrides ALDINE_SUPPORT; cleared,
 * that one applies again. The app picks it up on the next page load.
 */
function SupportRow({ setting, onChange, onMessage }: { setting: SupportSetting; onChange(s: SupportSetting): void; onMessage(text: string | null): void }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, flash] = useSavedFlash();
  const [editRef, backToEdit] = useRefocus<HTMLButtonElement>(editing);
  const hintId = useId();
  const errorId = useId();
  const current = setting.support?.value ?? null;
  const open = () => { setValue(setting.source === 'admin' ? setting.support!.value : ''); setError(''); onMessage(null); setEditing(true); };
  const cancel = () => { backToEdit(); setEditing(false); setError(''); };
  const save = async (next: string) => {
    // nothing saved here and nothing typed: there is nothing to clear
    if (!next && setting.source !== 'admin') { cancel(); return; }
    setBusy(true);
    setError('');
    try {
      const s = await api.setAdminSupport(next);
      onChange(s);
      backToEdit();
      setEditing(false);
      flash();
      onMessage(!next
        ? (s.support ? `Cleared. People see ${s.support.value} from ALDINE_SUPPORT again after their next page load.` : 'Cleared. People see no support contact.')
        : `Saved. People see ${s.support!.value} after their next page load.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the support contact');
    } finally { setBusy(false); }
  };
  const envNote = setting.env
    ? (setting.source === 'admin' ? `This replaces ${setting.env.value} from ALDINE_SUPPORT. Clear it to use that again.` : `Now ${setting.env.value}, from ALDINE_SUPPORT. A contact saved here replaces it.`)
    : null;
  const onKeyDown = (e: ReactKeyboardEvent<HTMLFormElement>) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
  const form = (
    <form className="settings-form admin-support-form" onSubmit={(e) => { e.preventDefault(); if (!busy) save(value.trim()); }} onKeyDown={onKeyDown} data-own-escape="" noValidate data-testid="admin-support-form">
      <label className="settings-form__label" htmlFor="admin-support-input">Email or https link</label>
      <input
        id="admin-support-input"
        className="input"
        value={value}
        placeholder={setting.env?.value ?? 'latex-help@example.org'}
        maxLength={2000}
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        autoFocus
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : envNote ? hintId : undefined}
        onChange={(e) => { setValue(e.target.value); setError(''); }}
        data-testid="admin-support-input"
      />
      {error
        ? <p className="settings-form__error" id={errorId} role="alert" data-testid="admin-support-error">{error}</p>
        : envNote && <p className="settings-form__hint" id={hintId} data-testid="admin-support-env">{envNote}</p>}
      <span className="settings-form__actions">
        {setting.source === 'admin' && <button type="button" className="btn btn--text btn--danger-text admin-support-form__clear" disabled={busy} onClick={() => save('')} data-testid="admin-support-clear">Clear</button>}
        <button type="button" className="btn" onClick={cancel} data-testid="admin-support-cancel">Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={busy} aria-busy={busy || undefined} data-testid="admin-support-save">Save</button>
      </span>
    </form>
  );
  return (
    <SettingsRow label="Support contact" hint="On the sign-in page, in About and in the account menu" long saved={saved} below={editing ? form : undefined} testId="admin-support-row">
      <span className={`settings-row__value${current ? '' : ' settings-row__value--empty'}`} data-testid="admin-support-value">{current ?? 'Not set'}</span>
      {!editing && <button ref={editRef} type="button" className="btn btn--text admin-support__edit" onClick={open} aria-label="Edit the support contact" data-testid="admin-support-edit">Edit</button>}
    </SettingsRow>
  );
}

/** The server's own settings: the support contact, and who may register an assistant client. */
function ServerGroup({ clients }: { clients: AdminClients | null }) {
  const [setting, setSetting] = useState<SupportSetting | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const load = () => api.adminSupport().then((s) => { setSetting(s); setFailed(false); }, () => setFailed(true));
  useEffect(() => { load(); }, []);
  return (
    <>
      {(setting || failed || clients) && (
        <SettingsGroup testId="admin-support">
          {setting && <SupportRow setting={setting} onChange={setSetting} onMessage={setMessage} />}
          {!setting && failed && (
            <SettingsRow label="Support contact" hint="Couldn’t load the support contact." hintError testId="admin-support-row">
              <button type="button" className="btn" onClick={load} data-testid="admin-support-retry">Retry</button>
            </SettingsRow>
          )}
          {clients && (
            <SettingsRow label="Assistant client registration" hint="Set with ALDINE_OAUTH_REGISTRATION">
              <span className="settings-row__value" data-testid="admin-clients-registration">
                {clients.registration === 'closed' ? 'Closed (registered clients only)' : 'Open (approval required)'}
              </span>
            </SettingsRow>
          )}
        </SettingsGroup>
      )}
      <div role="status" className="admin__live">
        {message && <p className="settings-group__footer" data-testid="admin-support-message">{message}</p>}
      </div>
    </>
  );
}

const connectionCount = (n: number) => `${n} ${n === 1 ? 'connection' : 'connections'}`;
const clientKind = (c: AdminClientRow) => (c.kind === 'registered' ? 'Registered here' : c.kind === 'metadata' ? 'Metadata document' : 'Registration gone');
const clientKindHint = (c: AdminClientRow) => (c.kind === 'registered'
  ? 'Stored on this server, by the client itself or with oauth:add-client'
  : c.kind === 'metadata'
    ? 'The client names itself with a document at its own address; nothing is stored here'
    : 'The registration was removed or replaced while people were still connected');

/**
 * The assistant clients people connected with Connect (Claude, ChatGPT and
 * others), over all accounts, and the one action on them: Remove ends every
 * connection made through the client and deletes its registration. Whose
 * connections they are is not shown; each person sees their own in Account
 * settings.
 */
function ClientsSection({ data, failed, now, narrow, reload }: { data: AdminClients | null; failed: boolean; now: number; narrow: boolean; reload(): void }) {
  const dialogs = useDialogs();
  const headingId = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  if (!data && !failed) return null;
  const remove = async (c: AdminClientRow) => {
    if (!data) return;
    const comeBack = data.registration === 'closed'
      ? (c.kind === 'registered' ? 'Registration is closed on this server, so the client cannot come back until you register it again.' : 'Registration is closed on this server, so the client cannot connect again.')
      : 'Registration is open on this server, so the client can register again and people can connect again.';
    const ends = c.connections ? `This ends ${connectionCount(c.connections)} at once: the assistant loses access at its next request.` : 'Nobody is connected through it.';
    const ok = await dialogs.confirm({ title: `Remove ${c.name}?`, body: `${ends} ${comeBack} Access tokens people made by hand are not affected.`, confirmLabel: 'Remove client', danger: true });
    if (!ok) return;
    setBusy(c.id);
    setMessage(null);
    try {
      const res = await api.removeAdminClient(c.id);
      setMessage({ text: `Removed ${c.name}. ${res.connections ? `${connectionCount(res.connections)} ended.` : 'Nobody was connected.'}`, error: false });
    } catch (err) {
      setMessage({ text: err instanceof ApiError ? err.message : `Could not remove ${c.name}`, error: true });
    } finally {
      setBusy(null);
      reload();
    }
  };
  const removeButton = (c: AdminClientRow) => (
    <button type="button" className="btn btn--text btn--danger-text" disabled={busy !== null} onClick={() => remove(c)} aria-label={`Remove ${c.name}`} data-testid="admin-client-remove">Remove…</button>
  );
  return (
    <section className="admin__section" aria-labelledby={headingId} data-testid="admin-clients">
      <h2 className="admin__heading" id={headingId}>Assistant clients</h2>
      {!data ? (
        <p className="admin__error" role="alert" data-testid="admin-clients-error">Could not load the assistant clients. Refresh to try again.</p>
      ) : data.clients.length === 0 ? (
        <p className="admin__empty" data-testid="admin-clients-empty">No assistant client is registered or connected.</p>
      ) : narrow ? (
        <ul className="admin-list" aria-labelledby={headingId} data-testid="admin-clients-table">
          {data.clients.map((c) => (
            <li key={c.id} className="admin-list__item" data-testid="admin-client-row">
              <div className="admin-list__row">
                <span className="admin-list__text">
                  <span className="admin-list__name"><span className="admin-person__text">{c.name}</span></span>
                  <span className="admin-list__email">{c.hosts.length ? c.hosts.join(', ') : clientKind(c)}</span>
                  <span className="admin-list__meta">
                    <span data-testid="admin-client-connections">{c.connections}</span> {c.connections === 1 ? 'connection' : 'connections'} · last used {lastSeen(c.lastUsedAt, now).toLowerCase()}
                  </span>
                </span>
                {removeButton(c)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ScrollTable testId="admin-clients-frame">
          <table className="admin__table" aria-labelledby={headingId} data-testid="admin-clients-table">
            <thead>
              <tr>
                <th scope="col" className="admin__pin">Client</th><th scope="col">Sends people back to</th><th scope="col">Kind</th><th scope="col">Registered</th><th scope="col">Last used</th>
                <th scope="col" className="admin__num">Connections</th><th scope="col" className="admin__open"><span className="visually-hidden">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {data.clients.map((c) => (
                <tr key={c.id} data-testid="admin-client-row">
                  <th scope="row" className="admin__pin"><span {...tip(c.id)}>{c.name}</span></th>
                  <td className="admin__quiet">{c.hosts.length ? c.hosts.join(', ') : '—'}</td>
                  <td className="admin__quiet"><span {...tip(clientKindHint(c))}>{clientKind(c)}</span></td>
                  <td className="admin__quiet"><span {...exact(c.createdAt)}>{c.createdAt ? calendarDate(c.createdAt) : '—'}</span></td>
                  <td className="admin__quiet"><span {...exact(c.lastUsedAt)}>{lastSeen(c.lastUsedAt, now)}</span></td>
                  <td className="admin__num" data-testid="admin-client-connections">{c.connections}</td>
                  <td className="admin__open">{removeButton(c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      )}
      {message?.error && <p className="admin__error" role="alert" data-testid="admin-clients-message">{message.text}</p>}
      <div role="status" className="admin__live">
        {message && !message.error && <p className="admin__notice" data-testid="admin-clients-message">{message.text}</p>}
      </div>
    </section>
  );
}

/** The server did not say whether this account is an administrator's. */
function Unchecked({ onRetry }: { onRetry(): void }) {
  return (
    <div className="notfound" role="alert" data-testid="admin-unchecked">
      <Wordmark className="notfound__brand" height={21} />
      <h1>Could not check your access</h1>
      <p>The server did not answer whether your account is an administrator’s.</p>
      <button type="button" className="btn btn--primary" onClick={onRetry} data-testid="admin-unchecked-retry">Try again</button>
    </div>
  );
}

function Denied() {
  return (
    <div className="notfound admin-denied" data-testid="admin-denied">
      <Wordmark className="notfound__brand" height={21} />
      <h1>Administrator access required</h1>
      <p>Ask the person who runs this server for access.</p>
      <Link className="btn btn--primary" to="/">Back to your projects</Link>
    </div>
  );
}

/** A refresh someone asked for spins at least this long, so it reads as done. */
const SPIN_MS = 600;

export default function Admin() {
  const { authEnabled, admin, rights, askRights, user: me, setUser, sendsEmail, passwordAuth } = useAuth();
  const navigate = useNavigate();
  const compact = useMediaQuery(PHONE);
  const narrow = useMediaQuery(NARROW);
  const tick = useMinuteTick();
  const accountsId = useId();
  const serverId = useId();
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUserRow[] | null>(null);
  const [clients, setClients] = useState<AdminClients | null>(null);
  const [clientsFailed, setClientsFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState<number | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [managing, setManaging] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<AccountSort | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [scrolled, setScrolled] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [accountFocus, setAccountFocus] = useState<'sign-in' | 'zotero' | 'agents' | undefined>();
  const [connectOpen, setConnectOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  useDocumentTitle('Server admin');
  /** Not, or not yet, known to be an administrator. */
  const blocked = authEnabled && !admin;

  const loadClients = () => api.adminClients().then((d) => { setClients(d); setClientsFailed(false); }, () => setClientsFailed(true));
  const load = async () => {
    if (authEnabled) loadClients();
    try {
      const [s, u] = await Promise.all([api.adminStats(), api.adminUsers()]);
      setStats(s);
      setUsers(u);
      setLoadedAt(Date.now());
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load server statistics');
    }
  };
  const refresh = async () => {
    const started = Date.now();
    setSpinning(true);
    await load();
    window.setTimeout(() => setSpinning(false), Math.max(0, SPIN_MS - (Date.now() - started)));
  };

  useEffect(() => {
    if (blocked) return;
    load();
    // The online count changes with every socket; keep the numbers live while the page is open.
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authEnabled, admin]);

  // The bar takes its material once anything has scrolled under it.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, [blocked]);

  if (blocked) return rights === 'known' ? <Denied /> : rights === 'failed' ? <Unchecked onRetry={askRights} /> : <div className="page-loading" data-testid="admin-checking" />;

  // Accounts waiting for approval first, the rest as sorted, or oldest first as the server lists them.
  const listed = sortAccounts(filterAccounts(users || [], query), sort);
  const onSort = (key: AccountSortKey) => setSort((s) => (s?.key === key ? { key, desc: !s.desc } : { key, desc: firstDirection(key) }));
  const waitingCount = stats?.users.awaitingApproval ?? 0;
  const manage = authEnabled ? (u: AdminUserRow) => { setNotice(null); setManaging(u.id); } : null;
  // against the page's minute clock, never ahead of the load itself
  const updated = loadedAt ? `Updated ${timeAgo(new Date(loadedAt).toISOString(), Math.max(tick, loadedAt), { short: true })}` : null;

  const account: AccountActions = {
    accounts: authEnabled,
    user: me,
    // this is the admin page: the menu does not offer it again
    admin: false,
    onAccount: () => setShowAccount(true),
    onConnect: () => setConnectOpen(true),
    onAbout: () => setAboutOpen(true),
    onAdmin: () => {},
    onSignOut: async () => {
      const res = await api.logout();
      if (res.redirect) { window.location.assign(res.redirect); return; }
      setUser(null);
      navigate('/');
    },
  };

  const refreshButton = (
    <button
      type="button"
      className={`${compact ? 'home-tool home-tool--icon' : 'btn btn--ghost btn--icon admin__refresh'}${spinning ? ' is-spinning' : ''}`}
      onClick={refresh}
      aria-label="Refresh"
      aria-busy={spinning || undefined}
      {...tip('Refresh')}
      data-testid="admin-refresh"
    >
      <IconRefresh />
    </button>
  );

  return (
    <div className="shelf-page admin" data-testid="admin-page">
      <a className="skip-link" href="#admin-main">Skip to content</a>
      <div ref={sentinel} className="shelf-page__sentinel" aria-hidden="true" />
      <header className={`home-bar admin-bar${scrolled ? ' is-scrolled' : ''}${compact ? ' home-bar--compact' : ''}`} aria-label="Admin toolbar" data-testid="admin-bar">
        <div className="home-bar__inner">
          {compact ? (
            <>
              <Link to="/" className="home-tool home-tool--icon admin-bar__back" aria-label="Projects" data-testid="admin-back"><IconChevronLeft /></Link>
              <h1 className="admin-bar__title">Server admin</h1>
              {refreshButton}
            </>
          ) : (
            <>
              <Link to="/" className="home-bar__brand" aria-label="Aldine, back to projects"><Wordmark height={18} /></Link>
              <OperatorBadge />
              <span className="home-bar__spacer" />
              <AccountButton {...account} />
            </>
          )}
        </div>
      </header>

      <main className="admin__main" id="admin-main" tabIndex={-1}>
        {!compact && (
          <div className="admin__head">
            <Link to="/" className="admin__back" data-testid="admin-back"><IconChevronLeft aria-hidden="true" />Projects</Link>
            <div className="admin__title-row">
              <h1 className="admin__title">Server admin</h1>
              {refreshButton}
              {updated && <span className="admin__updated" data-testid="admin-updated">{updated}</span>}
            </div>
          </div>
        )}
        {compact && updated && <p className="admin__updated admin__updated--compact" data-testid="admin-updated">{updated}</p>}

        {error && <p className="admin__error" role="alert" data-testid="admin-error">{error}</p>}
        <div role="status" className="admin__live">
          {notice && <p className="admin__notice" data-testid="admin-notice">{notice}</p>}
        </div>

        {stats?.unconfined && stats.typesetsNothing && (
          <p className="admin__error" role="alert" data-testid="admin-typesets-nothing">
            Nothing is typeset on this server: it cannot keep projects apart ({stats.unconfined}), and <code>COMPILE_SANDBOX=require</code> forbids typesetting without that.{' '}
            <a href="https://github.com/trahloff/Aldine/blob/main/docs/SANDBOX.md" target="_blank" rel="noreferrer">What the server needs</a>
          </p>
        )}
        {stats?.unconfined && !stats.typesetsNothing && stats.users.total > 1 && (
          <p className="admin__error" role="alert" data-testid="admin-unconfined">
            Typesetting is not confined on this server, so anyone who can typeset can read every project on it ({stats.unconfined}).{' '}
            <a href="https://github.com/trahloff/Aldine/blob/main/docs/SANDBOX.md" target="_blank" rel="noreferrer">How to switch it on</a>
          </p>
        )}
        {!!stats?.storedKeys?.unreadable && (
          <p className="admin__error" role="alert" data-testid="admin-keys-unreadable">
            This server cannot read {keysText(stats.storedKeys.unreadable)}: <code>ALDINE_SECRETS_KEY</code> is {stats.storedKeys.keySet ? 'not the one they were stored with' : 'not set'}. Set the earlier value and restart, or the people concerned connect again.{' '}
            <a href={KEYS_DOC} target="_blank" rel="noreferrer">About the setting</a>
          </p>
        )}
        {!!stats?.storedKeys?.readable && (
          <p className="admin__check" data-testid="admin-keys-readable">
            {keysText(stats.storedKeys.readable)} {stats.storedKeys.readable === 1 ? 'is' : 'are'} stored readable, also in every backup. Set <code>ALDINE_SECRETS_KEY</code> to encrypt {stats.storedKeys.readable === 1 ? 'it' : 'them'}.{' '}
            <a href={KEYS_DOC} target="_blank" rel="noreferrer">About the setting</a>
          </p>
        )}
        {stats && (
          <>
            <div className="admin__stats" data-testid="admin-stats">
              <dl className="admin__stats-group" aria-label="People">
                <Stat label="Accounts" value={stats.users.total} testId="stat-users-total" />
                <Stat label="Active, last 7 days" value={stats.users.active7d} testId="stat-users-active7d" />
                <Stat label="Active, last 30 days" value={stats.users.active30d} testId="stat-users-active30d" />
                <Stat label="Editing right now" value={stats.users.onlineNow} hint={`${stats.collab.connections} open ${stats.collab.connections === 1 ? 'socket' : 'sockets'}`} testId="stat-users-online" />
              </dl>
              <dl className="admin__stats-group" aria-label="Work">
                <Stat label="Projects" value={stats.projects.total} hint={stats.projects.trashed ? `${stats.projects.trashed} in the trash` : undefined} testId="stat-projects" />
                <Stat label="Open documents" value={stats.collab.documents} testId="stat-docs" />
                <Stat
                  label="Compile time this month"
                  value={minutes(stats.compile.seconds)}
                  hint={`${monthYear(stats.compile.month)} · ${stats.compile.metering ? `${minutes(stats.compile.quotaSeconds)} quota per person` : 'no quota set'}`}
                  testId="stat-compile"
                />
                {stats.storage && (
                  <Stat
                    label="Storage"
                    value={formatMb(stats.storage.bytes)}
                    hint={stats.storage.quotaBytes ? `${formatMb(stats.storage.quotaBytes)} limit per owner` : 'No limit set'}
                    testId="stat-storage"
                  />
                )}
              </dl>
            </div>

            <section className="admin__section" aria-labelledby={accountsId}>
              <div className="admin__section-head">
                <h2 className="admin__heading" id={accountsId}>Accounts</h2>
                {waitingCount > 0 && (
                  <span className="admin-pill admin-pill--waiting" data-testid="stat-users-waiting">
                    <span className="admin__count">{waitingCount}</span>&nbsp;waiting for approval, listed first
                  </span>
                )}
                {(users?.length ?? 0) > 1 && <AccountsFinder query={query} onQuery={setQuery} sort={sort} onSortChoice={setSort} narrow={narrow} />}
              </div>
              {query.trim() && users && (
                <p className="admin-list__meta admin__matches" role="status" data-testid="admin-users-matches">
                  {listed.length
                    ? `${listed.length} of ${users.length} accounts`
                    : `No account matches “${query.trim()}”.`}
                </p>
              )}
              {listed.length > 0 && (narrow
                ? <AccountsList users={listed} now={tick} manage={manage} labelledBy={accountsId} />
                : <AccountsTable users={listed} now={tick} manage={manage} labelledBy={accountsId} sort={sort} onSort={onSort} />)}
            </section>

            <section className="admin__section" aria-labelledby={serverId}>
              <h2 className="admin__heading" id={serverId}>Server</h2>
              <ServerGroup clients={authEnabled ? clients : null} />
            </section>

            {authEnabled && <ClientsSection data={clients} failed={clientsFailed} now={tick} narrow={narrow} reload={loadClients} />}

            <p className="admin__foot">
              Admins: {stats.admins.length ? stats.admins.join(', ') : 'none configured (auth is off, so everyone can see this page)'}.
              Activity is recorded to the nearest few minutes. Project files are never shown here.
            </p>
          </>
        )}
      </main>
      {managing && users && (() => {
        const u = users.find((x) => x.id === managing);
        if (!u) return null;
        return (
          <AdminAccountDialog
            user={u}
            accounts={users}
            meId={me?.id ?? null}
            admins={stats?.admins ?? []}
            sendsEmail={sendsEmail}
            passwordAuth={passwordAuth}
            onChanged={(row) => setUsers((cur) => (cur || []).map((x) => (x.id === row.id ? row : x)))}
            onDeleted={(message) => { setManaging(null); setNotice(message); load(); }}
            onNotice={(message) => { setManaging(null); setNotice(message); }}
            onClose={() => setManaging(null)}
          />
        );
      })()}
      {aboutOpen && <About onClose={() => setAboutOpen(false)} />}
      {connectOpen && <ConnectClaudeModal onClose={() => setConnectOpen(false)} onManage={authEnabled && me ? () => { setAccountFocus('agents'); setShowAccount(true); } : undefined} />}
      {showAccount && me && <AccountSettings user={me} focus={accountFocus} onClose={() => { setShowAccount(false); setAccountFocus(undefined); }} />}
    </div>
  );
}
