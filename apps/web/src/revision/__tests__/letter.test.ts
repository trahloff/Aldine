import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { makeAnchor } from '../../util/anchors';
import { buildLetter, escapeTex, isLetter, isLetterStyle, layout, lettersPoints, lineOf, parseLetter, pointOfComment, roundFile, roundOf, spareRoundFile, unescapeTex, type LetterTarget } from '../letter';
import { pointIds, setKind, splitReviews, type Group } from '../split';
import { SAMPLES } from './reviews';

const build = (groups: Group[], more: Partial<Parameters<typeof buildLetter>[0]> = {}) =>
  buildLetter({ round: 1, title: 'Tides & bridges', paper: 'main.tex', groups, ids: pointIds(groups), ...more });
const answer = (tex: string, id: string, text: string) => tex.replace(`\\begin{answer}{${id}}\n\n`, () => `\\begin{answer}{${id}}\n${text}\n`);

describe('escaping', () => {
  it('escapes what TeX reads as a command and keeps the rest', () => {
    expect(escapeTex('50% & #1_a {x $y^2~\\z "q" α')).toBe('50\\% \\& \\#1\\_a \\{x \\$y\\textasciicircum{}2\\textasciitilde{}\\textbackslash{}z "q" α');
    expect(escapeTex("--all a---b ``x'' <<y>> ?` ,,z")).toBe("-\\/-all a-\\/-\\/-b `\\/`x'\\/' <\\/<y>\\/> ?\\/` ,\\/,z");
  });
  it('drops only characters that print nothing', () => {
    expect(escapeTex('a\u200bb\u0000c\ufeff\u202ed\u00ade')).toBe('abcde');
    expect(escapeTex('می\u200cخواهم')).toBe('می\u200cخواهم');
  });
  it('comes back as it was', () => {
    for (const s of SAMPLES) expect(unescapeTex(escapeTex(s.text)).replace(/[\u200b]/g, '')).toBe(s.text.normalize('NFC'));
    expect(unescapeTex(escapeTex('\\alpha \\{ ^ ~x'))).toBe('\\alpha \\{ ^ ~x');
  });
});

describe('line breaks', () => {
  it('joins what a mail program wrapped, and keeps breaks that were meant', () => {
    const text = 'This is a long line that the mail program has wrapped at sixty\ncharacters, so the break means nothing.\nThis one was meant.\n- an item\n- another';
    expect(layout(text, 62)).toBe('This is a long line that the mail program has wrapped at sixty\ncharacters, so the break means nothing.\n\nThis one was meant.\n\n- an item\n\n- another');
  });
  it('keeps every break when lines are paragraphs', () => {
    expect(layout('One.\nTwo.\n\n\nThree.', 0)).toBe('One.\n\nTwo.\n\nThree.');
  });
});

describe('the letter', () => {
  it('reads back every point of every sample as open, with the words that were pasted', () => {
    for (const s of SAMPLES) {
      const groups = splitReviews(s.text);
      const tex = build(groups);
      const letter = parseLetter(tex);
      expect(letter.problems, s.name).toEqual([]);
      const points = groups.flatMap((g) => g.blocks).filter((b) => b.kind === 'point');
      const read = lettersPoints(letter);
      expect(read.map((p) => p.id)).toEqual([...pointIds(groups).values()]);
      expect(read.every((p) => p.state === 'open')).toBe(true);
      read.forEach((p, i) => {
        const words = points[i].text.replace(/[\u200b]/g, '').replace(/\s+/g, ' ').trim();
        expect(words.startsWith(p.words.replace(/…$/, ''))).toBe(true);
      });
      expect(isLetter(tex)).toBe(true);
    }
  });

  it('writes remarks and headings without an answer, and leaves out what was taken out', () => {
    let groups = splitReviews('Reviewer 1:\n\nMinor comments\n\n1. One.\n2. Two.');
    groups = setKind(groups, 0, 2, 'skip');
    const tex = build(groups);
    expect(tex).toContain('\\reviewheading{Minor comments}');
    expect(tex).not.toContain('Two.');
    expect(lettersPoints(parseLetter(tex))).toHaveLength(1);
  });

  it('names the paper only when there is one', () => {
    const groups = splitReviews(SAMPLES[13].text);
    expect(build(groups)).toContain('\n\\externaldocument[paper-]{main}\n');
    expect(build(groups, { paper: null })).not.toMatch(/^\\externaldocument/m);
    expect(build(groups)).toContain('Tides \\& bridges');
  });

  it('is numbered per round', () => {
    expect(roundFile('', 2)).toBe('response-2.tex');
    expect(roundFile('paper', 1)).toBe('paper/response-1.tex');
    expect(roundOf('paper/response-12.tex')).toBe(12);
    expect(roundOf(spareRoundFile('paper', 3))).toBe(3);
    expect(roundOf('my-response-1.tex')).toBeNull();
  });
});

