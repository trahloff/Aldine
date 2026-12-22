import { FENCE, cells, closesFence, isSeparator } from './memory-lint.js';

/** Project memory: what people decided (docs/PROJECT_MEMORY.md). */
export const DECISIONS_FILE = 'DECISIONS.md';

/** One line of the decisions table; the values are cells already, without line breaks or bare pipes. */
export interface DecisionRow { date: string; decision: string; why: string; by: string }

/**
 * DECISIONS.md with a row added to the decisions table (the template's Date |
 * Decision | Why | By, or whichever of those columns it has), after its last
 * row; without a table, a new one at the end. `row` is the line added; null
 * when the text ends inside a code block, where a table would not be one.
 */
export function withDecisionRow(raw: string | null, r: DecisionRow): { text: string; row: string } | null {
  const value = (name: string) => {
    const n = name.toLowerCase();
    return n === 'date' || n === 'decision' || n === 'why' || n === 'by' ? r[n] : '';
  };
  const text = raw ?? '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let fence: string | null = null;
  let table: { header: string[]; last: number } | null = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE.exec(l);
    if (fence) { if (closesFence(l, f, fence)) fence = null; continue; }
    if (f) { fence = f[1]; continue; }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && isSeparator(lines[i + 1]) && cells(l).some((c) => /^decision$/i.test(c))) {
      let last = i + 1;
      while (last + 1 < lines.length && /^\s*\|/.test(lines[last + 1])) last++;
      table = { header: cells(l), last };
    }
  }
  if (table) {
    const row = `| ${table.header.map(value).join(' | ')} |`;
    lines.splice(table.last + 1, 0, row);
    return { text: lines.join(eol), row };
  }
  if (fence) return null;
  const row = `| ${['Date', 'Decision', 'Why', 'By'].map(value).join(' | ')} |`;
  const block = ['| Date | Decision | Why | By |', '|---|---|---|---|', row];
  if (!text.trim()) return { text: ['# Decisions', '', ...block, ''].join('\n'), row };
  const gap = text.endsWith(eol + eol) ? '' : text.endsWith(eol) ? eol : eol + eol;
  return { text: text + gap + block.join(eol) + eol, row };
}
