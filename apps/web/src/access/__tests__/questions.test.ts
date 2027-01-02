import { describe, expect, it } from 'vitest';
import type { AccessibleReport, AccessibleTable, OpenQuestion } from '../../api';
import { answersOf, byHand, headFile, headPlan, headsPlan, nameOf, ownProblem, ownWords, questionKeys, saidHead, sayPlan, spotsOf, toldOf, usedText, writeHeads, type AnswerPlan } from '../questions';
import { describePlan, type TextChange } from '../describe';
import { tableKeys } from '../tables';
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
  it('is changed in another file than its table, and never written twice', () => {
    // a table of loaves in main.tex; its answer is the second of three in tables.sty
    const place = { file: 'main.tex', line: 9, source: '\\loaves', twin: { nth: 1, of: 1 } };
    const sty = '% !header = none\n\\def\\bricks{}\n% !header = first row\n\\def\\loaves{}\n% !header = first row\n\\def\\rain{}\n';
    const said = { file: 'tables.sty', line: 3, source: '% !header = first row', twin: { nth: 1, of: 2 } };
    const at = (t: string, value: string | null, s: Parameters<typeof headPlan>[3] = said) => apply(t, headPlan(t, place, value, s));
    const changed = sty.replace('first row', '2 rows');
    expect(headFile(place, said)).toBe('tables.sty');
    expect(at(sty, '2 rows')).toBe(changed);
    expect(at(sty, null)).toBe(sty.replace('% !header = first row\n', ''));
    expect(at(`New.\n\n${sty}`, '2 rows')).toBe(`New.\n\n${changed}`);
    // what was written since is what stands there now
    expect(at(changed, 'none', { ...said, now: '2 rows' })).toBe(sty.replace('first row', 'none'));
    // gone, or not to be told from those of other tables
    for (const t of ['', 'Words.\n', changed, `New.\n${changed}`, sty.replace('% !header = first row\n', '')]) for (const value of ['2 columns', null]) expect(at(t, value), t).toBe('elsewhere');
  });
  it('is not taken from another table when its own is lost', () => {
    const t = `% !header = none\n${table}${'Words.\n'.repeat(20)}${table}`;
    const place = { file: 'a.tex', line: 25, source: '\\begin{tabular}{ll}', twin: { nth: 2, of: 2 } };
    const said = { file: 'a.tex', line: 9, source: '% !header = first row', twin: { nth: 1, of: 1 } };
    expect(headPlan(t, place, '2 rows', said)).toEqual({ refused: 'elsewhere' });
    // inside the table
    const inside = table.replace('\n', '\n% !header = first row\n');
    expect(apply(inside, headPlan(inside, { ...place, line: 1, twin: { nth: 1, of: 1 } }, '2 rows', { ...said, line: 2 }))).toBe(inside.replace('first row', '2 rows'));
  });
  it('stands where the report has it until it is taken out', () => {
    const at = { file: 'tables.sty', line: 3, source: null, twin: null };
    const wrote = { line: 5, row: null };
    expect([saidHead(at, undefined, false), saidHead(at, 'none', false, wrote)]).toEqual([at, { ...at, now: 'none', wrote }]);
    expect([saidHead(at, null, true), saidHead(at, 'none', true, wrote), saidHead(null, 'none', false), saidHead(undefined, undefined, false)]).toEqual([null, null, null, null]);
  });
  it('is found again after it was changed, where the lines have moved since the report', () => {
    const sty = 'New.\n% !header = 2 rows\nA\n% !header = first row\nB\n% !header = 2 rows\n';
    const job = (value: string, more = {}) => [{ place: { file: 'main.tex', line: 9, source: 'x', twin: null }, value, said: { file: 'a.sty', line: 3, source: '% !header = first row', twin: { nth: 1, of: 1 }, ...more } }];
    const first = headsPlan(sty, job('2 rows'));
    const once = apply(sty, first);
    expect([once, first.done]).toEqual([sty.replace('first row', '2 rows'), [{ wrote: { line: 4, row: null }, isThere: true }]]);
    expect(apply(once, headsPlan(once, job('none', { now: '2 rows', wrote: { line: 4, row: null } })))).toBe(sty.replace('first row', 'none'));
    // without the place none of the three can be told from the others
    expect(headsPlan(once, job('none', { now: '2 rows' })).done).toEqual([{ refused: 'elsewhere' }]);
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
    expect(verdict(r, true, 0, 0, 3)).toEqual({ state: 'ready', text: 'Your accessible PDF is made. 3 questions could make it read better. Listen to it before you share it.' });
    expect(verdict(r, true, 0, 0, 1)).toEqual({ state: 'ready', text: 'Your accessible PDF is made. 1 question could make it read better. Listen to it before you share it.' });
    expect(verdict(r, true, 0, 0, 0, 1)).toEqual({ state: 'ready', text: 'Your accessible PDF is made. 1 question is done in the source. Make the PDF again to use the answer.' });
    expect(verdict(r, true, 0, 0, 0, 0).text).toBe('Your accessible PDF is made, and Aldine’s check found nothing open. Listen to it before you share it.');
  });
  it('tells questions apart from what is open', () => {
    const f = { file: 'main.tex', line: 8, page: 2, kind: 'includegraphics' as const, graphic: 'a', label: 'Figure 1', caption: null, part: 1, parts: 1, nth: 1, source: null };
    const r = report({ passed: false, figures: [f], open: { ask: [question()], more: 0 } });
    expect(verdict(r, true, 1, 0, 2)).toEqual({ state: 'open', text: 'Your accessible PDF is made. 1 figure still needs a description. 2 questions could make it read better.' });
    expect(verdict(r, true, 0, 1, 1, 2).text).toBe('1 figure and 2 questions are done in the source. Make the PDF again to put them in. 1 question could make it read better.');
  });
});

