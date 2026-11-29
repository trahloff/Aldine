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

/**
 * `raw` with the line for `id` replaced, added, or (mark null) removed.
 * Every other line keeps its bytes, so blame keeps naming whoever wrote it.
 */
export function withMarkLine(raw: string | null, id: string, mark: (Mark & { what: string }) | null): string {
  const content = mark ? [id, mark.action, safe(mark.person), mark.date, safe(mark.what).slice(0, 200), safe(mark.reason)].join('\t') : null;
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

/** Who git says last wrote a line. */
export interface LineAuthor { committed: boolean; author: string; agent: boolean }

/**
 * Splits the lines into marks that count and lines that do not, with why.
 * A mark counts when its line is committed by a named person (not an
 * assistant, not the anonymous "Aldine") who is the person the line names.
 * A later line for the same id wins.
 */
export function countingItemMarks(lines: MarkLine[], blame: (line: number) => LineAuthor | undefined): { counting: Map<string, MarkLine>; ignored: Map<string, string> } {
  const counting = new Map<string, MarkLine>();
  const ignored = new Map<string, string>();
  for (const l of lines) {
    const who = blame(l.line);
    let why = '';
    if (!who || !who.committed) why = `The mark in ${MARKS_FILE} is not committed yet, so it does not count.`;
    else if (who.agent) why = `The mark in ${MARKS_FILE} was written by an assistant, so it does not count.`;
    else if (!who.author.trim() || who.author.trim() === 'Aldine' || who.author.trim() !== l.person) why = `The mark in ${MARKS_FILE} was committed by someone other than the person it names, so it does not count.`;
    if (why) { if (!counting.has(l.id)) ignored.set(l.id, why); continue; }
    counting.set(l.id, l);
    ignored.delete(l.id);
  }
  return { counting, ignored };
}

