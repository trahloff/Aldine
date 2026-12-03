import { useEffect, useState } from 'react';
import { api, type MemoryWarning } from '../api';
import { IconChevronRight } from './Icons';

/** The memory files the server checks (apps/server/src/memory-lint.ts). */
export const LINTED_MEMORY_FILES = new Set(['FINDINGS.md', 'DECISIONS.md']);

/**
 * Files the server may have warnings for: the memory files, and with
 * RESULTS.md at the project root, RESULTS.md and the text (results-lint.ts).
 * A .tex file asks only then: every pause in typing asks again.
 */
export const hasLintWarnings = (file: string, hasResults: boolean) => LINTED_MEMORY_FILES.has(file) || (hasResults && (file === 'RESULTS.md' || /\.tex$/i.test(file)));

/** What the assistant check on RESULTS.md cannot see (docs/RESULTS.md). */
export const RESULTS_BLIND_SPOT = 'Only assistants connected to Aldine are seen here: an assistant running on your own computer commits under your name.';

/**
 * Warnings on the open memory file, RESULTS.md or .tex file, in the
 * typesetting problems panel's shape. Read-only: the server works them out from the text and its blame;
 * `version` changes whenever that may have moved (a save, a commit).
 */
export default function MemoryWarnings({ project, branch, file, version, onJump }: {
  project: string;
  branch: string;
  file: string;
  version: string;
  onJump: (line: number) => void;
}) {
  const [state, setState] = useState<{ key: string; warnings: MemoryWarning[] } | null>(null);
  const [open, setOpen] = useState(true);
  const key = `${project}::${branch}`;
  useEffect(() => {
    let live = true;
    api.memoryWarnings(project, branch).then((r) => { if (live) setState({ key, warnings: r.warnings }); }, () => { /* the last list stays */ });
    return () => { live = false; };
  }, [project, branch, key, version]);

  const here = state?.key === key ? state.warnings.filter((w) => w.path === file) : [];
  if (!here.length) return null;
  const label = `${LINTED_MEMORY_FILES.has(file) ? 'Memory' : 'Results'}: ${here.length} warning${here.length === 1 ? '' : 's'}`;
  return (
    <div className="errors errors--memory" data-testid="memory-warnings" data-open={open ? 'true' : 'false'}>
      <div className="errors__head">
        <button className="errors__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="memory-warnings-toggle">
          <span className={`errors__chev${open ? ' errors__chev--open' : ''}`} aria-hidden><IconChevronRight /></span>{label}
        </button>
      </div>
      {open && here.map((w, i) => (
        <button key={`${w.line}-${i}`} className="errors__row" onClick={() => onJump(w.line)} data-testid="memory-warning">
          <span className="errors__sev errors__sev--warning" aria-hidden="true" />
          <span className="errors__msgwrap"><span className="errors__msg" title={w.message}><span className="visually-hidden">Warning: </span>{w.message}</span></span>
          <span className="errors__line">line {w.line}</span>
        </button>
      ))}
      {open && file === 'RESULTS.md' && <p className="errors__note" data-testid="results-blind-spot">{RESULTS_BLIND_SPOT}</p>}
    </div>
  );
}
