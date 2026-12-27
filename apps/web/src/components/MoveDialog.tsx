import { useId, useRef, useState } from 'react';
import Modal from './Modal';

/** Picks the folder a file or folder moves to. `onMove` resolves true once it
 *  has moved, else the sentence saying why not, which stays under the list. */
export default function MoveDialog({ path, folders, onMove, onClose, fallbackFocus }: { path: string; folders: string[]; onMove(dir: string): Promise<true | string>; onClose(): void; fallbackFocus?: () => HTMLElement | null }) {
  const [picked, setPicked] = useState(folders[0] ?? null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const name = useId();
  const at = path.lastIndexOf('/');
  const title = `Move ${path.slice(at + 1)}`;
  const submit = async () => {
    if (picked === null || busy.current) return;
    busy.current = true;
    const done = await onMove(picked);
    busy.current = false;
    if (done !== true) setError(done);
  };
  return (
    <Modal onClose={onClose} label={title} size="s" className="modal--field" testId="move-dialog" fallbackFocus={fallbackFocus}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h2>{title}</h2>
        <p className="modal__sub">It is in {at < 0 ? 'the top level' : path.slice(0, at)} now.</p>
        {folders.length === 0
          ? <p className="modal__sub" data-testid="move-none">This project has no other folder. Make one with New folder first.</p>
          : (
            <div className="move__list" role="radiogroup" aria-label="Folder to move to">
              {folders.map((dir) => (
                <label key={dir} className="move__row">
                  <input type="radio" name={name} checked={picked === dir} onChange={() => { setPicked(dir); setError(null); }} data-testid={`move-to-${dir}`} />
                  <span className="move__name">{dir || 'Top level'}</span>
                </label>
              ))}
            </div>
          )}
        {error && <p className="move__error" role="alert" data-testid="move-error">{error}</p>}
        <div className="modal__row">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          {folders.length > 0 && <button type="submit" className="btn btn--primary" data-testid="move-confirm">Move</button>}
        </div>
      </form>
    </Modal>
  );
}
