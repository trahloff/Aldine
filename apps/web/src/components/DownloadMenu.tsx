import { useEffect, useState } from 'react';
import { api } from '../api';
import { ACCESSIBLE_ENTRY } from '../access/report';
import { outputSibling, type OutputFile } from '../util/outputFiles';
import type { MenuEntry } from './Menu';

/** The .bbl and the .log the typeset of `pdfUrl` wrote beside it, those
 *  that are there: a document without a bibliography has no .bbl. */
export function useOutputFiles(pdfUrl: string | null): OutputFile[] {
  const [found, setFound] = useState<OutputFile[]>([]);
  useEffect(() => {
    if (!pdfUrl) return;
    let live = true;
    const files = ['.bbl', '.log'].map((ext) => outputSibling(pdfUrl, ext)).filter((f): f is OutputFile => f != null);
    const exists = (f: OutputFile) => fetch(f.url.replace('/output?', '/output/exists?'))
      .then((r) => (r.ok ? r.json() : null), () => null)
      .then((b: { exists?: boolean } | null) => !!b?.exists);
    void Promise.all(files.map(exists))
      .then((ok) => { if (live) setFound(files.filter((_, i) => ok[i])); });
    return () => { live = false; };
  }, [pdfUrl]);
  return pdfUrl ? found : [];
}

/** Saves `url` as `name` (no name: the server's), without leaving the page. */
export function startDownload(url: string, name?: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = name ?? '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export interface Downloads {
  projectId: string;
  branch: string;
  pdfUrl: string | null;
  pdfName: string;
  outputs: OutputFile[];
  /** Opens the "Download for submission" dialog. */
  onSubmission?: () => void;
  /** Opens the dialog of the accessible PDF. Absent where none can be made, or when it is switched off. */
  onAccessible?: () => void;
  /** What an accessible PDF is made from, when the preview shows another document than the main one. */
  accessibleOf?: string;
  /** Why none can be made of this project now. */
  accessibleNot?: string;
}

/**
 * Whether "Download for submission" is offered: wherever the server takes
 * the request. A read-only showcase refuses every write but typesetting
 * (routes.ts, showcase guard) and a guest may not typeset at all; viewers
 * and reviewers may, as with a typeset.
 */
export function offersSubmission(project: { readOnly?: boolean }, asGuest: boolean): boolean {
  return !project.readOnly && !asGuest;
}

/** The project's downloads: the PDF, the source, and the files arXiv asks for that the source leaves out. */
export function downloadEntries(d: Downloads): MenuEntry[] {
  const bbl = d.outputs.find((f) => f.name.endsWith('.bbl'));
  return [
    { id: 'pdf', label: 'Download PDF', disabled: !d.pdfUrl, detail: d.pdfUrl ? undefined : 'Typeset first', onSelect: () => { if (d.pdfUrl) startDownload(d.pdfUrl, d.pdfName); }, testId: 'download-pdf' },
    ...(d.onAccessible ? [{ id: 'accessible', ...ACCESSIBLE_ENTRY, ...(d.accessibleNot ? { detail: d.accessibleNot, disabled: true } : d.accessibleOf ? { detail: `For screen readers. Made from ${d.accessibleOf}, the main document.` } : {}), onSelect: d.onAccessible, testId: 'download-accessible' } as MenuEntry] : []),
    { id: 'zip', label: 'Download source (.zip)', onSelect: () => startDownload(api.archiveUrl(d.projectId, d.branch)), testId: 'download-zip' },
    ...(d.onSubmission ? [{ id: 'submission', label: 'Download for submission…', detail: 'Cleaned .zip', onSelect: d.onSubmission, testId: 'download-submission' } as MenuEntry] : []),
    ...(d.outputs.length ? [{ kind: 'separator' } as MenuEntry] : []),
    ...d.outputs.map((f): MenuEntry => ({ id: f.name, label: f.name, onSelect: () => startDownload(f.url, f.name), testId: `download-${f.name.slice(f.name.lastIndexOf('.') + 1)}` })),
    ...(bbl ? [{ kind: 'hint', label: `arXiv needs ${bbl.name}; the ZIP leaves it out.`, standalone: true, testId: 'download-arxiv-hint' } as MenuEntry] : []),
  ];
}
