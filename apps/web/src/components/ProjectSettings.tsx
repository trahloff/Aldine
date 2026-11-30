import { ReactNode, useEffect, useRef, useState } from 'react';
import { api, CompilerInfo, ProjectSummary, TreeEntry } from '../api';
import Modal from './Modal';
import { ENGINES, texliveLabel } from '../util/engines';
import { Appearance, APPEARANCES, setAppearance, useAppearance } from '../theme';
import { chordConflict, chordFor, chordFromEvent, chordProblem, formatChord, isDefaultChord, sameChord, setChord, ShortcutId, SHORTCUTS, TYPESET_ENTER, useShortcutLabel } from '../util/shortcuts';
import { SPELL_LANGS } from '../editor/spellcheck';

interface Props {
  project: Pick<ProjectSummary, 'id' | 'name' | 'rootFile' | 'engine' | 'stopOnFirstError' | 'manualCommits' | 'agentSync' | 'isOwner' | 'remote' | 'pdfCheck' | 'pdfCheckDefault'>;
  /** The instance offers the agent push and pull (ALDINE_MCP_SYNC): the owner's switch shows. */
  agentSyncOffered?: boolean;
  files: TreeEntry[];
  /** The auto-typeset switch lives in localStorage, not in the project. */
  autoTypeset: boolean;
  /** Vim keybindings, also this browser's. */
  vim: boolean;
  /** Spellcheck in .tex and .md files, and its language ('' follows the browser): this browser's too. */
  spellcheck: boolean;
  spellLang: string;
  onToggleSpellcheck(): void;
  onSetSpellLang(lang: string): void;
  /** The .tex files that typeset on their own (a \documentclass); every .tex file until they are known. */
  mainDocs?: string[];
  /** Shown under the compiler picker right after an import: where the choice came from. */
  importNote?: string;
  /** The owner or a collaborator: only they may change what is stored with the project. */
  canConfigure?: boolean;
  onClose(): void;
  onRename(name: string): Promise<void>;
  onSetRoot(path: string): Promise<void>;
  onSetEngine(engine: string): Promise<void>;
  onSetStopOnFirstError(on: boolean): Promise<void>;
  onSetManualCommits(on: boolean): Promise<void>;
  onSetAgentSync?(on: boolean): Promise<void>;
  /** null: follow the server's default. */
  onSetPdfCheck?(mode: 'auto' | 'on-demand' | null): Promise<void>;
  onToggleAutoTypeset(): void;
  onToggleVim(): void;
  /** Opened from the palette's shortcut command: scroll to that section. */
  focus?: 'shortcuts';
  /** A read-only showcase: what is stored with the project shows, unchangeable. */
  readOnly?: boolean;
  /** Without accounts: the name this browser writes under, shown to co-authors. */
  yourName?: string;
  onSetYourName?(name: string): void;
  /** The owner shares the project with this person as "Can view". */
  viewOnly?: boolean;
}

/** Saved on Enter and when the field loses focus; a blank field keeps the name. */
function YourNameField({ name, onSave }: { name: string; onSave(name: string): void }) {
  const [value, setValue] = useState(name);
  useEffect(() => { setValue(name); }, [name]);
  const commit = () => {
    const next = value.trim();
    if (!next) { setValue(name); return; }
    if (next !== name) onSave(next);
  };
  return (
    <input
      id="settings-your-name"
      className="input"
      value={value}
      maxLength={100}
      autoComplete="name"
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
      data-testid="settings-your-name"
    />
  );
}

/** Label and explanation on the left, the control in one column on the right. */
function Row({ label, htmlFor, hint, hintTestId, hintError, children }: { label: string; htmlFor?: string; hint?: ReactNode; hintTestId?: string; hintError?: boolean; children: ReactNode }) {
  return (
    <div className="settings__row">
      <div className="settings__text">
        {htmlFor ? <label className="settings__label" htmlFor={htmlFor}>{label}</label> : <span className="settings__label">{label}</span>}
        {hint && <span className={`settings__hint${hintError ? ' settings__hint--error' : ''}`} data-testid={hintTestId}>{hint}</span>}
      </div>
      <div className="settings__control">{children}</div>
    </div>
  );
}

