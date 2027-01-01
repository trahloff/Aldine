import { describe, expect, it } from 'vitest';
import type { AccessibleReport, OpenQuestion } from '../../api';
import { byHand, headPlan, nameOf, ownProblem, ownWords, questionKeys, sayPlan, toldOf, usedText, type AnswerPlan } from '../questions';
import { describePlan } from '../describe';
import { verdict } from '../report';

const apply = (text: string, plan: AnswerPlan) => ('refused' in plan ? plan.refused : [...plan.changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text));
const say = (text: string, tex: string, value: string | null) => apply(text, sayPlan(text, tex, value));
const paper = (...before: string[]) => ['\\documentclass{article}', ...before, '\\begin{document}', '% say q^a = power', '$q^a$', '\\end{document}', ''].join('\n');

describe('an answer about the notation in the source', () => {
  it('stands directly above \\begin{document}, behind the ones before it', () => {
    const one = say(paper(), 'q^a', 'label');
    expect(one).toBe(paper('% !say q^a = label'));
    expect(say(one, '\\sim', 'has the law')).toBe(paper('% !say q^a = label', '% !say \\sim = has the law'));
  });
  it('replaces the line of the same notation, and no other', () => {
    const others = ['% !say q^ab = power', '% !say q^{a} = power', '%% !say  q^a = label', '% a note: !say q^a = power', '\\usepackage{amsmath} % !say q^a = power'];
    expect(say(paper(...others), 'q^a', 'power')).toBe(paper(...others.map((l, i) => (i === 2 ? '%% !say  q^a = power' : l))));
    expect(sayPlan(paper('% !say q^a = label'), 'q^a', 'label')).toEqual({ changes: [] });
  });
  it('is taken out again without a trace', () => {
    for (const tex of ['q^a', '\\sim', 'x_{i=1}', '=', 'a=b', 'a = b', '\\{', '\\left\\{', '{', '\\%', '|', '\\|', '\\#', '*', '\\mathbf{v}^{k+1}']) {
      const once = say(paper('% kept'), tex, 'label');
      expect(once).toBe(paper('% kept', `% !say ${tex} = label`));
      expect(say(once, tex, 'other words')).toBe(paper('% kept', `% !say ${tex} = other words`));
      expect(say(once, tex, null)).toBe(paper('% kept'));
    }
    expect(sayPlan(paper(), 'q^a', null)).toEqual({ changes: [] });
    // as the compiler parts them: at the last = between two spaces
    expect(say(paper('% !say a = b = c'), 'a = b', 'd')).toBe(paper('% !say a = b = d'));
    expect(say(paper('% !say a=b'), 'a', 'd')).toBe(paper('% !say a=b', '% !say a = d'));
  });
  it('leaves one line where there were several', () => {
    expect(say(paper('% !say q^a = label', '% other', '% !say q^a = index'), 'q^a', 'power')).toBe(paper('% other', '% !say q^a = power'));
    expect(say(paper('% !say q^a = label', '% other', '% !say q^a = index'), 'q^a', null)).toBe(paper('% other'));
  });
  it('is found below \\begin{document} too, where the compiler reads it', () => {
    const text = `${paper()}% !say q^a = power\n`;
    expect(say(text, 'q^a', 'label')).toBe(`${paper()}% !say q^a = label\n`);
    expect(say(text, 'q^a', null)).toBe(paper());
  });
  it('is not written twice when the one there is stands elsewhere', () => {
    for (const value of ['power', null]) expect(sayPlan(paper('% !say \\vv^k = label'), '\\mathbf{v}^k', value, true)).toEqual({ refused: 'elsewhere' });
    expect(apply(paper('% !say q^a = label'), sayPlan(paper('% !say q^a = label'), 'q^a', null, true))).toBe(paper());
  });
  it('is changed where it stands, as it is typed there', () => {
    const chapter = (...lines: string[]) => ['\\section{Mills}', ...lines, '$\\vv^k$', ''].join('\n');
    const typed = { line: 2, tex: '\\vv^k' };
    const change = (text: string, value: string | null, said = typed) => apply(text, sayPlan(text, '\\mathbf{v}^k', value, true, said));
    expect(change(chapter('% !say \\vv^k = label'), 'power')).toBe(chapter('% !say \\vv^k = power'));
    expect(change(chapter('% !say \\vv^k = label'), null)).toBe(chapter());
    // lines written above it since, and others for other notations
    const moved = ['% !say \\vv^j = label', 'New words.', '', '  %% !say \\vv^k  = label', '% \\vv^k = label'];
    expect(change(chapter(...moved), 'power')).toBe(chapter(...moved.map((l, i) => (i === 3 ? '  %% !say \\vv^k  = power' : l))));
    expect(change(chapter(...moved), null)).toBe(chapter(...moved.filter((_, i) => i !== 3)));
    // both spellings in one file: the last counts, and none is left to come back
    const both = chapter('% !say \\mathbf{v}^k = label', '% !say \\vv^k = label');
    expect([change(both, 'power'), change(both, null)]).toEqual([chapter('% !say \\vv^k = power'), chapter()]);
    expect(change(chapter('% !say $\\vv^k$ = label').replace(/\n/g, '\r\n'), 'power', { line: 2, tex: '$\\vv^k$' })).toBe(chapter('% !say $\\vv^k$ = power').replace(/\n/g, '\r\n'));
  });
  it('is refused when its line says something else now, or is gone', () => {
    for (const text of ['', '% !say \\vv^j = label', '% !say \\vv^k', '% say \\vv^k = label', '\\vv^k = label']) {
      for (const value of ['power', null]) expect(sayPlan(text, '\\mathbf{v}^k', value, true, { line: 1, tex: '\\vv^k' })).toEqual({ refused: 'elsewhere' });
    }
  });
  it('is found where only the compiler reads a comment, the nearest of several', () => {
    const shown = (a: string, b: string) => `\\begin{verbatim}\n${a}\n\n\n  ${b}\n\\end{verbatim}\n`;
    const [old, now] = ['% !say q^a = label', '% !say q^a = power'];
    expect(apply(shown(old, old), sayPlan(shown(old, old), 'q^a', 'power', true, { line: 4, tex: 'q^a' }))).toBe(shown(old, now));
    expect(apply(shown(old, old), sayPlan(shown(old, old), 'q^a', 'power', true, { line: 1, tex: 'q^a' }))).toBe(shown(now, old));
  });
  it('goes above a line that \\begin{document} shares with something else', () => {
    expect(say('\\documentclass{article}\\title{Mills}\\begin{document}Text\\end{document}', 'q^a', 'label')).toBe('% !say q^a = label\n\\documentclass{article}\\title{Mills}\\begin{document}Text\\end{document}');
    expect(say('\\title{A}\n  \\begin {document}\n', 'q^a', 'label')).toBe('\\title{A}\n  % !say q^a = label\n  \\begin {document}\n');
  });
  it('is refused in a file without \\begin{document}', () => {
    expect(say('\\input{start}\n$q^a$\n\\end{document}\n', 'q^a', 'label')).toBe('nowhere');
    expect(say('% \\begin{document}\n$q^a$', 'q^a', 'label')).toBe('nowhere');
    expect(say('', 'q^a', 'label')).toBe('nowhere');
  });
  it('passes over what TeX does not read as the preamble', () => {
    const file = ['\\begin{filecontents}{a.tex}', '% !say q^a = power', '\\begin{document}', '\\end{filecontents}', '% \\begin{document}'];
    expect(say(paper(...file), 'q^a', 'label')).toBe(paper(...file, '% !say q^a = label'));
  });
  it('keeps the line ends of a file from Windows', () => {
    const crlf = (t: string) => t.replace(/\n/g, '\r\n');
    const once = say(crlf(paper('% kept')), 'q^a', 'label');
    expect(once).toBe(crlf(paper('% kept', '% !say q^a = label')));
    expect(sayPlan(once, 'q^a', 'label')).toEqual({ changes: [] });
    expect(say(once, 'q^a', 'power')).toBe(crlf(paper('% kept', '% !say q^a = power')));
    expect(say(once, 'q^a', null)).toBe(crlf(paper('% kept')));
  });
});

