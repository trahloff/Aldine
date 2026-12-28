import { useEffect, useRef, useState } from 'react';
import { api, ApiError, type AuthUser, type OAuthProviderInfo } from '../api';

/** The label the server uses when the operator set none (LDAP_LABEL). */
const DEFAULT_LABEL = 'Directory account';
/** "your Example University account", for the middle of a sentence. */
export const directoryAccount = (label: string) => (label === DEFAULT_LABEL ? 'your directory account' : `your ${label} account`);

/** Signing in with the name and password of the institution's directory
 *  (LDAP). The server asks the directory; no password is kept here or there. */
export default function DirectorySignIn({ provider, noteMax, onAuthed, onStart }: {
  provider: OAuthProviderInfo;
  noteMax: number;
  onAuthed(u: AuthUser): void;
  onStart?(): void;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The account waits for an administrator's approval: what happens next, and the token its note is sent with. */
  const [waiting, setWaiting] = useState<{ text: string; noteToken?: string } | null>(null);
  const [note, setNote] = useState('');
  const passwordRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => { nameRef.current?.focus(); }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(''); setWrong(false); setWaiting(null);
    if (!username.trim() || !password) { setError('Enter your username and password'); return; }
    setBusy(true);
    onStart?.();
    try {
      onAuthed((await api.directorySignIn(username.trim(), password)).user);
      return;
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'awaiting-approval') {
        const token = err.body?.noteToken;
        setWaiting({ text: err.message, noteToken: typeof token === 'string' ? token : undefined });
        setPassword('');
      } else {
        setError(err.message);
        if (err instanceof ApiError && err.status === 401) {
          setWrong(true);
          requestAnimationFrame(() => { passwordRef.current?.focus(); passwordRef.current?.select(); });
        }
      }
    }
    setBusy(false);
  };

  const sendNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !waiting?.noteToken || !note.trim()) return;
    setBusy(true); setError('');
    try {
      await api.signupNote(waiting.noteToken, note.trim());
      setWaiting({ text: 'Thanks. The administrators of this server read your note before they approve your account. You can sign in once they have.' });
    } catch (err: any) { setError(err.message); }
    setBusy(false);
  };

  if (waiting) {
    return (
      <div className="login__form">
        <p className="login__info login__info--warn" role="status" data-testid="directory-waiting">{waiting.text}</p>
        {waiting.noteToken && (
          <form onSubmit={sendNote} noValidate aria-label="Note for the administrators">
            <div className="login__field">
              <label className="field__label" htmlFor="directory-note">What will you use Aldine for? <span className="login__optional">(optional)</span></label>
              <textarea id="directory-note" className="input login__note" rows={3} value={note} maxLength={noteMax} aria-describedby="directory-note-hint" data-testid="directory-note" onChange={(e) => setNote(e.target.value)} />
              <p className="login__hint" id="directory-note-hint">For example your research group and institution. The administrators read it before they approve your account.</p>
            </div>
            {error && <p className="login__error" role="alert">{error}</p>}
            <button type="submit" className="btn login__submit" disabled={busy || !note.trim()} data-testid="directory-note-submit">Send note</button>
          </form>
        )}
      </div>
    );
  }

  return (
    <form className="login__form" onSubmit={submit} noValidate aria-label={`Sign in with ${directoryAccount(provider.label)}`} data-testid="directory-form">
      <p className="login__hint login__directory" id="directory-hint">Use the username and password of {directoryAccount(provider.label)}.</p>
      <div className="login__field">
        <label className="field__label" htmlFor="directory-username">{provider.form?.placeholder || 'Username'}</label>
        <input ref={nameRef} id="directory-username" className="input login__input" name="username" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={256} value={username}
          aria-describedby="directory-hint" data-testid="directory-username" onChange={(e) => setUsername(e.target.value)} />
      </div>
      <div className="login__field">
        <label className="field__label" htmlFor="directory-password">Password</label>
        <input ref={passwordRef} id="directory-password" className="input login__input" type="password" name="password" autoComplete="current-password" value={password}
          aria-describedby={error ? 'directory-error' : undefined} aria-invalid={wrong || undefined} data-testid="directory-password" onChange={(e) => setPassword(e.target.value)} />
      </div>
      {error && <p className="login__error" id="directory-error" role="alert" data-testid="directory-error">{error}</p>}
      <button type="submit" className="btn btn--primary login__submit" disabled={busy} aria-busy={busy || undefined} data-testid="directory-submit">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}
