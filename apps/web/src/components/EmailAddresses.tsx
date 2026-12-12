import { useEffect, useRef, useState } from 'react';
import { api, ApiError, AuthUser, EmailAddress } from '../api';
import { useAuth } from './Auth';
import { useToast } from './Toast';
import { SettingsGroup, SettingsRow } from './SettingsGroup';
import LoadError from './LoadError';

/**
 * Account settings, Email addresses: the primary address and further ones.
 * A further address counts once the link mailed to it is followed; until
 * then it is listed as waiting, with a new link and Remove. Adding one asks
 * for the password when the session is older than ten minutes (the server
 * answers `reauth-required`). An account created by single sign-on keeps the
 * primary address its provider gave it.
 */
export default function EmailAddresses({ user }: { user: AuthUser }) {
  const { setUser, sendsEmail, passwordAuth } = useAuth();
  const toast = useToast();
  const [list, setList] = useState<EmailAddress[] | null>(null);
  const [max, setMax] = useState(0);
  const [failed, setFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [askPassword, setAskPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const load = () => api.emailAddresses().then((r) => { setList(r.addresses); setMax(r.max); setFailed(false); }, () => setFailed(true));
  useEffect(() => { load(); }, [user.email, user.emails?.join(',')]);
  useEffect(() => { if (adding) inputRef.current?.focus(); }, [adding]);
  useEffect(() => { if (askPassword) passwordRef.current?.focus(); }, [askPassword]);

  const close = () => { setAdding(false); setTyped(''); setPassword(''); setAskPassword(false); setError(''); };
  const linkSent = (address: string, sent: boolean | undefined) => (sent
    ? `We sent a link to ${address}. Open it to confirm the address.`
    : `This server sends no email: ask its administrator for the link that confirms ${address}.`);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !typed.trim()) return;
    setBusy('add');
    setError('');
    try {
      const r = await api.addEmailAddress(typed.trim(), askPassword ? password : undefined);
      setList(r.addresses);
      setMax(r.max);
      toast(linkSent(r.added, r.sent), 'ok');
      close();
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'reauth-required') {
        // A single sign-on account has no password here: the message says to sign in again.
        if (!user.provider && !askPassword) setAskPassword(true);
        else setError(err.message);
      } else {
        setError(err.message);
      }
    }
    setBusy(null);
  };
  const resend = async (a: EmailAddress) => {
    setBusy(`resend:${a.email}`);
    try {
      const r = await api.resendEmailAddress(a.email);
      if (r.confirmed) { toast(`${a.email} is confirmed already`, 'ok'); await load(); }
      else toast(linkSent(a.email, r.sent), 'ok');
    } catch (err: any) { toast(err.message, 'error'); }
    setBusy(null);
  };
  const makePrimary = async (a: EmailAddress) => {
    setBusy(`primary:${a.email}`);
    try {
      const r = await api.makePrimaryEmailAddress(a.email);
      setList(r.addresses);
      setUser(r.user);
      toast(`${a.email} is your primary address. Aldine sends your mail there now.`, 'ok');
    } catch (err: any) { toast(err.message, 'error'); }
    setBusy(null);
  };
  const remove = async (a: EmailAddress) => {
    setBusy(`remove:${a.email}`);
    try {
      const r = await api.removeEmailAddress(a.email);
      setList(r.addresses);
      setUser(r.user);
      toast(a.confirmed ? `Removed ${a.email}. It no longer signs in, and projects shared with it are no longer yours.` : `Removed ${a.email}`, 'ok');
    } catch (err: any) { toast(err.message, 'error'); }
    setBusy(null);
  };

  const further = list?.filter((a) => !a.primary) ?? [];
  const primaryPending = !!user.emailPending;
  // Single-sign-on-only servers refuse further addresses (see the server's addAddress).
  const canAdd = passwordAuth && !!list && !primaryPending && further.length < max;
  const slug = (email: string) => email.replace(/[^a-z0-9]+/gi, '-');
  const hintOf = (a: EmailAddress) => (a.primary
    ? (a.confirmed ? 'Primary: Aldine sends your mail here' : 'Primary, waiting for confirmation')
    : (a.confirmed ? 'Confirmed' : 'Waiting for confirmation'));

  const form = (
    <form className="settings-form" noValidate onSubmit={add} aria-label="Add an email address" data-testid="account-email-add-form">
      <label className="settings-form__label" htmlFor="account-email-new">Email address</label>
      <input id="account-email-new" ref={inputRef} className="input" type="email" autoComplete="email" maxLength={254} value={typed}
        aria-describedby="account-email-new-hint" aria-invalid={error && !askPassword ? true : undefined}
        data-testid="account-email-new" onChange={(e) => { setTyped(e.target.value); setError(''); }} />
      {askPassword && (
        <>
          <label className="settings-form__label" htmlFor="account-email-password">Your password</label>
          <input id="account-email-password" ref={passwordRef} className="input" type="password" autoComplete="current-password" value={password}
            data-testid="account-email-password" onChange={(e) => { setPassword(e.target.value); setError(''); }} />
        </>
      )}
      {error
        ? <p className="settings-form__error" id="account-email-new-hint" role="alert" data-testid="account-email-add-error">{error}</p>
        : <p className="settings-form__hint" id="account-email-new-hint">
          {askPassword ? 'You signed in more than 10 minutes ago, so confirm it is you.' : 'We send a link to it. It counts once you open the link.'}
        </p>}
      <span className="settings-form__actions">
        <button type="button" className="btn" onClick={close} data-testid="account-email-add-cancel">Cancel</button>
        <button type="submit" className="btn btn--primary" disabled={!typed.trim() || (askPassword && !password) || busy === 'add'} aria-busy={busy === 'add' || undefined} data-testid="account-email-add-submit">
          {busy === 'add' ? 'Adding…' : 'Add address'}
        </button>
      </span>
    </form>
  );

  return (
    <SettingsGroup
      title="Email addresses"
      testId="account-emails"
      footer={primaryPending
        ? `Confirm ${user.email} first, then you can add further addresses.`
        : `People who share a project with any confirmed address share it with you, and each one signs in with your password. ${sendsEmail ? '' : 'This server sends no email, so its administrator passes confirmation links on. '}`.trim()}
    >
      {failed && <div className="settings-group__block"><LoadError text="Couldn’t load your email addresses." onRetry={load} testId="account-emails-error" /></div>}
      {list?.map((a) => (
        <SettingsRow key={a.email} label={<span className="settings-row__value" data-testid="account-email-address">{a.email}</span>} hint={hintOf(a)} long testId={`account-email-${slug(a.email)}`}>
          {!a.primary && !a.confirmed && (
            <button type="button" className="btn" onClick={() => resend(a)} disabled={busy === `resend:${a.email}`} aria-label={`Send a new link to ${a.email}`} data-testid="account-email-resend">
              {sendsEmail ? 'Send a new link' : 'Request a new link'}
            </button>
          )}
          {!a.primary && a.confirmed && !user.provider && (
            <button type="button" className="btn" onClick={() => makePrimary(a)} disabled={busy === `primary:${a.email}`} aria-label={`Make ${a.email} your primary address`} data-testid="account-email-make-primary">Make primary</button>
          )}
          {!a.primary && (
            <button type="button" className="btn" onClick={() => remove(a)} disabled={busy === `remove:${a.email}`} aria-label={`Remove ${a.email}`} data-testid="account-email-remove">Remove</button>
          )}
        </SettingsRow>
      ))}
      {canAdd && (
        <SettingsRow label="Add an address" hint="Another address people know you by" below={adding ? form : undefined} testId="account-email-add-row">
          {!adding && <button type="button" className="btn" onClick={() => setAdding(true)} data-testid="account-email-add">Add address…</button>}
        </SettingsRow>
      )}
    </SettingsGroup>
  );
}
