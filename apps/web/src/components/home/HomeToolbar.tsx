import { forwardRef, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import type { AuthUser, RemoteInfo, RemoteProviderId } from '../../api';
import { MenuButton, type MenuEntry } from '../Menu';
import { AvatarFace } from '../AvatarFace';
import { OperatorBadge } from '../Operator';
import { INSTANCE, legalLinks, supportHref } from '../../instance';
import { IconChevronDown, IconCommand, IconEllipsis, IconFile, IconGear, IconHelp, IconInfo, IconMonitor, IconPlus, IconSearch, IconShield, IconSignOut, IconSpark, IconX } from '../Icons';
import Wordmark from '../Wordmark';
import { REMOTES } from '../../remotes';
import { appearanceMenuItems } from '../Appearance';
import { useAppearance } from '../../theme';
import { chordFor, useShortcutLabel } from '../../util/shortcuts';
import { tip } from '../Tooltip';
import { initials } from '../../util/homeList';

export interface StartActions {
  remotes: RemoteInfo[];
  /** The account each connected host is signed in as. */
  logins: Partial<Record<RemoteProviderId, string>>;
  onNew(): void;
  onImportZip(): void;
  onClone(id: RemoteProviderId): void;
}

export interface AccountActions {
  accounts: boolean;
  user: AuthUser | null;
  admin: boolean;
  onAccount(): void;
  onConnect(): void;
  onAbout(): void;
  onAdmin(): void;
  onSignOut(): void;
  /** Starts the onboarding tour; absent when the instance has it off. */
  onTour?(): void;
}

/** The ways to start a project besides a template: the split button's menu and the phone's + sheet. */
export function startItems(a: StartActions): MenuEntry[] {
  return [
    { id: 'import-zip', label: 'Import a ZIP…', shortcut: 'from Overleaf', icon: <IconFile />, onSelect: a.onImportZip, testId: 'import-zip' },
    ...a.remotes.map((r): MenuEntry => ({
      id: `new-from-${r.id}`,
      label: `Clone from ${r.label}…`,
      shortcut: a.logins[r.id],
      icon: REMOTES[r.id]?.icon,
      onSelect: () => a.onClone(r.id),
      testId: `new-from-${r.id}`,
    })),
    { kind: 'separator' },
    { kind: 'hint', label: 'Or drop .zip files anywhere on this page', testId: 'drop-hint' },
  ];
}

const helpItem = (): MenuEntry[] => (INSTANCE?.support ? [{ id: 'help', label: 'Get help…', icon: <IconHelp />, onSelect: openSupport, testId: 'get-help' }] : []);
/** The operator's privacy policy, legal notice and terms, each in a new tab. */
const legalItems = (): MenuEntry[] => legalLinks(INSTANCE).map((l) => ({
  id: `legal-${l.id}`,
  label: l.label,
  onSelect: () => { window.open(l.href, '_blank', 'noopener,noreferrer'); },
  testId: `menu-legal-${l.id}`,
}));

const tourItem = (a: AccountActions): MenuEntry[] => (a.onTour ? [{ id: 'tour', label: 'Show the tour', icon: <IconHelp />, onSelect: a.onTour, testId: 'menu-tour' }] : []);

function accountItems(a: AccountActions, appearance: ReturnType<typeof useAppearance>): MenuEntry[] {
  const appearanceSub: MenuEntry = { kind: 'submenu', id: 'appearance', label: 'Appearance', icon: <IconMonitor />, items: appearanceMenuItems(appearance), testId: 'appearance' };
  if (!a.accounts || !a.user) {
    return [
      appearanceSub,
      { id: 'connect', label: 'Connect Claude or ChatGPT…', icon: <IconSpark />, onSelect: a.onConnect, testId: 'open-connect-claude' },
      { kind: 'separator' },
      ...helpItem(),
      ...tourItem(a),
      { id: 'about', label: 'About & source', icon: <IconInfo />, onSelect: a.onAbout, testId: 'open-about' },
      ...legalItems(),
    ];
  }
  return [
    { kind: 'header', title: a.user.name, detail: a.user.email ?? (a.user.orcid ? `ORCID ${a.user.orcid}` : null), testId: 'account-header' },
    { kind: 'separator' },
    { id: 'account', label: 'Account settings…', icon: <IconGear />, onSelect: a.onAccount, testId: 'user-name' },
    appearanceSub,
    { id: 'connect', label: 'Connect Claude or ChatGPT…', icon: <IconSpark />, onSelect: a.onConnect, testId: 'open-connect-claude' },
    ...(a.admin ? [{ id: 'admin', label: 'Server admin', icon: <IconShield />, onSelect: a.onAdmin, testId: 'admin-link' } as MenuEntry] : []),
    { kind: 'separator' },
    ...helpItem(),
    ...tourItem(a),
    { id: 'about', label: 'About & source', icon: <IconInfo />, onSelect: a.onAbout, testId: 'open-about' },
    ...legalItems(),
    { id: 'sign-out', label: 'Sign out', icon: <IconSignOut />, onSelect: a.onSignOut, testId: 'logout' },
  ];
}

/** The operator's support contact (ALDINE_SUPPORT): a new mail, or its help page in a new tab. */
function openSupport() {
  const s = INSTANCE?.support;
  if (!s) return;
  if (s.kind === 'email') window.location.href = supportHref(s);
  else window.open(s.value, '_blank', 'noopener,noreferrer');
}

/** The avatar with the account menu, or "…" with the same minus the account when there are no accounts. */
export function AccountButton(a: AccountActions) {
  const appearance = useAppearance();
  const items = () => accountItems(a, appearance);
  if (a.accounts && a.user) {
    return (
      <MenuButton items={items} label="Account" ariaLabel={`Account: ${a.user.name}`} tip={a.user.name} className="home-avatar" testId="account-menu" menuTestId="account-menu-list" placement="bottom-end">
        <span className="home-avatar__face" aria-hidden="true">
          <AvatarFace avatar={a.user.avatar ? `${a.user.id}/${a.user.avatar}` : undefined}>{initials(a.user.name)}</AvatarFace>
        </span>
      </MenuButton>
    );
  }
  return (
    <MenuButton items={items} label="More" ariaLabel="More" tip="More" className="home-tool home-tool--icon" testId="home-more" menuTestId="home-more-list" placement="bottom-end">
      <IconEllipsis />
    </MenuButton>
  );
}

interface SearchProps {
  value: string;
  onChange(v: string): void;
  /** Arrow Down from the field moves into the results. */
  onExit?(): void;
}

/** Filters the shelf in place as you type; "/" anywhere on the page focuses it. */
export const HomeSearch = forwardRef<HTMLInputElement, SearchProps>(function HomeSearch({ value, onChange, onExit }, ref) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (value) onChange('');
      else e.currentTarget.blur();
    } else if (e.key === 'ArrowDown' && onExit) {
      e.preventDefault();
      onExit();
    }
  };
  return (
    <div className="search-field home-search" role="search">
      <IconSearch aria-hidden="true" />
      <label htmlFor="home-search" className="visually-hidden">Search projects</label>
      <input
        ref={ref}
        id="home-search"
        className="home-search__input"
        type="search"
        placeholder="Search projects"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="search"
        aria-keyshortcuts="/"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        data-testid="home-search"
      />
      {value ? (
        <button type="button" className="home-search__clear" aria-label="Clear the search" onClick={() => onChange('')} data-testid="home-search-clear"><IconX /></button>
      ) : (
        // the field's own key; a click on it lands in the field
        <label htmlFor="home-search" className="home-search__key" aria-hidden="true"><kbd className="kbd">/</kbd></label>
      )}
    </div>
  );
});