/** Click the keys, press new ones; Esc keeps the old ones. */
function ShortcutRow({ id, label }: { id: ShortcutId; label: string }) {
  const keys = useShortcutLabel(id);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = () => { setRecording(false); setProblem(null); };
  useEffect(() => {
    if (!recording) return;
    // Window capture runs before the dialog's Escape and the editor's own
    // shortcuts, so the chord being recorded does nothing else. Keyup too:
    // Space would otherwise click the button on release.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) { stop(); return; }
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'keyup') return;
      if (e.key === 'Escape') { stop(); return; }
      const chord = chordFromEvent(e);
      if (!chord) return;
      const why = chordProblem(chord, id);
      if (why) { setProblem(why); return; }
      setChord(id, chord);
      stop();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, [recording, id]);

  const clash = recording ? null : chordConflict(id);
  const clashHint = clash ? `${keys} is also ${clash} — change one of them` : null;
  // Typeset's second keys, unless they are this row's own or another row took them
  const enter = id === 'typeset' && !SHORTCUTS.some((s) => sameChord(chordFor(s.id), TYPESET_ENTER)) ? `${formatChord(TYPESET_ENTER)} typesets too` : undefined;
  return (
    <Row label={label} hint={problem ?? clashHint ?? (recording ? 'Press the new keys · Esc keeps these' : enter)} hintTestId={`shortcut-hint-${id}`} hintError={!!(problem || clashHint)}>
      <button
        type="button"
        className={`input shortcut${recording ? ' is-recording' : ''}`}
        onClick={() => (recording ? stop() : setRecording(true))}
        onBlur={stop}
        aria-label={`${label}: ${keys}. Press to change`}
        data-testid={`shortcut-${id}`}
      >
        {recording ? 'Press keys…' : <kbd className="kbd">{keys}</kbd>}
      </button>
      {!isDefaultChord(id) && (
        <button type="button" className="btn btn--small shortcut__reset" onClick={() => setChord(id, null)} title="Use the default keys" data-testid={`shortcut-reset-${id}`}>Reset</button>
      )}
    </Row>
  );
}

/**
 * The permanent home of the project's compile options (the palette's engine
 * commands and the log dialog's stop-on-error box are shortcuts to the same
 * state). What is stored with the project comes first; what this browser
 * remembers on its own is kept apart. Every change saves on its own; there is
 * no Save button.
 */
