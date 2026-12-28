import type { LeftPlace } from '../api';
import { isWholeFile, opens, shownText, whyLeft, type RevertLeft } from '../util/revertLeft';
import Modal from './Modal';

/** The places a revert left as they are, each with why and a way to it. `action`: takes the revert itself back, or tries again. */
export default function RevertLeftDialog({ left, onJump, action, busy, fallbackFocus, onClose }: { left: RevertLeft; onJump(p: LeftPlace): void; action?: { label: string; run: () => void }; /** What a revert that runs is doing. */ busy: string | null; fallbackFocus?: () => HTMLElement | null; onClose(): void }) {
  return (
    <Modal onClose={onClose} label={left.title} size="m" testId="revert-left" initialFocus="panel" fallbackFocus={fallbackFocus}>
      <h2 data-testid="revert-left-title">{left.title}</h2>
      <p className="modal__sub">{left.body}</p>
      <ul className="since__comments">
        {left.places.map((p, i) => {
          const row = <>
            <span className="since__meta">{p.file}{isWholeFile(p) || p.missing ? '' : `, line ${p.line}`}</span>
            {p.text && <span className="since__quote">{shownText(p)}</span>}
            <span className="since__meta">{whyLeft(p, left)}</span>
          </>;
          return (
            <li key={i}>
              {opens(p)
                ? <button className="since__comment" onClick={() => onJump(p)} data-testid="revert-left-place">{row}</button>
                : <div className="since__comment since__comment--still" data-testid="revert-left-place">{row}</div>}
            </li>
          );
        })}
      </ul>
      <div className="modal__row">
        {action && <button className="btn" onClick={() => { if (!busy) action.run(); }} aria-disabled={!!busy} data-testid="revert-left-undo">{busy ?? action.label}</button>}
        <button className="btn btn--primary" onClick={onClose} data-testid="revert-left-close">Close</button>
      </div>
    </Modal>
  );
}
