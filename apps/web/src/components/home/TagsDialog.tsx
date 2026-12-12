import { useRef, useState, type KeyboardEvent } from 'react';
import Modal from '../Modal';
import { IconX } from '../Icons';
import { addTag, cleanTag, TAG_MAX_LENGTH, tagSuggestions } from '../../util/homeList';

interface Props {
  name: string;
  tags: string[];
  /** The person's tags on all their projects, offered as they type. */
  known: string[];
  /** Resolves once stored; a rejection keeps the dialog open with its message. */
  onSave(tags: string[]): Promise<void>;
  onClose(): void;
}

/** The person's own tags on one project: add from what they type or from their other tags, remove with ×. */
export default function TagsDialog({ name, tags: initial, known, onSave, onClose }: Props) {
  const [tags, setTags] = useState(initial);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const suggestions = tagSuggestions(known, tags, text);

  /** The tags with `raw` added, or null when it cannot be (the reason is shown under the field). */
  const add = (raw: string): string[] | null => {
    const r = addTag(tags, raw, known);
    if ('error' in r) { setError(r.error); return null; }
    setTags(r.tags);
    setText('');
    setError(null);
    return r.tags;
  };
  const remove = (tag: string) => {
    setTags((cur) => cur.filter((t) => t !== tag));
    setError(null);
    input.current?.focus();
  };

  const save = async () => {
    const next = cleanTag(text) ? add(text) : tags;
    if (!next) return;
    setSaving(true);
    try {
      await onSave(next);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if ((e.key === 'Enter' || e.key === ',') && cleanTag(text)) {
      e.preventDefault();
      add(text);
    } else if (e.key === 'Backspace' && !text && tags.length) {
      e.preventDefault();
      setTags(tags.slice(0, -1));
    }
  };

  return (
    <Modal onClose={onClose} label={`Tags for ${name}`} size="s" testId="tags-dialog">
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <h2>Edit tags</h2>
        <p className="modal__sub">Tags for “{name}”. Only you see them.</p>
        <div className="tags-field" onClick={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
          {tags.map((t) => (
            <span key={t} className="tag-pill" data-testid="tags-dialog-tag">
              <span className="tag-pill__text">{t}</span>
              <button type="button" className="tag-pill__remove" aria-label={`Remove tag ${t}`} onClick={() => remove(t)} data-testid={`tags-remove-${t}`}>
                <IconX size="s" />
              </button>
            </span>
          ))}
          <input
            ref={input}
            className="tags-field__input"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(null); }}
            onKeyDown={onKeyDown}
            placeholder={tags.length ? 'Add another tag' : 'Add a tag'}
            aria-label="Add a tag"
            aria-describedby="tags-dialog-hint"
            maxLength={TAG_MAX_LENGTH * 2}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            data-testid="tags-input"
          />
        </div>
        <p id="tags-dialog-hint" className={`tags-hint${error ? ' tags-hint--error' : ''}`} role={error ? 'alert' : undefined} data-testid="tags-hint">
          {error ?? 'Press Enter to add a tag.'}
        </p>
        {suggestions.length > 0 && (
          <div className="tags-suggest" role="group" aria-label="Your other tags">
            <span className="tags-suggest__label">Your tags</span>
            {suggestions.slice(0, 12).map((t) => (
              <button key={t} type="button" className="tag-pill tag-pill--add" onClick={() => { add(t); input.current?.focus(); }} data-testid={`tags-suggest-${t}`}>
                <span className="tag-pill__text">{t}</span>
              </button>
            ))}
          </div>
        )}
        <div className="modal__row">
          <button type="button" className="btn" onClick={onClose} data-testid="tags-cancel">Cancel</button>
          <button type="submit" className="btn btn--primary" disabled={saving} aria-busy={saving || undefined} data-testid="tags-save">Save tags</button>
        </div>
      </form>
    </Modal>
  );
}