describe('what counts as answered', () => {
  const tex = build(splitReviews('Reviewer 1\n\n1. One.\n2. Two.\n3. Three.'));
  const states = (t: string) => lettersPoints(parseLetter(t)).map((p) => p.state);

  it('is text in the answer, without a \\todo', () => {
    expect(states(answer(tex, 'R1.2', 'We agree.'))).toEqual(['open', 'answered', 'open']);
    expect(states(answer(tex, 'R1.2', 'We agree. \\todo{add the number}'))).toEqual(['open', 'started', 'open']);
    expect(states(answer(tex, 'R1.2', 'We agree. \\todolist'))).toEqual(['open', 'answered', 'open']);
  });
  it('is not a comment or white space', () => {
    expect(states(answer(tex, 'R1.2', '% Ben does this\n   '))).toEqual(['open', 'open', 'open']);
    expect(states(answer(tex, 'R1.2', '5\\% more % yes'))).toEqual(['open', 'answered', 'open']);
  });
  it('lists the places an answer names', () => {
    const p = lettersPoints(parseLetter(answer(tex, 'R1.1', 'See \\changedat{line:a} and\n\\changedat{sec:b}. % \\changedat{no}')))[0];
    expect(p.places.map((x) => x.label)).toEqual(['line:a', 'sec:b']);
    expect(p.places[1].line).toBe(p.places[0].line + 1);
  });
});

describe('a letter edited by hand', () => {
  const tex = answer(build(splitReviews('Reviewer 1\n\n1. One.\n2. Two.\n\nReviewer 2\n\n1. Three.')), 'R1.1', 'Done.');
  const read = (t: string) => { const l = parseLetter(t); return { states: Object.fromEntries(lettersPoints(l).map((p) => [p.id, p.state])), problems: l.problems }; };

  it('keeps its answers with their points when they are moved or lose their number', () => {
    const block = /\\begin\{answer\}\{R1\.1\}[\s\S]*?\\end\{answer\}\n/.exec(tex)![0];
    const moved = tex.replace(block, '').replace('\\end{document}', () => `${block}\\end{document}`);
    expect(read(moved)).toEqual({ states: { 'R1.1': 'answered', 'R1.2': 'open', 'R2.1': 'open' }, problems: [] });
    expect(read(tex.replace('\\begin{answer}{R1.1}', '\\begin{answer}')).states['R1.1']).toBe('answered');
  });

  it('says where an environment lost its end, and counts that point as open', () => {
    const r = read(tex.replace('Done.\n\\end{answer}', 'Done.'));
    expect(r.states).toEqual({ 'R1.1': 'open', 'R1.2': 'open', 'R2.1': 'open' });
    expect(r.problems).toEqual([{ line: tex.slice(0, tex.indexOf('\\begin{answer}{R1.1}')).split('\n').length, message: expect.stringContaining('\\end{answer} is missing') }]);
  });

  it('reports a missing answer, a second one, a stray end and one number used twice', () => {
    expect(read(tex.replace(/\\begin\{answer\}\{R1\.2\}\s*\\end\{answer\}/, '')).problems[0].message).toContain('R1.2 has no');
    expect(read(tex.replace('\\begin{answer}{R1.2}', '\\begin{answer}{R1.1}')).problems.map((p) => p.message)).toEqual([expect.stringContaining('R1.2 has no'), expect.stringContaining('second answer')]);
    expect(read(tex.replace('\\begin{point}{R1.2}', '')).problems.map((p) => p.message)).toEqual([expect.stringContaining('no \\begin{point}'), expect.stringContaining('no such point')]);
    expect(read(tex.replaceAll('{R1.2}', '{R1.1}')).problems.map((p) => p.message)).toEqual([expect.stringContaining('numbered R1.1')]);
  });

  it('never throws, whatever is cut out of it', () => {
    for (let i = 0; i < tex.length; i += 3) for (const n of [1, 9, 60, 400]) parseLetter(tex.slice(0, i) + tex.slice(i + n));
  });

  it('is no letter when only a comment loads the style', () => {
    expect(isLetter('% \\usepackage{aldine-response}\n\\documentclass{article}')).toBe(false);
    expect(isLetter('\\usepackage[x]{xcolor, aldine-response}')).toBe(true);
  });
});