describe('the head of a table in the source', () => {
  const table = '\\begin{tabular}{ll}\nMill & Sails\\\\\n\\end{tabular}\n';
  const text = `\\section{Mills}\n${table}${table}`;
  const at = (line: number, nth: number) => ({ line, source: '\\begin{tabular}{ll}', twin: { nth, of: 2 } });
  const head = (t: string, place: Parameters<typeof headPlan>[1], value: string | null) => apply(t, headPlan(t, place, value));
  it('stands directly above its table, also when the lines have moved', () => {
    const first = head(text, at(2, 1), 'first row');
    expect(first).toBe(`\\section{Mills}\n% !header = first row\n${table}${table}`);
    const both = head(first, at(5, 2), 'none');
    expect(both).toBe(`\\section{Mills}\n% !header = first row\n${table}% !header = none\n${table}`);
    expect(head(both, at(5, 2), 'first row')).toBe(`\\section{Mills}\n% !header = first row\n${table}% !header = first row\n${table}`);
    expect(head(head(both, at(5, 2), null), at(2, 1), null)).toBe(text);
  });
  it('keeps other comments, the indent and the line ends', () => {
    const t = '% a note\r\n  \\begin{tabular}{l}\r\nA\\\\\r\n\\end{tabular}\r\n';
    const place = { line: 2, source: '\\begin{tabular}{l}', twin: { nth: 1, of: 1 } };
    const once = head(t, place, 'none');
    expect(once).toBe(t.replace('  \\begin', '  % !header = none\r\n  \\begin'));
    expect(head(once, place, 'first row')).toBe(once.replace('none', 'first row'));
    expect(head(once, place, null)).toBe(t);
  });
  it('replaces the one there is, in the table or above its float, and leaves that of another table', () => {
    const float = (above: string, inside = '') => `\\begin{tabular}{ll}\n% !header = none\nA\\\\\n\\end{tabular}\n${above}\\begin{table}\n\\caption{Mills}\n${table.replace('Mill', `${inside}Mill`)}\\end{table}\n`;
    const place = { line: 9, source: '\\begin{tabular}{ll}', twin: { nth: 2, of: 2 } };
    expect(head(float('% !header = none\n'), place, 'first row')).toBe(float('% !header = first row\n'));
    expect(head(float('% !header = none\n'), place, null)).toBe(float(''));
    expect(head(float('', '%% !Header=none\n'), place, '2 rows')).toBe(float('', '%% !Header= 2 rows\n'));
    // the one in the table counts
    expect(head(float('% !header = first column\n', '% !header = none\n'), place, 'first row')).toBe(float('', '% !header = first row\n'));
    expect(head(float(''), place, 'first row')).toBe(float('').replace('{Mills}\n', '{Mills}\n% !header = first row\n'));
  });
  it('goes above the table when the line is one of its rows or its end', () => {
    const rows = `% !header = none\n\\end{tabular}\n\\begin{table}\n\\begin{tabular}{l}\n\\begin{array}{c}1\\end{array}\\\\\nMill\\\\\n\\end{tabular}\n\\end{table}\n`;
    for (const [line, source] of [[5, '\\begin{array}{c}1\\end{array}\\\\'], [6, 'Mill\\\\'], [4, '\\begin{tabular}{l}']] as Array<[number, string]>) {
      const place = { line, source, twin: { nth: 1, of: 1 } };
      const once = head(rows, place, 'first row');
      expect(once).toBe(rows.replace('\\begin{tabular}', '% !header = first row\n\\begin{tabular}'));
      expect(head(once, place, null)).toBe(rows);
    }
    const end = '\\begin{tabularx}{5cm}{l}\nMill\\\\\n\\end{tabularx}';
    expect(head(end, { line: 3, source: '\\end{tabularx}', twin: { nth: 1, of: 1 } }, 'none')).toBe(`% !header = none\n${end}`);
  });
  it('finds the one of a table reported with the line that ends it', () => {
    const t = '\\begin{tabularx}{5cm}{ll}\n% !header = none\nMill & Sails\\\\\n\\end{tabularx}\n';
    expect(head(t, { line: 4, source: '\\end{tabularx}', twin: { nth: 1, of: 1 } }, 'first row')).toBe(t.replace('none', 'first row'));
  });
  it('is refused when the table is gone', () => {
    expect(head('Nothing', at(2, 1), 'none')).toBe('gone');
    expect(head(text, { line: 2, source: null, twin: null }, 'none')).toBe('gone');
  });
  it('takes heads further down and several columns', () => {
    const many = `rows ${Array.from({ length: 20 }, (_, i) => 101 + i * 7).join(', ')} and 3 columns`;
    let now = text;
    for (const value of ['2 columns', 'rows 1, 7 and 13', 'rows 1, 4 and first column', 'first row and 2 columns', many]) {
      now = head(now, at(2, 1), value);
      expect(now).toBe(`\\section{Mills}\n% !header = ${value}\n${table}${table}`);
    }
    expect(head(now, at(2, 1), null)).toBe(text);
  });
  it('puts in and takes out whole lines, however little differs', () => {
    const old = `% !header = first row\n${table}`;
    expect(headPlan(old, { line: 2, source: '\\begin{tabular}{ll}', twin: null }, 'first column')).toEqual({ changes: [{ from: 0, to: 22, insert: '% !header = first column\n' }] });
    const answer = paper('% !say q^a = label');
    expect(sayPlan(answer, 'q^a', 'labels')).toEqual({ changes: [{ from: 24, to: 43, insert: '% !say q^a = labels\n' }] });
  });
  it('is found where the report says it stands', () => {
    // neither the table nor its first line is known
    const unknown = { line: null, source: null, twin: null };
    const t = `A\n% !header = none\n\\mytable\n`;
    expect(apply(t, headPlan(t, unknown, 'first row', { line: 2 }))).toBe(t.replace('none', 'first row'));
    expect(apply(t, headPlan(t, unknown, null, { line: 2 }))).toBe('A\n\\mytable\n');
    for (const line of [1, 3, 40]) expect(headPlan(t, unknown, null, { line })).toEqual({ refused: 'gone' });
    // farther above its table than another would be looked for, and moved with it
    const far = `% !header = none\n${'Words.\n'.repeat(20)}${table}`;
    const place = { line: 22, source: '\\begin{tabular}{ll}', twin: { nth: 1, of: 1 } };
    for (const above of ['', 'New.\n\n']) expect(apply(above + far, headPlan(above + far, place, 'first row', { line: 1 }))).toBe(above + far.replace('none', 'first row'));
    // and of two the one that counts
    const two = `% !header = none\n${'Words.\n'.repeat(20)}% !header = none\n${table}`;
    expect(apply(two, headPlan(two, { ...place, line: 23 }, null, { line: 22 }))).toBe(far);
  });
  it('lets a description above the same line be', () => {
    const t = '\\pair{a}{b}';
    const place = { line: 1, source: t, twin: { nth: 1, of: 1 } };
    const once = head(t, place, 'none');
    expect(describePlan(once, { ...place, kind: 'other', graphic: null, nth: 1 }, 'Two')).toEqual({ changes: [{ from: 17, to: 17, insert: '% !alt = Two\n' }], line: 3 });
  });
});