export default function ProjectSettings({ project, files, mainDocs, autoTypeset, vim, spellcheck, spellLang, onToggleSpellcheck, onSetSpellLang, importNote, canConfigure = true, onClose, onRename, onSetRoot, onSetEngine, onSetStopOnFirstError, onSetManualCommits, onSetAgentSync, onSetPdfCheck, agentSyncOffered, onToggleAutoTypeset, onToggleVim, focus, readOnly = false, yourName, onSetYourName, viewOnly = false }: Props) {
  const [name, setName] = useState(project.name);
  const appearance = useAppearance();
  const [compiler, setCompiler] = useState<CompilerInfo | null>(null);
  const shortcutsRef = useRef<HTMLElement>(null);
  useEffect(() => { if (focus === 'shortcuts') shortcutsRef.current?.scrollIntoView({ block: 'nearest' }); }, [focus]);
  useEffect(() => {
    let live = true;
    api.compilerInfo()
      .then((info) => { if (live) setCompiler(info); })
      .catch(() => { if (live) setCompiler({ ok: false, texlive: { release: 'unknown', scheme: 'unknown' } }); });
    return () => { live = false; };
  }, []);

  const texFiles = files.filter((f) => f.type === 'file' && /\.tex$/i.test(f.path)).map((f) => f.path);
  // A root that is not in the tree (deleted on this branch, or not a .tex
  // file) must still be selectable, or the select would show the wrong file.
  const choices = mainDocs?.length ? mainDocs : texFiles;
  const rootOptions = choices.includes(project.rootFile) ? choices : [project.rootFile, ...choices];
  const engine = ENGINES.some((e) => e.id === project.engine) ? project.engine : 'pdf';

  // Escape unmounts the dialog without a blur, so the close path commits too;
  // the ref keeps blur-then-close from sending the same rename twice.
  const committed = useRef(project.name);
  const commitName = () => {
    const next = name.trim();
    if (!next || next === committed.current) { setName(committed.current); return; }
    committed.current = next;
    onRename(next).catch(() => { committed.current = project.name; setName(project.name); });
  };
  const close = () => { commitName(); onClose(); };

  return (
    <Modal onClose={close} label="Project settings" testId="project-settings" width={560} initialFocus="panel">
      <div>
        <h2>Project settings</h2>
        <p className="modal__sub">Changes save as you make them.</p>

        <section className="settings__section" data-testid="settings-this-project">
          <div className="menu__label settings__heading">This project</div>
          {readOnly ? <p className="settings__hint" data-testid="settings-read-only">A read-only showcase keeps its settings. Make a copy to change them.</p> : !canConfigure && <p className="settings__hint" style={{ margin: '2px 0 4px' }} data-testid="settings-project-locked">{viewOnly ? 'You can view this project, so its settings are not yours to change.' : 'Only the owner and collaborators can change these.'}</p>}
          <Row label="Name" htmlFor="settings-name">
            <input
              id="settings-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              disabled={readOnly || !canConfigure}
              data-testid="settings-name"
            />
          </Row>
          <Row label="Main document" htmlFor="settings-root-file" hint="The file a typeset starts from">
            <select
              id="settings-root-file"
              className="input"
              value={project.rootFile}
              onChange={(e) => onSetRoot(e.target.value)}
              disabled={readOnly || !canConfigure}
              data-testid="settings-root-file"
            >
              {rootOptions.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Row>
          <Row label="Compiler" htmlFor="settings-engine" hint={importNote} hintTestId="settings-engine-note">
            <select
              id="settings-engine"
              className="input"
              value={engine}
              onChange={(e) => onSetEngine(e.target.value)}
              disabled={readOnly || !canConfigure}
              data-testid="settings-engine"
            >
              {ENGINES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
            </select>
          </Row>
          <Row label="TeX Live" hint="Set by this server">
            <span className="settings__value" data-testid="settings-texlive" title="Release and scheme of the compiler this server talks to">{texliveLabel(compiler)}</span>
          </Row>
          <Row
            label="Stop on first error"
            htmlFor="settings-stop-on-error"
            hint={project.stopOnFirstError ? 'The run stops at the first error and keeps the previous PDF' : 'The run continues to the end and lists the errors beside the PDF'}
          >
            <input
              id="settings-stop-on-error"
              type="checkbox"
              checked={!!project.stopOnFirstError}
              onChange={(e) => onSetStopOnFirstError(e.target.checked)}
              disabled={readOnly || !canConfigure}
              data-testid="settings-stop-on-error"
            />
          </Row>
          <Row
            label="Commit changes"
            htmlFor="settings-commit-mode"
            hint={project.manualCommits ? 'Edits are saved, and wait in History for a commit with your message' : 'Every pause in typing becomes an autosave commit'}
          >
            <select
              id="settings-commit-mode"
              className="input"
              value={project.manualCommits ? 'manual' : 'auto'}
              onChange={(e) => onSetManualCommits(e.target.value === 'manual')}
              disabled={readOnly || !canConfigure}
              data-testid="settings-commit-mode"
            >
              <option value="auto">Automatically</option>
              <option value="manual">When I commit</option>
            </select>
          </Row>
          {onSetPdfCheck && project.pdfCheckDefault && project.pdfCheckDefault !== 'off' && (
            <Row
              label="Check the typeset PDF"
              htmlFor="settings-pdf-check"
              hint={(project.pdfCheck ?? project.pdfCheckDefault) === 'auto'
                ? 'After every complete typeset, for text drawn but not visible; results in Check before submission'
                : 'Only when you press Check the typeset PDF in Check before submission'}
            >
              <select
                id="settings-pdf-check"
                className="input"
                value={project.pdfCheck ?? 'default'}
                onChange={(e) => void onSetPdfCheck(e.target.value === 'default' ? null : e.target.value as 'auto' | 'on-demand')}
                disabled={readOnly || !project.isOwner}
                title={project.isOwner ? undefined : 'Only the owner can change this'}
                data-testid="settings-pdf-check"
              >
                <option value="default">{project.pdfCheckDefault === 'auto' ? 'After every typeset (server default)' : 'When I ask (server default)'}</option>
                <option value="auto">After every typeset</option>
                <option value="on-demand">When I ask</option>
              </select>
            </Row>
          )}
          {agentSyncOffered && onSetAgentSync && (
            <Row
              label="Let assistants push and pull"
              htmlFor="settings-agent-sync"
              hint={!project.remote
                ? 'Link a git repository first; then assistants can sync with it when you ask'
                : project.agentSync
                  ? `Assistants can push to and pull from ${project.remote.fullName} when asked`
                  : `Assistants can read and edit, but not push to or pull from ${project.remote.fullName}`}
            >
              <input
                id="settings-agent-sync"
                type="checkbox"
                checked={!!project.agentSync}
                onChange={(e) => onSetAgentSync(e.target.checked)}
                disabled={readOnly || !project.isOwner}
                title={project.isOwner ? undefined : 'Only the owner can change this'}
                data-testid="settings-agent-sync"
              />
            </Row>
          )}
        </section>

        <section className="settings__section" data-testid="settings-this-browser">
          <div className="menu__label settings__heading">This browser</div>
          {onSetYourName && yourName !== undefined && (
            <Row label="Your name" htmlFor="settings-your-name" hint="Co-authors see it on your cursor, your comments and your commits">
              <YourNameField name={yourName} onSave={onSetYourName} />
            </Row>
          )}
          <Row
            label="Auto-typeset"
            htmlFor="settings-auto-typeset"
            hint={autoTypeset ? 'Typesets shortly after you stop typing' : 'Typeset by hand only'}
          >
            <input
              id="settings-auto-typeset"
              type="checkbox"
              checked={autoTypeset}
              onChange={onToggleAutoTypeset}
              data-testid="settings-auto-typeset"
            />
          </Row>
          <Row
            label="Vim keybindings"
            htmlFor="settings-vim"
            hint={vim ? 'Esc for normal mode, i to insert' : 'Standard editing keys'}
          >
            <input
              id="settings-vim"
              type="checkbox"
              checked={vim}
              onChange={onToggleVim}
              data-testid="settings-vim"
            />
          </Row>
          <Row
            label="Spellcheck"
            htmlFor="settings-spellcheck"
            hint={spellcheck ? 'Underlines misspelled words in .tex and .md files, never in commands or math' : 'No underlines'}
          >
            <input
              id="settings-spellcheck"
              type="checkbox"
              checked={spellcheck}
              onChange={onToggleSpellcheck}
              data-testid="settings-spellcheck"
            />
          </Row>
          <Row label="Spellcheck language" htmlFor="settings-spell-lang" hint="Checked with the browser’s dictionary for it, where the browser has one">
            <select
              id="settings-spell-lang"
              className="input"
              value={spellLang}
              onChange={(e) => onSetSpellLang(e.target.value)}
              disabled={!spellcheck}
              data-testid="settings-spell-lang"
            >
              {SPELL_LANGS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          </Row>
          <Row label="Appearance" htmlFor="settings-theme">
            <select
              id="settings-theme"
              className="input"
              value={appearance}
              onChange={(e) => setAppearance(e.target.value as Appearance)}
              data-testid="settings-theme"
            >
              {APPEARANCES.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </Row>
        </section>

        <section className="settings__section" data-testid="settings-shortcuts" ref={shortcutsRef}>
          <div className="menu__label settings__heading">Keyboard shortcuts in this browser</div>
          {SHORTCUTS.map((s) => <ShortcutRow key={s.id} id={s.id} label={s.label} />)}
        </section>

        <div className="modal__row">
          <button className="btn" onClick={close} data-testid="settings-close">Close</button>
        </div>
      </div>
    </Modal>
  );
}