describe('one answer for several tables', () => {
  const loaf = (name: string) => `\\begin{tabular}{lr}\nLoaf & ${name}\\\\\n\\end{tabular}\n`;
  const main = `${loaf('North')}${loaf('South')}${loaf('West')}`;
  const kilns = `Bricks.\n${loaf('East')}`;
  const SOURCE = '\\begin{tabular}{lr}';
  const at = (file: string, line: number, nth = 1, of = 1) => ({ file, line, source: SOURCE, twin: { nth, of } });
  const [north, south, east] = [at('main.tex', 1, 1, 3), at('main.tex', 4, 2, 3), at('kilns.tex', 2)];
  const q = question({ kind: 'table', notation: '', tex: '', times: 3, page: 1, now: 'none', options: [{ answer: 'first row', told: 'x' }], ...north, also: [south, east] });
  const table = (place: typeof north, more: Partial<AccessibleTable> = {}): AccessibleTable => ({ ...place, page: 1, name: 'Loaves', cells: [['Loaf', 'x']], rows: 1, columns: 2, head: { rows: 0, columns: [] }, said: false, build: 'lr/1', ...more });
  const of = (ask: OpenQuestion[], tables?: AccessibleTable[]) => {
    const r = report({ open: { ask, more: 0 }, ...(tables && { tables }) });
    const asks = questionKeys(r);
    const keys = tableKeys(r, asks);
    return { asks, keys, spots: spotsOf(r, asks, keys) };
  };
  /** A project of files, and what was edited in turn. */
  const project = (files: Record<string, string>) => {
    const edited: string[] = [];
    const edit = (file: string, change: (text: string) => TextChange[] | null) => {
      edited.push(file);
      if (!(file in files)) return Promise.resolve(false);
      const changes = change(files[file]);
      if (changes) files[file] = apply(files[file], { changes });
      return Promise.resolve(true);
    };
    return { files, edited, edit };
  };
  const above = (text: string, line: number, answer: string) => text.split('\n').flatMap((l, i) => (i === line - 1 ? [`% !header = ${answer}`, l] : [l])).join('\n');
  const isOpen = () => true;

  it('is kept for each under its own name, listed or not', () => {
    const { asks, keys, spots } = of([question(), q], [table(at('main.tex', 7, 3, 3)), table(north), table(south)]);
    expect(keys.map((k) => k.ask)).toEqual([-1, 1, 1]);
    expect(spots.map((s) => s.map((x) => x.key))).toEqual([[asks[0]], [keys[1].id, keys[2].id, '["at","kilns.tex",2]']]);
    expect(spots[1].map((s) => s.table)).toEqual([1, 2, -1]);
    // about one table it is kept with the question, as before
    const alone = of([{ ...q, also: [] }], [table(north)]);
    expect([alone.keys[0].answer, alone.spots[0][0].key]).toEqual([alone.asks[0], alone.asks[0]]);
  });
  it('is given once every table has it', () => {
    const [spots] = of([q]).spots;
    const [a, b, c] = spots.map((s) => s.key);
    const now = (answers: Record<string, string | null>, x = q) => { const { given, has, isPart } = answersOf(x, spots, answers); return [given, has, isPart]; };
    expect([now({}), now({ [a]: 'none', [b]: 'none' }), now({ [a]: 'none', [b]: 'none', [c]: 'none' }), now({ [a]: null, [b]: null, [c]: null })]).toEqual([[undefined, 0, false], [undefined, 2, true], ['none', 3, false], [null, 0, false]]);
    const old = { ...q, answer: 'first row' };
    expect([now({}, old), now({ [b]: null }, old), now({ [a]: null, [b]: null, [c]: null }, old)]).toEqual([[undefined, 3, false], [undefined, 2, true], [null, 0, false]]);
    expect(answersOf(old, spots, { [a]: null }).one).toBe('first row');
  });
  it('goes above each, in one edit for each file, and is changed and taken out with the others', async () => {
    const { files, edited, edit } = project({ 'main.tex': main, 'kilns.tex': kilns });
    const [spots] = of([q]).spots;
    const all = (value: string | null, values = spots.map(() => value)) => writeHeads(spots.map((place, k) => ({ place, value: values[k], said: null })), edit, isOpen);
    const got = await all('first row');
    expect(files).toEqual({ 'main.tex': above(above(main, 4, 'first row'), 1, 'first row'), 'kilns.tex': above(kilns, 2, 'first row') });
    expect(edited).toEqual(['main.tex', 'kilns.tex']);
    expect(got).toEqual([{ wrote: { line: 1, row: 2 }, isThere: false }, { wrote: { line: 5, row: 6 }, isThere: false }, { wrote: { line: 2, row: 3 }, isThere: false }]);
    // each may keep a head of its own
    await all('', ['none', 'rows 1, 30', 'none']);
    expect(files['main.tex']).toBe(above(above(main, 4, 'rows 1, 30'), 1, 'none'));
    await all(null);
    expect(files).toEqual({ 'main.tex': main, 'kilns.tex': kilns });
  });
  it('is written for the others when one cannot be', async () => {
    const { files, edit } = project({ 'main.tex': main.replace(loaf('South'), '').replace(loaf('West'), '') });
    const spots = [...of([q]).spots[0], ...of([{ ...q, ...at('figures.pgf', 1) }]).spots[0].slice(0, 1)];
    const got = await writeHeads(spots.map((place) => ({ place, value: 'none', said: null })), edit, isOpen);
    expect(files['main.tex']).toBe(`% !header = none\n${loaf('North')}`);
    expect(got!.map((g) => ('problem' in g ? g.problem : 'done'))).toEqual([
      'done', 'This table is no longer in main.tex. Make the PDF again to renew the list.', 'kilns.tex did not open for editing, so nothing was changed. Try again.',
      'Aldine does not know where to write the answer. Write this above it yourself: % !header = none',
    ]);
    expect(await writeHeads([{ place: spots[0], value: 'none', said: null }], edit, () => false)).toBeNull();
  });
  it('changes the comments the report has, where they stand', async () => {
    const sty = '% !header = first row\n\\def\\loaves{}\n';
    const { files, edit } = project({ 'main.tex': above(main, 4, 'first row'), 'kilns.tex': kilns, 'loaves.sty': sty });
    const note = (file: string, line: number, nth = 1, n = 1) => ({ file, line, source: '% !header = first row', twin: { nth, of: n } });
    const old = { ...q, ...north, answer: 'first row', also: [{ ...south, line: 5 }], said: { file: 'loaves.sty', line: 1, tex: '', also: [note('main.tex', 4)] } };
    const spots = of([old]).spots[0];
    expect(spots.map((s) => s.said?.file)).toEqual(['loaves.sty', 'main.tex']);
    const write = (value: string | null) => writeHeads(spots.map((place) => ({ place, value, said: place.said })), edit, isOpen);
    await write('2 rows');
    expect(files).toEqual({ 'main.tex': above(main, 4, '2 rows'), 'kilns.tex': kilns, 'loaves.sty': sty.replace('first row', '2 rows') });
    // the comments alone, as when the tables are not named
    const bare = of([{ ...old, also: undefined, said: { ...old.said, also: [note('main.tex', 4), note('loaves.sty', 1)] } }]).spots[0];
    expect(bare.map((s) => [s.file, s.said?.file, s.said?.line])).toEqual([['main.tex', 'loaves.sty', 1], [null, 'main.tex', 4]]);
    const wrote = { 'main.tex': { line: 4, row: null }, 'loaves.sty': { line: 1, row: null } };
    const got = await writeHeads(bare.map((place) => ({ place, value: null, said: { ...place.said!, now: '2 rows', wrote: wrote[place.said!.file as 'main.tex'] } })), edit, isOpen);
    expect(got!.every((g) => 'wrote' in g && g.isThere)).toBe(true);
    expect(files).toEqual({ 'main.tex': main, 'kilns.tex': kilns, 'loaves.sty': sty.replace('% !header = first row\n', '') });
  });
  it('says for how many tables it stands', () => {
    expect(usedText(q)).toBe('3 tables like this, and one answer for all of them');
  });
});
