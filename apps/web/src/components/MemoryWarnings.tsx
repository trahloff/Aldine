import { useEffect, useState } from 'react';
import { api, type MemoryWarning } from '../api';
import { IconChevronRight } from './Icons';

/** The memory files the server checks (apps/server/src/memory-lint.ts). */
export const LINTED_MEMORY_FILES = new Set(['FINDINGS.md', 'DECISIONS.md']);

/**
 * Warnings on the open memory file, in the typesetting problems panel's
 * shape. Read-only: the server works them out from the text and its blame;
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
  const label = `Memory: ${here.length} warning${here.length === 1 ? '' : 's'}`;
  return (
    <div className="errors" data-testid="memory-warnings" data-open={open ? 'true' : 'false'}>
      <div className="errors__head">
        <button className="errors__toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="memory-warnings-toggle">
          <span className={`errors__chev${open ? ' errors__chev--open' : ''}`} aria-hidden><IconChevronRight /></span>{label}
        </button>
      </div>
      {open && here.map((w, i) => (
        <button key={`${w.line}-${i}`} className="errors__row" onClick={() => onJump(w.line)} data-testid="memory-warning">
          <span className="errors__badge errors__badge--warning">Warning</span>
          <span className="errors__line">line {w.line}</span>
          <span className="errors__msgwrap"><span className="errors__msg" title={w.message}>{w.message}</span></span>
        </button>
      ))}
    </div>
  );
}