const question = (q: Partial<OpenQuestion> = {}): OpenQuestion => ({ kind: 'script', notation: 'q^a', tex: 'q^a', options: [{ answer: 'power', told: 'q to the a' }, { answer: 'label', told: 'q superscript a' }], now: 'q superscript a', times: 3, file: 'main.tex', line: 4, page: 2, answer: null, source: '$q^a$', twin: null, ...q });
const report = (r: Partial<AccessibleReport> = {}): AccessibleReport => ({
  passed: true, title: null, language: null, pages: { total: 1, equal: 1, standIn: [], different: [] },
  figures: [], described: 0, decorative: 0, named: [], fonts: [], symbols: [], untagged: [], notes: [], avoid: [], webError: null, ...r,
});

describe('what the dialog says about questions', () => {
  it('takes short plain words of the author', () => {
    expect([ownProblem('has the distribution'), ownProblem(' ähnlich wie '), ownProblem('x'.repeat(60))]).toEqual([null, null, null]);
    expect(ownProblem('  ')).toContain('Write how');
    for (const bad of ['\\sim', '50 %', '{a', 'a = b', '-a', '<b>', 'a\u202eb', 'a:b']) expect(ownProblem(bad), bad).toContain('Write plain words');
    expect([ownProblem("Young's (weak) law, no. 2"), ownWords(' has   the\nlaw ')]).toEqual([null, 'has the law']);
    expect(ownProblem('x'.repeat(61))).toContain('60');
  });
  it('says how often a notation is there, and where first', () => {
    expect([question(), question({ times: 1 }), question({ times: 1200, page: null }), question({ times: 1, page: null }), question({ kind: 'table', times: 1 }), question({ kind: 'table', times: 4 })].map(usedText))
      .toEqual(['Used 3 times, first on page 2', 'Used once, on page 2', 'Used 1,200 times', 'Used once', '', '4 tables like this']);
    expect([question(), question({ kind: 'table', tex: '', notation: '' }), question({ kind: 'table', tex: '', notation: '', page: null })].map(nameOf)).toEqual(['q^a', 'Table on page 2', 'Table']);
    expect([toldOf(question(), 'power'), toldOf(question(), 'my words')]).toEqual(['q to the a', 'my words']);
    expect([byHand(question(), 'label'), byHand(question({ kind: 'table' }), 'none')]).toEqual(['% !say q^a = label', '% !header = none']);
  });
  it('knows a question again in the next report', () => {
    const table = question({ kind: 'table', tex: '', notation: 'Table 1' });
    const keys = questionKeys(report({ open: { ask: [question(), table, table], more: 0 } }));
    expect(new Set(keys).size).toBe(3);
    expect(questionKeys(report({ open: { ask: [table, question({ line: 9, page: 3, times: 8 })], more: 0 } }))).toEqual([keys[1], keys[0]]);
    expect([questionKeys(null), questionKeys(report())]).toEqual([[], []]);
  });
  it('offers questions, and a paper that is ready stays ready', () => {
    const r = report({ open: { ask: [question()], more: 0 } });
    expect(verdict(r, true, 0, 0, 3)).toEqual({ state: 'ready', text: 'The accessible PDF is ready. 3 questions could make it read better.' });
    expect(verdict(r, true, 0, 0, 1)).toEqual({ state: 'ready', text: 'The accessible PDF is ready. 1 question could make it read better.' });
    expect(verdict(r, true, 0, 0, 0, 1)).toEqual({ state: 'ready', text: 'The accessible PDF is ready. 1 question is done in the source. Make the PDF again to use the answer.' });
    expect(verdict(r, true, 0, 0, 0, 0).text).toBe('The accessible PDF is ready. There is nothing left for you to do.');
  });
  it('tells questions apart from what is open', () => {
    const f = { file: 'main.tex', line: 8, page: 2, kind: 'includegraphics' as const, graphic: 'a', label: 'Figure 1', caption: null, part: 1, parts: 1, nth: 1, source: null };
    const r = report({ passed: false, figures: [f], open: { ask: [question()], more: 0 } });
    expect(verdict(r, true, 1, 0, 2)).toEqual({ state: 'open', text: 'You can download the PDF, but it is not ready yet: 1 figure has no description. 2 questions could make it read better.' });
    expect(verdict(r, true, 0, 1, 1, 2).text).toBe('1 figure and 2 questions are done in the source. Make the PDF again to put them in. 1 question could make it read better.');
  });
});
