import { useEffect, useRef, useState } from 'react';
import { api, CompilerInfo, ProjectSummary, TreeEntry } from '../api';
import Modal from './Modal';
import Switch from './Switch';
import Segmented from './Segmented';
import { SettingsGroup, SettingsRow } from './SettingsGroup';
import { IconChevronRight, IconRefresh } from './Icons';
import { tip } from './Tooltip';
import { isMac } from '../platform';
import { ENGINES, texliveLabel } from '../util/engines';
import { Appearance, APPEARANCES, setAppearance, useAppearance } from '../theme';
import { chordConflict, chordFor, chordFromEvent, chordKeys, chordProblem, FIXED_KEYS, formatChord, isDefaultChord, sameChord, setChord, ShortcutId, SHORTCUTS, TYPESET_ENTER, useShortcutLabel } from '../util/shortcuts';
import { SPELL_LANGS } from '../editor/spellcheck';
import { setPdfFrame, usePdfFrame } from '../pdfFrame';
import { DEFAULT_FONT_SIZE, DEFAULT_THEME, FONT_SIZES, loadEditorThemes, setEditorFontSize, setEditorSpacing, setEditorTheme, SPACINGS, useEditorLook, type Spacing } from '../editorSettings';

interface Props {
  project: Pick<ProjectSummary, 'id' | 'name' | 'rootFile' | 'engine' | 'stopOnFirstError' | 'manualCommits' | 'agentSync' | 'agentAccept' | 'isOwner' | 'remote' | 'pdfCheck' | 'pdfCheckDefault'>;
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
  /** Closes Settings and starts the onboarding tour; absent when the instance has it off. */
  onShowTour?(): void;
  onRename(name: string): Promise<void>;
  onSetRoot(path: string): Promise<void>;
  onSetEngine(engine: string): Promise<void>;
  onSetStopOnFirstError(on: boolean): Promise<void>;
  onSetManualCommits(on: boolean): Promise<void>;
  onSetAgentSync?(on: boolean): Promise<void>;
  /** Absent where the instance has no connector for assistants. */
  onSetAgentAccept?(on: boolean): Promise<void>;
  /** null: follow the server's default. */
  onSetPdfCheck?(mode: 'auto' | 'on-demand' | null): Promise<void>;
  onToggleAutoTypeset(): void;
  onToggleVim(): void;
  /** Where accounts exist: close these and open Account settings. */
  onOpenAccount?(): void;
  /** Opened from the palette's shortcut command: open on that pane. */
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

/** Click the keys, press new ones; Esc keeps the old ones. The keys show as
 *  caps at the row's end, and the group of caps is the button. */
function ShortcutRow({ id, label }: { id: ShortcutId; label: string }) {
  const keys = useShortcutLabel(id);
  const caps = chordKeys(chordFor(id));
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
    <SettingsRow label={label} hint={problem ?? clashHint ?? enter} hintTestId={`shortcut-hint-${id}`} hintError={!!(problem || clashHint)} className="shortcut-row">
      {!isDefaultChord(id) && (
        <button type="button" className="btn btn--ghost btn--icon btn--small shortcut__reset" onClick={() => setChord(id, null)} aria-label={`Use the default keys for ${label}`} {...tip('Use the default keys')} data-testid={`shortcut-reset-${id}`}>
          <IconRefresh size="m" />
        </button>
      )}
      <button
        type="button"
        className={`shortcut${recording ? ' is-recording' : ''}`}
        onClick={() => (recording ? stop() : setRecording(true))}
        onBlur={stop}
        aria-label={`${label}: ${keys}. Press to change`}
        data-testid={`shortcut-${id}`}
      >
        {recording ? 'Type shortcut' : caps.map((k, i) => (
          <span key={i} className="shortcut__part">
            {i > 0 && !isMac && <span className="visually-hidden">+</span>}
            <kbd className="shortcut__cap">{k}</kbd>
          </span>
        ))}
      </button>
    </SettingsRow>
  );
}

type Pane = 'project' | 'editor' | 'shortcuts';
const PANES: { value: Pane; label: string; scope: string }[] = [
  { value: 'project', label: 'Project', scope: 'Shared with everyone on this project.' },
  { value: 'editor', label: 'Editor', scope: 'Only in this browser.' },
  { value: 'shortcuts', label: 'Shortcuts', scope: 'Only in this browser.' },
];

