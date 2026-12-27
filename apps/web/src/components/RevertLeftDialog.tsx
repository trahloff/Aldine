import type { LeftPlace } from '../api';
import { isWholeFile, whyLeft, type RevertLeft } from '../util/revertLeft';
import Modal from './Modal';

/** The places a revert left as they are, each with why and a way to it. `onUndo`: takes the revert itself back. */
export default function RevertLeftDialog({ left, onJump, onUndo, onClose }: { left: RevertLeft; onJump(p: LeftPlace): void; onUndo?: () => void; onClose(): void }) {
  return (
    <Modal onClose={onClose} label={left.title} size="m" testId="revert-left" initialFocus="panel">
      <h2 data-testid="revert-left-title">{left.title}</h2>
      <p className="modal__sub">{left.body}</p>
      <ul className="since__comments">
        {left.places.map((p, i) => {
          const row = <>
            <span className="since__meta">{p.file}{isWholeFile(p) ? '' : `, line ${p.line}`}</span>
            {p.text && <span className="since__quote">{p.text}</span>}
            <span className="since__meta">{whyLeft(p)}</span>
          </>;
          return (
            <li key={i}>
              {p.why === 'file-gone'
                ? <div className="since__comment since__comment--still" data-testid="revert-left-place">{row}</div>
                : <button className="since__comment" onClick={() => onJump(p)} data-testid="revert-left-place">{row}</button>}
            </li>
          );
        })}
      </ul>
      <div className="modal__row">
        {onUndo && <button className="btn" onClick={onUndo} data-testid="revert-left-undo">Undo the revert</button>}
        <button className="btn btn--primary" onClick={onClose} data-testid="revert-left-close">Close</button>
      </div>
    </Modal>
  );
}