describe('a merge left unfinished', () => {
  const tex = build(splitReviews('Reviewer 1\n\n1. One.\n2. Two.\n3. A row:\n=======\nthree.'));
  const read = (t: string) => { const l = parseLetter(t); return { states: lettersPoints(l).map((p) => p.state), problems: l.problems }; };
  const lineIn = (t: string, what: string) => t.slice(0, t.indexOf(what)).split('\n').length;

  it('is no answer, whatever stands between its lines', () => {
    for (const body of ['<<<<<<< HEAD\n\n=======\n\n>>>>>>> theirs', '<<<<<<< HEAD\nMine.\n||||||| base\n=======\nYours.\n>>>>>>> theirs']) {
      const t = answer(tex, 'R1.1', body);
      expect(read(t)).toEqual({ states: ['open', 'open', 'open'], problems: [{ line: lineIn(t, '<<<<<<<'), message: expect.stringContaining('not merged') }] });
    }
  });
  it('is one when only one of its lines was left', () => {
    for (const left of ['<<<<<<< HEAD', '=======', '>>>>>>> theirs']) {
      const r = read(answer(tex, 'R1.2', `We agree.\n${left}`));
      expect([left, r.states[1], r.problems.length]).toEqual([left, 'open', 1]);
    }
  });
  it('opens every point it goes across, and no other', () => {
    let t = answer(answer(answer(tex, 'R1.1', 'a'), 'R1.2', 'b'), 'R1.3', 'c');
    expect(read(t)).toEqual({ states: ['answered', 'answered', 'answered'], problems: [] });
    t = t.replace('\\begin{point}{R1.1}', '<<<<<<< HEAD\n\\begin{point}{R1.1}').replace('\\begin{point}{R1.3}', '=======\n>>>>>>> x\n\\begin{point}{R1.3}');
    expect(read(t).states).toEqual(['open', 'open', 'answered']);
  });
});

describe('comments on a point', () => {
  const tex = build(splitReviews('Reviewer 1\n\n1. Name the software.\n2. Fix the caption.'));
  const pointsOf = (t: string) => lettersPoints(parseLetter(t));
  const quote = pointsOf(tex)[1].quote;
  const anchor = makeAnchor(tex, quote.from, quote.to);
  const at = { from: quote.from };

  it('are made on the reviewer’s words', () => {
    expect(anchor.quote).toBe('2. Fix the caption.');
    const long = pointsOf(build(splitReviews(`Reviewer 1\n\n1. ${'word '.repeat(60)}`)))[0].quote;
    expect(long.to - long.from).toBeLessThanOrEqual(120);
    const empty = '\\begin{point}{R1.1}\n\\end{point}';
    expect(pointsOf(empty)[0].quote).toEqual({ from: 0, to: 19 });
  });
  it('follow the point when numbers are swapped or changed', () => {
    const swapped = tex.replaceAll('{R1.1}', '{X}').replaceAll('{R1.2}', '{R1.1}').replaceAll('{X}', '{R1.2}');
    expect(pointOfComment({ anchor, at }, pointsOf(swapped), swapped)).toMatchObject({ id: 'R1.1', words: '2. Fix the caption.' });
    const renumbered = tex.replaceAll('{R1.2}', '{R1.33}');
    expect(pointOfComment({ anchor, at }, pointsOf(renumbered), renumbered)?.id).toBe('R1.33');
  });
  it('are found when their place is of another state of the file', () => {
    const later = tex.replace('\\begin{answer}{R1.1}\n', `\\begin{answer}{R1.1}\n${'A long answer. '.repeat(9)}\n`);
    expect(pointOfComment({ anchor, at }, pointsOf(later), later)?.id).toBe('R1.2');
    // without a place, as after a cut and paste, the words decide while they stand once
    expect(pointOfComment({ anchor }, pointsOf(later), later)?.id).toBe('R1.2');
    const gone = tex.replace('2. Fix the caption.', 'Something else.');
    expect(pointOfComment({ anchor, at }, pointsOf(gone), gone)).toBeNull();
  });
  it('stay with a point that was moved, also when an answer quotes it', () => {
    const block = /\\begin\{point\}\{R1\.2\}[\s\S]*?\\end\{answer\}\n/;
    const long = tex.replace('\\end{document}', () => `\\begin{point}{R1.3}\n${'More words. '.repeat(90)}\n\\end{point}\n\\begin{answer}{R1.3}\n\\end{answer}\n\\end{document}`);
    const a = makeAnchor(long, quote.from, quote.to);
    const cut = block.exec(long)![0];
    const moved = long.replace(cut, '').replace('\\end{document}', () => `${cut}\\end{document}`);
    expect(pointOfComment({ anchor: a }, pointsOf(moved), moved)?.id).toBe('R1.2');
    expect(pointOfComment({ anchor: a, at }, pointsOf(moved), moved)?.id).toBe('R1.2');
    const quoted = answer(moved, 'R1.1', 'You write: 2. Fix the caption.');
    expect(pointOfComment({ anchor: a }, pointsOf(quoted), quoted)?.id).toBe('R1.2');
  });
  it('are on neither of two points with the same words once those may have changed places', () => {
    const point = (n: string) => `\\begin{point}{${n}}\nTypo.\n\\end{point}\n\\begin{answer}{${n}}\n\\end{answer}\n`;
    const letter = (...n: string[]) => `\\reviewer{Reviewer 1}\n${n.map(point).join('')}\\end{document}\n`;
    const twins = letter('R1.1', 'R1.2');
    const second = pointsOf(twins)[1].quote;
    const a = makeAnchor(twins, second.from, second.to);
    expect(pointOfComment({ anchor: a, at: second }, pointsOf(twins), twins)?.id).toBe('R1.2');
    const swapped = letter('R1.2', 'R1.1');
    for (const where of [second, pointsOf(swapped)[0].quote, undefined]) {
      const got = pointOfComment({ anchor: a, at: where }, pointsOf(swapped), swapped);
      expect([null, 'R1.2']).toContain(got && got.id);
    }
    expect(pointOfComment({ anchor: a, at: second }, pointsOf(swapped), swapped)).toBeNull();
  });
});

