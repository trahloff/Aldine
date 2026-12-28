/** What the pages in the preview are, when they are not simply the newest text typeset without errors. */
export interface PdfState {
  /** The last run made no PDF: the pages are of an earlier one. */
  stale: boolean;
  /** The run the pages are of reported errors; null when nobody knows. */
  errors: boolean | null;
  /** The project was just opened, or another document's numbers changed: a newer typeset is due. */
  outdated?: boolean | 'numbers';
  compiling: boolean;
  auto: boolean;
  /** The Typeset shortcut as the person has it. */
  keys: string;
  /** A phone has no keys: the note names its Typeset button. */
  phone?: boolean;
  /** Cannot typeset, and hears nothing of a typeset until it is done. */
  guest?: boolean;
  /** The last request to typeset came to nothing: the service did not answer. */
  failed?: boolean;
}

/** The note over the pages, or undefined when there is nothing to say. */
export function pdfNote({ stale, errors, outdated, compiling, auto, keys, phone, guest, failed }: PdfState): string | undefined {
  const again = (it = '') => (phone ? `Tap Typeset to update ${it || 'the PDF'}.` : `Press ${keys} to typeset ${it && `${it} `}again.`);
  if (failed && !compiling) return `Could not typeset. This PDF is out of date${errors ? ', and its typeset had errors' : ''}.`;
  if (outdated === 'numbers' && !compiling) return `Page and line numbers from another document may be old.${guest ? '' : ` ${again()}`}`;
  if (outdated && guest) {
    if (stale) return `The newest typeset made no PDF. This is an earlier one${errors ? ', and it had errors' : errors === null ? '' : ' without errors'}.`;
    return `This is the last typeset PDF${errors ? ', and that typeset had errors' : ''}. It may be older than the text.`;
  }
  if (outdated) {
    const which = stale ? `the newest typeset made no PDF. This is an earlier one${errors ? ', and it had errors' : errors === null ? '' : ' without errors'}.`
      : errors ? 'this is the last typeset PDF, and that typeset had errors.'
      : null;
    if (compiling || auto) return which ? `Out of date: ${which} Typesetting again…` : 'Out of date: this is the last typeset PDF. Typesetting it again…';
    return which ? `Out of date: ${which} ${again()}` : `Out of date: this is the last typeset PDF. ${again('it')}`;
  }
  if (stale) return errors ? 'Preview is from an earlier typeset that had errors: text or figures may be missing' : errors === null ? 'Preview is from an earlier typeset' : 'Preview is from the last successful typeset';
  return errors ? 'This typeset had errors: text or figures may be missing or wrong' : undefined;
}
