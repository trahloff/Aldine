import { describe, expect, it } from 'vitest';
import { buildLetter, escapeTex, isLetter, layout, lettersPoints, parseLetter, pointAnchor, pointOfComment, roundFile, roundOf, unescapeTex } from '../letter';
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

describe('comments on a point', () => {
  const tex = build(splitReviews('Reviewer 1\n\n1. One.\n2. Two.'));
  const points = lettersPoints(parseLetter(tex));
  it('belong to the point their text is in, also after it moved', () => {
    const anchor = { from: tex.indexOf(pointAnchor('R1.2')), quote: pointAnchor('R1.2') };
    expect(pointOfComment(anchor, tex, points)?.id).toBe('R1.2');
    expect(pointOfComment(anchor, `% more\n${tex}`, parseLetter(`% more\n${tex}`).reviewers[0].points)?.id).toBe('R1.2');
    expect(pointOfComment({ from: 0, quote: '2. Two.' }, tex, points)?.id).toBe('R1.2');
    expect(pointOfComment({ from: 0, quote: '\\maketitle' }, tex, points)).toBeNull();
    expect(pointOfComment({ from: 0, quote: 'gone' }, tex, points)).toBeNull();
  });
});