/**
 * The permanent home of the project's compile options (the palette's engine
 * commands and the log dialog's stop-on-error box are shortcuts to the same
 * state). What is stored with the project comes first; what this browser
 * remembers on its own is kept apart. Every change saves on its own; there is
 * no Save button.
 */
export default function ProjectSettings({ project, files, mainDocs, autoTypeset, vim, spellcheck, spellLang, onToggleSpellcheck, onSetSpellLang, importNote, canConfigure = true, onClose, onShowTour, onRename, onSetRoot, onSetEngine, onSetStopOnFirstError, onSetManualCommits, onSetAgentSync, onSetAgentAccept, onSetPdfCheck, agentSyncOffered, onToggleAutoTypeset, onToggleVim, onOpenAccount, focus, readOnly = false, yourName, onSetYourName, viewOnly = false }: Props) {
  const [name, setName] = useState(project.name);
  const appearance = useAppearance();
  const look = useEditorLook();
  const pdfFrame = usePdfFrame();
  useEffect(() => { void loadEditorThemes(api.themes); }, []);
  const [compiler, setCompiler] = useState<CompilerInfo | null>(null);
  const [pane, setPane] = useState<Pane>(focus === 'shortcuts' ? 'shortcuts' : 'project');
  useEffect(() => { if (focus === 'shortcuts') setPane('shortcuts'); }, [focus]);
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
  const locked = readOnly || !canConfigure;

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
  // a pane switch unmounts the name field without a blur
  const choose = (next: Pane) => { if (pane === 'project') commitName(); setPane(next); };

  const scope = PANES.find((p) => p.value === pane)!.scope;
  const tabs = (
    <Segmented
      kind="tab"
      className="settings-tabs"
      label="Settings"
      value={pane}
      onChange={(next) => choose(next)}
      options={PANES.map((p) => ({
        value: p.value,
        label: p.label,
        testId: `settings-tab-${p.value}`,
        extra: { id: `settings-tab-${p.value}`, 'aria-controls': `settings-pane-${p.value}` },
      }))}
    />
  );

  const ownerOnly = !project.isOwner && !readOnly ? ' Only the owner can change this.' : '';
  const projectPane = (
    <>
      {readOnly
        ? <p className="settings-note settings-note--locked" data-testid="settings-read-only">A read-only showcase keeps its settings. Make a copy to change them.</p>
        : !canConfigure && <p className="settings-note settings-note--locked" data-testid="settings-project-locked">{viewOnly ? 'You can view this project, so its settings are not yours to change.' : 'Only the owner and collaborators can change these.'}</p>}
      <SettingsGroup testId="settings-this-project">
        <SettingsRow label="Name" htmlFor="settings-name" field disabled={locked}>
          <input
            id="settings-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
            disabled={locked}
            data-testid="settings-name"
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Typesetting">
        <SettingsRow label="Main document" htmlFor="settings-root-file" hint="The file a typeset starts from" disabled={locked}>
          <select
            id="settings-root-file"
            className="input"
            value={project.rootFile}
            onChange={(e) => onSetRoot(e.target.value)}
            disabled={locked}
            data-testid="settings-root-file"
          >
            {rootOptions.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </SettingsRow>
        <SettingsRow label="Compiler" htmlFor="settings-engine" hint={importNote} hintTestId="settings-engine-note" disabled={locked}>
          <select
            id="settings-engine"
            className="input"
            value={engine}
            onChange={(e) => onSetEngine(e.target.value)}
            disabled={locked}
            data-testid="settings-engine"
          >
            {ENGINES.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
        </SettingsRow>
        <SettingsRow label="TeX Live" hint="Set by this server">
          <span className="settings-row__value" data-testid="settings-texlive">{texliveLabel(compiler)}</span>
        </SettingsRow>
        <SettingsRow label="Stop on first error" htmlFor="settings-stop-on-error" hint="Keep the previous PDF when a typeset fails" disabled={locked}>
          <Switch
            id="settings-stop-on-error"
            checked={!!project.stopOnFirstError}
            onChange={onSetStopOnFirstError}
            disabled={locked}
            testId="settings-stop-on-error"
          />
        </SettingsRow>
        {onSetPdfCheck && project.pdfCheckDefault && project.pdfCheckDefault !== 'off' && (
          <SettingsRow
            label="Check the typeset PDF"
            htmlFor="settings-pdf-check"
            hint={`For text drawn but not visible; results in Check before submission.${ownerOnly}`}
            disabled={readOnly || !project.isOwner}
          >
            <select
              id="settings-pdf-check"
              className="input"
              value={project.pdfCheck ?? 'default'}
              onChange={(e) => void onSetPdfCheck(e.target.value === 'default' ? null : e.target.value as 'auto' | 'on-demand')}
              disabled={readOnly || !project.isOwner}
              data-testid="settings-pdf-check"
            >
              <option value="default">{project.pdfCheckDefault === 'auto' ? 'After every typeset (default)' : 'When I ask (default)'}</option>
              <option value="auto">After every typeset</option>
              <option value="on-demand">When I ask</option>
            </select>
          </SettingsRow>
        )}
      </SettingsGroup>

      <SettingsGroup title="History">
        <SettingsRow label="Commit changes" labelId="settings-commit-mode-label" hint="Manual keeps edits in History until you commit them with a message" disabled={locked}>
          <Segmented
            labelledBy="settings-commit-mode-label"
            value={project.manualCommits ? 'manual' : 'auto'}
            onChange={(v) => void onSetManualCommits(v === 'manual')}
            disabled={locked}
            testId="settings-commit-mode"
            options={[
              { value: 'auto', label: 'Automatic', testId: 'settings-commit-mode-auto' },
              { value: 'manual', label: 'Manual', testId: 'settings-commit-mode-manual' },
            ]}
          />
        </SettingsRow>
      </SettingsGroup>

      {(onSetAgentAccept || (agentSyncOffered && onSetAgentSync)) && (
        <SettingsGroup title="Assistants">
          {onSetAgentAccept && (
            <SettingsRow
              label="Let assistants accept suggestions"
              htmlFor="settings-agent-accept"
              hint={`When off, a person accepts each one. Assistants that can edit can still change the text directly.${ownerOnly}`}
              disabled={readOnly || !project.isOwner}
            >
              <Switch
                id="settings-agent-accept"
                checked={!!project.agentAccept}
                onChange={onSetAgentAccept}
                disabled={readOnly || !project.isOwner}
                testId="settings-agent-accept"
              />
            </SettingsRow>
          )}
          {agentSyncOffered && onSetAgentSync && (
            <SettingsRow
              label="Let assistants push and pull"
              htmlFor="settings-agent-sync"
              hint={(!project.remote
                ? 'Link a git repository first; then assistants can sync with it when you ask.'
                : `Assistants may push to and pull from ${project.remote.fullName} when asked.`) + ownerOnly}
              disabled={readOnly || !project.isOwner}
            >
              <Switch
                id="settings-agent-sync"
                checked={!!project.agentSync}
                onChange={onSetAgentSync}
                disabled={readOnly || !project.isOwner}
                testId="settings-agent-sync"
              />
            </SettingsRow>
          )}
        </SettingsGroup>
      )}
    </>
  );

  const editorPane = (
    <>
      <SettingsGroup testId="settings-this-browser">
        {onSetYourName && yourName !== undefined && (
          <SettingsRow label="Your name" htmlFor="settings-your-name" hint="Co-authors see it on your cursor, your comments and your commits" field>
            <YourNameField name={yourName} onSave={onSetYourName} />
          </SettingsRow>
        )}
        <SettingsRow label="Typeset as you type" htmlFor="settings-auto-typeset" hint="Typeset shortly after you stop typing">
          <Switch id="settings-auto-typeset" checked={autoTypeset} onChange={onToggleAutoTypeset} testId="settings-auto-typeset" />
        </SettingsRow>
        <SettingsRow label="Vim keybindings" htmlFor="settings-vim" hint="Use Vim keys in the editor">
          <Switch id="settings-vim" checked={vim} onChange={onToggleVim} testId="settings-vim" />
        </SettingsRow>
        {onShowTour && (
          <SettingsRow label="Tour" hint="Where typesetting, the PDF, comments and History are, in about 2 minutes">
            <button type="button" className="btn" onClick={() => { commitName(); onShowTour(); }} data-testid="settings-tour">Show the tour</button>
          </SettingsRow>
        )}
      </SettingsGroup>

      <SettingsGroup title="Spelling">
        <SettingsRow label="Spellcheck" htmlFor="settings-spellcheck" hint="Underline misspelled words in text, never in commands or math">
          <Switch id="settings-spellcheck" checked={spellcheck} onChange={onToggleSpellcheck} testId="settings-spellcheck" />
        </SettingsRow>
        <SettingsRow label="Language" htmlFor="settings-spell-lang" hint="The browser’s dictionary for it, where it has one" disabled={!spellcheck}>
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
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Appearance">
        <SettingsRow label="Theme" labelId="settings-theme-label">
          <Segmented
            labelledBy="settings-theme-label"
            value={appearance}
            onChange={(v) => setAppearance(v as Appearance)}
            testId="settings-theme"
            options={APPEARANCES.map((a) => ({ value: a.id, label: a.id === 'system' ? 'System' : a.label, testId: `settings-theme-${a.id}` }))}
          />
        </SettingsRow>
        <SettingsRow label="Editor colours" htmlFor="settings-editor-theme" hint="The text area only; the rest of Aldine keeps its theme">
          <select
            id="settings-editor-theme"
            className="input"
            value={look.themeId}
            onChange={(e) => setEditorTheme(e.target.value)}
            data-testid="settings-editor-theme"
          >
            <option value={DEFAULT_THEME}>Aldine (follows the theme)</option>
            {look.themes === null && look.themeId !== DEFAULT_THEME && <option value={look.themeId}>{look.theme?.name ?? 'Loading…'}</option>}
            {(['light', 'dark'] as const).map((kind) => {
              const list = (look.themes ?? []).filter((t) => t.kind === kind);
              return list.length > 0 && (
                <optgroup key={kind} label={kind === 'light' ? 'Light' : 'Dark'}>
                  {list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </optgroup>
              );
            })}
          </select>
        </SettingsRow>
        <SettingsRow label="Text size" htmlFor="settings-editor-font-size">
          <select
            id="settings-editor-font-size"
            className="input"
            value={look.fontSize}
            onChange={(e) => setEditorFontSize(Number(e.target.value))}
            data-testid="settings-editor-font-size"
          >
            {FONT_SIZES.map((px) => <option key={px} value={px}>{px === DEFAULT_FONT_SIZE ? `${px} px (default)` : `${px} px`}</option>)}
          </select>
        </SettingsRow>
        <SettingsRow label="Line spacing" labelId="settings-editor-spacing-label" field>
          <Segmented
            labelledBy="settings-editor-spacing-label"
            value={look.spacing}
            onChange={(v) => setEditorSpacing(v as Spacing)}
            testId="settings-editor-spacing"
            options={SPACINGS.map((sp) => ({ value: sp.id, label: sp.label, testId: `settings-editor-spacing-${sp.id}` }))}
          />
        </SettingsRow>
        <SettingsRow label="Margin around PDF pages" htmlFor="settings-pdf-frame" hint="The preview only, never the PDF file">
          <Switch id="settings-pdf-frame" checked={pdfFrame} onChange={setPdfFrame} testId="settings-pdf-frame" />
        </SettingsRow>
      </SettingsGroup>

      {onOpenAccount && (
        <SettingsGroup className="settings-links">
          <button type="button" className="settings-link" onClick={() => { close(); onOpenAccount(); }} data-testid="settings-open-account">
            <span className="settings-link__title">Account settings</span>
            <IconChevronRight size="s" className="settings-link__chev" />
          </button>
        </SettingsGroup>
      )}
    </>
  );

  const shortcutsPane = (
    <>
      <SettingsGroup testId="settings-shortcuts" footer="Click a shortcut and press the new keys; Esc keeps the old ones.">
        {SHORTCUTS.map((s) => <ShortcutRow key={s.id} id={s.id} label={s.label} />)}
      </SettingsGroup>
      <SettingsGroup title="In the text" testId="settings-fixed-keys">
        {FIXED_KEYS.map((k) => (
          <SettingsRow key={k.id} label={k.label}>
            <span className="shortcut shortcut--fixed" data-testid={`shortcut-${k.id}`} aria-label={`${k.label}: ${formatChord(k.chord)}`}>
              {chordKeys(k.chord).map((c, i) => <kbd key={i} className="shortcut__cap">{c}</kbd>)}
            </span>
          </SettingsRow>
        ))}
      </SettingsGroup>
    </>
  );

  return (
    <Modal onClose={close} label="Settings" title="Settings" closeTestId="settings-close" className="modal--settings" testId="project-settings" initialFocus="panel" tabs={tabs} scrollKey={pane}>
      <div id={`settings-pane-${pane}`} role="tabpanel" aria-labelledby={`settings-tab-${pane}`} className="settings-pane">
        <p className="settings-note" data-testid="settings-scope">{scope}</p>
        {pane === 'project' ? projectPane : pane === 'editor' ? editorPane : shortcutsPane}
      </div>
    </Modal>
  );
}
