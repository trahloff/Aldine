import InvitationRows, { useMyInvitations } from './InvitationsStrip';
import ForYouRows, { useForYou } from './ForYouStrip';

/** Everything on Home that waits on a decision: invitations to answer, then review threads assigned to or
 *  mentioning the account. One group, so the shelf does not move down twice. */
export default function NeedsAttention({ refresh, onAccepted }: { /** Bumped to fetch both lists again. */ refresh: number; onAccepted(): void }) {
  const invitations = useMyInvitations(refresh);
  const forYou = useForYou(refresh);
  if (!invitations.items.length && !forYou.length) return null;
  return (
    <section className="attention" aria-labelledby="attention-title" data-testid="home-attention">
      <h2 id="attention-title" className="attention__title">Needs your attention</h2>
      <div className="attention__group">
        {invitations.items.length > 0 && <InvitationRows {...invitations} onAccepted={onAccepted} />}
        {forYou.length > 0 && <ForYouRows items={forYou} />}
      </div>
    </section>
  );
}
