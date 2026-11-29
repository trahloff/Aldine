/**
 * submission.checked, the committed record of what a person checked by hand
 * or dismissed in "Check before submission" (docs/PRESUBMISSION.md). Kept
 * free of server imports: the MCP guards and the route guard read it.
 */

export const MARKS_FILE = 'submission.checked';
export const MARKS_HEADER = [
  '# Pre-submission check items a person checked by hand or dismissed (Aldine).',
  '# One per line, separated by tabs: item id, checked or dismissed, person, date, item, reason.',
  '# The id is taken from the flagged text: changing that text voids the line.',
];
export type MarkAction = 'checked' | 'dismissed';

export interface Mark { action: MarkAction; person: string; date: string; reason: string }

export interface MarkLine extends Mark { id: string; line: number }

export function parseMarks(text: string): MarkLine[] {
  const out: MarkLine[] = [];
  text.split('\n').forEach((raw, i) => {
    const l = raw.replace(/\r$/, '');
    if (!l.trim() || l.trimStart().startsWith('#') || l.length > 2000) return;
    const [id, action, person, date, , reason] = l.split('\t').map((s) => s.trim());
    if (!/^[0-9a-f]{16}$/.test(id ?? '') || (action !== 'checked' && action !== 'dismissed')) return;
    out.push({ id, action, person: person ?? '', date: date ?? '', reason: reason ?? '', line: i + 1 });
  });
  return out;
}

/** Whether a project path is the marks file, as a case-insensitive file system would read it. */
export function isMarksPath(rel: unknown): boolean {
  if (typeof rel !== 'string') return false;
  return rel.replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/\/+$/, '').toLowerCase() === MARKS_FILE;
}

const safe = (x: string) => x.replace(/[\t\r\n]+/g, ' ').trim();

/** The line a mark is written as: what its attestation covers. */
export function markLineText(id: string, mark: Mark & { what: string }): string {
  return [id, mark.action, safe(mark.person), mark.date, safe(mark.what).slice(0, 200), safe(mark.reason)].join('\t');
}

/**
 * `raw` with the line for `id` replaced, added, or (mark null) removed.
 * Every other line keeps its bytes, so blame keeps naming whoever wrote it.
 */
export function withMarkLine(raw: string | null, id: string, mark: (Mark & { what: string }) | null): string {
  const content = mark ? markLineText(id, mark) : null;
  if (raw === null || raw === '') return content ? [...MARKS_HEADER, content].join('\n') + '\n' : '';
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const parts = raw.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const isId = (p: string) => { const t = p.replace(/\r?\n$/, ''); return !t.trimStart().startsWith('#') && t.split('\t')[0].trim() === id; };
  const at = parts.findIndex(isId);
  if (at !== -1) {
    const ending = /\r?\n$/.exec(parts[at])?.[0] ?? '';
    return parts.map((p, i) => (i === at ? (content === null ? '' : content + ending) : isId(p) ? '' : p)).join('');
  }
  if (content === null) return raw;
  if (raw.endsWith('\n')) return raw + content + eol;
  return parts.slice(0, -1).join('') + content + eol + parts[parts.length - 1];
}

/** What git and the attestation trailer say about a line (attestation-read.ts). */
export interface LineWitness { committed: boolean; agent: boolean; attester: { id: string; name: string } | null }

/** Why a line without a valid attestation does not count. */
export function notCountedReason(who: LineWitness | undefined, what: string, action: string): string {
  if (!who || !who.committed) return `${what} is not committed yet, so it does not count.`;
  if (who.agent) return `${what} was written by an assistant, so it does not count.`;
  return `${what} was not written by ${action} under a person's account, so it does not count.`;
}

/**
 * Splits the lines into marks that count and lines that do not, with why.
 * A mark counts only when the commit that last changed its line carries a
 * valid attestation (attestation.ts); the person shown is the attester, not
 * the name in the line. A later line for the same id wins.
 */
export function countingItemMarks(lines: MarkLine[], witness: (line: number) => LineWitness | undefined): { counting: Map<string, MarkLine>; ignored: Map<string, string> } {
  const counting = new Map<string, MarkLine>();
  const ignored = new Map<string, string>();
  for (const l of lines) {
    const who = witness(l.line);
    if (!who?.committed || !who.attester) {
      if (!counting.has(l.id)) ignored.set(l.id, notCountedReason(who, `The mark in ${MARKS_FILE}`, '“Checked by hand” or “Dismiss”'));
      continue;
    }
    counting.set(l.id, { ...l, person: who.attester.name });
    ignored.delete(l.id);
  }
  return { counting, ignored };
}
