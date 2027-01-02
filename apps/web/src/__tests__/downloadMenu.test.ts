import { describe, expect, it } from 'vitest';
import { downloadEntries, offersSubmission, type Downloads } from '../components/DownloadMenu';

const ids = (onSubmission?: () => void) =>
  downloadEntries({ projectId: 'p', branch: 'main', pdfUrl: null, pdfName: 'p.pdf', outputs: [], onSubmission }).map((e) => ('id' in e ? e.id : e.kind));

describe('the accessible PDF in the download menu', () => {
  const entry = (more: Partial<Downloads>) =>
    downloadEntries({ projectId: 'p', branch: 'main', pdfUrl: null, pdfName: 'p.pdf', outputs: [], ...more }).find((e) => 'id' in e && e.id === 'accessible');
  it('is there where it can be made, as a beta', () => {
    expect(entry({})).toBeUndefined();
    expect(entry({ onAccessible: () => {} })).toMatchObject({ label: 'Accessible PDF…', badge: 'Beta', detail: 'For screen readers, following PDF/UA' });
  });
  it('says what it is made from while the preview shows another document', () => {
    expect(entry({ onAccessible: () => {}, accessibleOf: 'paper.tex' })).toMatchObject({ detail: 'For screen readers. Made from paper.tex, the main document.' });
  });
  it('is there and disabled, with the reason, where there is nothing to make it from', () => {
    expect(entry({ onAccessible: () => {}, accessibleOf: 'paper.tex', accessibleNot: 'There is no .tex file to make it from' })).toMatchObject({ disabled: true, detail: 'There is no .tex file to make it from' });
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
