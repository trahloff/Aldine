import { useEffect, useRef, useState } from 'react';
import Modal from './Modal';
import { imagePathProblem } from '../editor/pasteImage';

interface Props {
  /** The pasted image, shown small so the person sees what they are saving. */
  image: Blob;
  /** The name the dialog proposes, e.g. figures/pasted-20261129-213005.png. */
  defaultPath: string;
  /** The project's folders, offered as the name is typed. */
  folders: string[];
  /** Saves the image under `path` and inserts it; resolves to why it could not, or null. */
  onInsert(path: string, figure: boolean): Promise<string | null>;
  onClose(): void;
}

export default function PasteImageDialog({ image, defaultPath, folders, onInsert, onClose }: Props) {
  const [path, setPath] = useState(defaultPath);
  const [figure, setFigure] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const pathRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const url = URL.createObjectURL(image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const base = path.slice(path.lastIndexOf('/') + 1);
  const suggestions = folders.map((f) => `${f}/${base}`);

  const submit = async () => {
    const problem = imagePathProblem(path);
    if (problem) { setError(problem); pathRef.current?.focus(); return; }
    setBusy(true);
    setError(null);
    const failed = await onInsert(path.trim(), figure);
    setBusy(false);
    if (failed) { setError(failed); pathRef.current?.focus(); }
  };

  return (
    <Modal onClose={() => { if (!busy) onClose(); }} label="Insert pasted image" testId="paste-image-dialog" initialFocus={pathRef}>
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <h2>Insert pasted image</h2>
        <p className="modal__sub">The image is saved in the project and placed at the cursor.</p>
        {preview && <img className="paste-image__preview" src={preview} alt="The pasted image" data-testid="paste-image-preview" />}
        <label className="paste-image__label" htmlFor="paste-image-path">File name</label>
        <input
          id="paste-image-path"
          ref={pathRef}
          className="input"
          value={path}
          onChange={(e) => { setPath(e.target.value); setError(null); }}
          list="paste-image-folders"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'paste-image-error' : undefined}
          disabled={busy}
          data-testid="paste-image-path"
        />
        <datalist id="paste-image-folders">
          {suggestions.map((s) => <option key={s} value={s} />)}
        </datalist>
        {error && <p className="field__error paste-image__error" id="paste-image-error" role="alert" data-testid="paste-image-error">{error}</p>}
        <label className="paste-image__check">
          <input type="checkbox" checked={figure} onChange={(e) => setFigure(e.target.checked)} disabled={busy} data-testid="paste-image-figure" />
          Wrap in a figure environment, with a caption and a label
        </label>
        <div className="modal__row">
          <button type="button" className="btn" onClick={onClose} disabled={busy} data-testid="paste-image-cancel">Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={busy} data-testid="paste-image-insert">{busy ? 'Saving…' : 'Save and insert'}</button>
        </div>
      </form>
    </Modal>
  );
}
