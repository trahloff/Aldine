const DOC = 'https://github.com/trahloff/Aldine/blob/main/docs/ACCESSIBLE_PDF.md#how-well-it-reads';
/** The result of the last check, with its table in docs/ACCESSIBLE_PDF.md, "How well it reads": change both together. */
const LAST_CHECK = 'three in ten of the English papers still had at least one place that is read in a misleading way, and more than half of those in other languages';
const GUIDELINES = [
  ['WCAG 2.1', 'https://www.w3.org/TR/WCAG21/'],
  ['PDF/UA', 'https://pdfa.org/resource/iso-14289-pdfua/'],
  ['PDF techniques for WCAG', 'https://www.w3.org/WAI/WCAG21/Techniques/#pdf'],
];
const out = { target: '_blank', rel: 'noopener noreferrer' };

/** What an accessible PDF can be relied on for. It follows the guidelines named here and is never said to meet them: nobody has shown that it does. */
export default function AccessibleBeta() {
  return (
    <div className="access__beta" data-testid="accessible-beta">
      <p>
        This is a beta. The PDF is built to follow PDF/UA-1 and is made for screen readers, but in Aldine’s last check {LAST_CHECK}. Before you rely on the PDF, hear it with <strong>Read aloud…</strong> and, better still, have it checked by someone who uses a screen reader. Read aloud does not replace that check.{' '}
        <a href={DOC} {...out} data-testid="accessible-how-well">How well it reads</a>
      </p>
      <p data-testid="accessible-guidelines">
        Guidelines: {GUIDELINES.map(([name, url], i) => <span key={url}>{i > 0 && ', '}<a href={url} {...out}>{name}</a></span>)}. Links open in a new tab.
      </p>
    </div>
  );
}
