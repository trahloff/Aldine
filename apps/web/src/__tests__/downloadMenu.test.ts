import { describe, expect, it } from 'vitest';
import { downloadEntries, offersSubmission } from '../components/DownloadMenu';

const ids = (onSubmission?: () => void) =>
  downloadEntries({ projectId: 'p', branch: 'main', pdfUrl: null, pdfName: 'p.pdf', outputs: [], onSubmission }).map((e) => ('id' in e ? e.id : e.kind));

describe('the accessible PDF in the download menu', () => {
  const entries = (onAccessible?: () => void) =>
    downloadEntries({ projectId: 'p', branch: 'main', pdfUrl: null, pdfName: 'p.pdf', outputs: [], onAccessible }).flatMap((e) => ('id' in e && e.id === 'accessible' && 'label' in e ? [e.label] : []));
  it('is there only with the experiment on', () => {
    expect(entries()).toEqual([]);
    expect(entries(() => {})).toEqual(['Download accessible PDF…']);
  });
});

describe('download for submission in the download menu', () => {
  it('is offered where the server takes it, and not where it refuses', () => {
    expect(offersSubmission({}, false), 'owner, editor, viewer, reviewer').toBe(true);
    expect(offersSubmission({ readOnly: true }, false), 'a read-only showcase answers 403').toBe(false);
    expect(offersSubmission({}, true), 'a guest may not typeset').toBe(false);
  });
  it('lists the entry only with a handler', () => {
    expect(ids(() => {})).toContain('submission');
    expect(ids()).not.toContain('submission');
  });
});
