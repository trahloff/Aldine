import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError, type GuestInfo, type ShareRole } from '../api';
import Wordmark from './Wordmark';
import { useDocumentTitle } from '../util/documentTitle';
import { forgetShareLink } from '../util/shareLink';

/** What a guest may do, by the link's role. */
const GUEST_CAN: Record<ShareRole, string> = {
  edit: 'You can edit it and comment on it.',
  review: 'You can read it, comment on it and suggest changes.',
  view: 'You can read it.',
};

/** What the sign-in form says about the project a share link opens. */
export interface LinkOffer { project: string; can: string }

/**
 * In place of the sign-in form on a project page opened with a share link
 * `token`: a link that admits guests offers to join under a name, with
 * signing in as the other way; any other link shows `signIn` straight away,
 * told what the link opens. One that no longer works says so before anyone
 * signs up for it.
 */
export default function GuestJoin({ projectId, token, signIn, onJoined }: { projectId: string; token: string; signIn(link?: LinkOffer): ReactNode; onJoined(guest: GuestInfo): void }) {
  const [offer, setOffer] = useState<{ project: string; role: ShareRole; guests: boolean; label?: string } | null | undefined>(undefined);
  const [problem, setProblem] = useState('');
  const [wantsSignIn, setWantsSignIn] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useDocumentTitle(offer ? `Join “${offer.project}”` : problem ? 'Share link' : 'Sign in');

  useEffect(() => {
    let live = true;
    api.peekShareLink(projectId, token).then(
      (r) => { if (!live) return; setOffer(r); if (r.label) setName(r.label); },
      (err: unknown) => {
        if (!live) return;
        if (err instanceof ApiError && (err.status === 404 || err.status === 410) && err.code) setProblem(err.message);
        setOffer(null);
      },
    );
    return () => { live = false; };
  }, [projectId, token]);

  if (offer === undefined) return <div style={{ height: '100%' }} />;
  if (problem && !wantsSignIn) {
    return (
      <main className="login">
        <div className="login__card consent" data-testid="share-link-problem">
          <h1 className="home__brand"><Wordmark height={21} /></h1>
          <h2 className="consent__title invite__title">This share link does not open the project</h2>
          <p className="consent__hint" data-testid="share-link-problem-text">{problem}</p>
          <p className="consent__hint">If you have worked on the project before, sign in to open it.</p>
          <div className="consent__actions invite__actions">
            <button type="button" className="btn" onClick={() => setWantsSignIn(true)} data-testid="share-link-sign-in">Sign in</button>
          </div>
        </div>
      </main>
    );
  }
  if (!offer) return <>{signIn()}</>;
  if (!offer.guests || wantsSignIn) return <>{signIn({ project: offer.project, can: GUEST_CAN[offer.role] })}</>;

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!name.trim()) { setError('Enter the name the others see you by.'); return; }
    setBusy(true);
    setError('');
    try {
      const r = await api.joinAsGuest(projectId, token, name.trim());
      forgetShareLink(projectId);
      onJoined(r.guest);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429 && err.code !== 'name') forgetShareLink(projectId);
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <div className="login__card consent" data-testid="guest-join">
        <h1 className="home__brand"><Wordmark height={21} /></h1>
        <h2 className="consent__title invite__title">You’re invited to “{offer.project}”</h2>
        <p className="consent__hint">{GUEST_CAN[offer.role]} No account needed: enter your name and join. The others see it next to what you write.</p>
        <form onSubmit={join}>
          <label className="modal__sub" htmlFor="guest-name" style={{ display: 'block', margin: '0 0 4px' }}>Your name</label>
          <input id="guest-name" className="input guest-join__name" value={name} maxLength={60} autoFocus autoComplete="name" onChange={(e) => setName(e.target.value)} data-testid="guest-name" />
          {error && <p className="login__error" role="alert" data-testid="guest-join-error">{error}</p>}
          <div className="consent__actions invite__actions">
            <button type="button" className="btn" onClick={() => setWantsSignIn(true)} data-testid="guest-sign-in">Sign in instead</button>
            <button type="submit" className="btn btn--primary" disabled={busy} data-testid="guest-join-submit">{busy ? 'Joining…' : 'Join as guest'}</button>
          </div>
        </form>
      </div>
    </main>
  );
}
