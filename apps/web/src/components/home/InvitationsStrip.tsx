import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../api';
import { useAuth } from '../Auth';
import { useDialogs } from '../Dialogs';
import { useToast } from '../Toast';
import type { MyInvitation } from '../../util/invites';
import { Initial } from './Initial';

/** Invitations to the signed-in account's confirmed address or ORCID iD.
 *  This is where an invitation reaches its person when the server sends no
 *  email: signing in with the invited address is enough. */
export function useMyInvitations(refresh: number) {
  const { user } = useAuth();
  const [items, setItems] = useState<MyInvitation[]>([]);
  useEffect(() => {
    if (!user) { setItems([]); return; }
    let cancelled = false;
    api.myInvitations().then((list) => { if (!cancelled) setItems(list); }).catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [user?.id, user?.emailPending, refresh]);
  // Answered, withdrawn or expired elsewhere: the list says what is left.
  const reload = useCallback(() => { api.myInvitations().then(setItems).catch(() => {}); }, []);
  const drop = useCallback((id: string) => setItems((cur) => cur.filter((i) => i.id !== id)), []);
  return { items, reload, drop };
}

/** The invitations' rows in Needs your attention, answered in place. */
export default function InvitationRows({ items, drop, reload, onAccepted }: ReturnType<typeof useMyInvitations> & { onAccepted(): void }) {
  const navigate = useNavigate();
  const dialogs = useDialogs();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const accept = async (inv: MyInvitation) => {
    setBusy(inv.id);
    try {
      const r = await api.acceptInvitation(inv.id);
      drop(inv.id);
      onAccepted();
      toast(`You joined “${inv.project.name}”`, 'ok', { label: 'Open', testId: 'home-invitation-open', onClick: () => navigate(`/p/${r.projectId}`) });
    } catch (err: any) {
      toast(err.message, 'error');
      reload();
    }
    setBusy(null);
  };
  const decline = async (inv: MyInvitation) => {
    const owner = inv.ownerName || 'The owner';
    if (!(await dialogs.confirm({ title: `Decline the invitation to “${inv.project.name}”?`, body: `You can’t accept it afterwards. ${owner} can invite you again.`, confirmLabel: 'Decline', danger: true }))) return;
    setBusy(inv.id);
    try {
      await api.declineInvitation(inv.id);
      drop(inv.id);
      toast(`Declined the invitation to “${inv.project.name}”`, 'ok');
    } catch (err: any) {
      toast(err.message, 'error');
      reload();
    }
    setBusy(null);
  };

  return (
    <ul role="list" className="attention__list" aria-label={items.length === 1 ? 'Invitation' : `Invitations (${items.length})`} data-testid="home-invitations">
      {items.map((inv) => (
        <li key={inv.id} className="attention__row attention__row--invite" data-testid="home-invitation" data-project={inv.project.id}>
          <Initial name={inv.ownerName || 'Someone'} />
          <span className="attention__main">
            <strong className="attention__who">{inv.ownerName || 'Someone'}</strong> invited you to <strong className="attention__project">{inv.project.name}</strong>
          </span>
          <span className="attention__actions">
            <button className="btn" onClick={() => decline(inv)} disabled={busy === inv.id} data-testid="home-invitation-decline">Decline</button>
            <button className="btn btn--tinted" onClick={() => accept(inv)} disabled={busy === inv.id} data-testid="home-invitation-accept">Accept</button>
          </span>
        </li>
      ))}
    </ul>
  );
}