describe('the place a row leads to', () => {
  const tex = answer(build(splitReviews('Reviewer 1\n\n1. One.\n2. Two.\n\nReviewer 2\n\n1. Three.')), 'R1.2', 'See \\changedat{line:x}.');
  const line = (t: string, what: string) => t.slice(0, t.indexOf(what)).split('\n').length;
  it('is where it is now, not where it was read', () => {
    const p = lettersPoints(parseLetter(tex))[1];
    const row = { id: p.id, words: p.words };
    const targets: Array<[LetterTarget, string]> = [
      [{ kind: 'answer', ...row, line: p.answerLine! }, '\\begin{answer}{R1.2}'],
      [{ kind: 'place', ...row, label: 'line:x', line: p.places[0].line }, 'See \\changedat'],
      [{ kind: 'reviewer', name: 'Reviewer 2', line: line(tex, '\\reviewer{Reviewer 2}') }, '\\reviewer{Reviewer 2}'],
    ];
    const now = answer(tex, 'R1.1', 'a\nb\nc\nd');
    for (const [t, what] of targets) {
      expect(lineOf(tex, t)).toBe(line(tex, what));
      expect(lineOf(now, t)).toBe(line(tex, what) + 3);
    }
    const damaged = tex.replace('\\begin{answer}{R1.2}', '\\begin{answer}{R9}');
    const problem = parseLetter(damaged).problems[0];
    expect(lineOf(answer(damaged, 'R1.1', 'a\nb\nc'), { kind: 'problem', ...problem })).toBe(problem.line + 2);
  });
  it('is the same words after a new number, and the old line when all is gone', () => {
    const target: LetterTarget = { kind: 'answer', id: 'R1.2', words: '2. Two.', line: 7 };
    const swapped = tex.replaceAll('{R1.1}', '{X}').replaceAll('{R1.2}', '{R1.1}').replaceAll('{X}', '{R1.2}');
    expect(lineOf(swapped, target)).toBe(line(swapped, '\\begin{answer}{R1.1}'));
    expect(lineOf('nothing', target)).toBe(7);
  });
});

describe('the style file', () => {
  it('is known by what it holds, not by its name', () => {
    expect(isLetterStyle(fs.readFileSync(new URL('../aldine-response.sty', import.meta.url), 'utf8'))).toBe(true);
    for (const t of ['', '% something else\n', '\\ProvidesPackage{aldine-response}[mine]\n\\newcommand\\answer{}', '% \\ProvidesPackage{aldine-response}']) expect(isLetterStyle(t)).toBe(false);
  });
});