/** The command palette's door on the project list, beside New project. */
function PaletteButton({ onOpen }: { onOpen(): void }) {
  // re-renders when the shortcut changes in settings
  useShortcutLabel('palette');
  return (
    <button
      type="button"
      className="home-tool home-tool--icon"
      onClick={onOpen}
      aria-label="Commands"
      aria-haspopup="dialog"
      {...tip('Commands', chordFor('palette'))}
      data-testid="palette-open"
    >
      <IconCommand />
    </button>
  );
}

interface ToolbarProps {
  compact: boolean;
  scrolled: boolean;
  /** The page's large title has scrolled under the bar. */
  titleInBar?: boolean;
  start: StartActions;
  account: AccountActions;
  /** `keyboard`: opened with a key, so focus goes onto its first row. */
  onOpenAddSheet(keyboard: boolean): void;
  onOpenPalette(): void;
  search: React.ReactNode;
}

/** Wordmark, search, New project and the account: the one bar of the project list. */
export default function HomeToolbar({ compact, scrolled, titleInBar, start, account, onOpenAddSheet, onOpenPalette, search }: ToolbarProps) {
  return (
    <header className={`home-bar${scrolled ? ' is-scrolled' : ''}${compact ? ' home-bar--compact' : ''}`} aria-label="Projects toolbar" data-testid="home-bar">
      <div className="home-bar__inner">
        <Link to="/" className="home-bar__brand"><Wordmark height={compact ? 17 : 18} /></Link>
        <OperatorBadge compact={compact} />
        {compact && <span className={`home-bar__title${titleInBar ? ' is-shown' : ''}`} aria-hidden="true">Projects</span>}
        {!compact && search}
        <span className="home-bar__spacer" />
        {!compact && <PaletteButton onOpen={onOpenPalette} />}
        {!compact && (
          <div className="split" role="group" aria-label="New project">
            <button type="button" className="split__main" onClick={start.onNew} data-testid="new-project">
              <IconPlus aria-hidden="true" />
              New project
            </button>
            <MenuButton
              items={() => startItems(start)}
              live
              label="More ways to start a project"
              ariaLabel="More ways to start a project"
              tip="More ways to start a project"
              className="split__more"
              testId="new-menu"
              menuTestId="new-menu-list"
              placement="bottom-end"
            >
              <IconChevronDown />
            </MenuButton>
          </div>
        )}
        <AccountButton {...account} />
        {compact && (
          <button type="button" className="home-tool home-tool--icon home-tool--add" onClick={(e) => onOpenAddSheet(e.detail === 0)} aria-label="New project" aria-haspopup="dialog" data-testid="home-add">
            <IconPlus />
          </button>
        )}
      </div>
    </header>
  );
}
