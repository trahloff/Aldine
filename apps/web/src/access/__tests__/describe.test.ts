import { describe, expect, it } from 'vitest';
import { altSource, changePlan, describePlan, lineNow, picturesIn, type Avoid, type PicturePlace } from '../describe';

const applied = (text: string, place: PicturePlace, words: string | null, avoid: Avoid = []) => {
  const plan = describePlan(text, place, words, avoid);
  if ('refused' in plan) return plan.refused;
  return [...plan.changes].sort((a, b) => b.from - a.from).reduce((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
};
const changed = (text: string, place: PicturePlace, words: string | null) => {
  const plan = changePlan(text, place, words);
  return 'refused' in plan ? plan.refused : plan.changes.reduceRight((t, c) => t.slice(0, c.from) + c.insert + t.slice(c.to), text);
};
const at = (line: number, graphic: string | null = 'a.pdf', source: string | null = null): PicturePlace => ({ line, graphic, kind: graphic === null ? 'other' : 'includegraphics', nth: 1, source });
/** The picture that line `line` of `text` puts in. */
const from = (text: string, line: number, more: Partial<PicturePlace> = {}): PicturePlace => ({ ...at(line, null, text.split('\n')[line - 1].trim()), ...more });
const drawing = (text: string, line: number, more: Partial<PicturePlace> = {}) => from(text, line, { kind: 'drawing', ...more });

describe('a description in the source', () => {
  it('goes to the definition of a command that draws', () => {
    const typed = '\\newcommand{\\wire}{\\tikz{\\draw (0,0)--(1,0);}}\nA $\\wire$.';
    expect(applied(typed, drawing(typed, 1), 'a wire')).toBe(`% !alt = a wire\n${typed}`);
    const inside = '\\newcommand{\\gate}{\\begin{tikzpicture}[baseline]\\draw (0,0);\\end{tikzpicture}}';
    expect(applied(inside, drawing(inside, 1), 'a gate')).toBe(inside.replace('[', '[alt/.try={a gate}, '));
  });

  it('is one for a whole figure, above its first line, and never above another figure', () => {
    const one = '\\begin{figure}[t]\n\\includegraphics{a}\n\\includegraphics{b}\n\\end{figure}\n';
    const text = one.repeat(12);
    const whole = (nth: number): PicturePlace => ({ ...from(text, (nth - 1) * 4 + 1), nth: 0, twin: { nth, of: 12 } });
    let now = text;
    for (let n = 1; n <= 8; n++) now = applied(now, whole(n), `Figure ${n}`);
    now = applied(now, whole(10), 'Figure 10');
    expect(now.split('\\end{figure}\n')[9]).toBe(`% !alt figure = Figure 10\n${one.slice(0, -13)}`);
    expect(now.split('\\end{figure}\n')[8]).toBe(one.slice(0, -13));
    expect(applied(now, whole(3), 'Again')).toBe('already');
    expect(lineNow(now, whole(9))).toBe(41);
    expect(changed(now, whole(10), 'Other')).toContain('% !alt figure = Other\n');
    let bare = now;
    for (const n of [10, 8, 7, 6, 5, 4, 3, 2, 1]) bare = changed(bare, whole(n), '');
    expect(bare).toBe(text);
  });

  it('can be changed, and taken out again without a trace', () => {
    const comment = 'A\n\\newcommand{\\wire}{\\tikz{\\draw (0,0)--(1,0);}}\n% a note\n\\wire';
    const picture = '\\includegraphics[width=3cm]{a.pdf}';
    const bare = '\\includegraphics{a.pdf}';
    const tikz = '\\begin{tikzpicture}[scale=2]\\end{tikzpicture}';
    for (const [text, place] of [[comment, drawing(comment, 2)], [picture, at(1, 'a.pdf', picture)], [bare, at(1, 'a.pdf', bare)], [tikz, drawing(tikz, 1)]] as Array<[string, PicturePlace]>) {
      const once = applied(text, place, 'First, words');
      expect(changed(once, place, '')).toBe(text);
      expect(changed(once, place, 'Others')).toBe(applied(text, place, 'Others'));
      expect(changed(once, place, null)).toBe(applied(text, place, null));
      expect(changed(applied(text, place, null), place, '')).toBe(text);
      expect(changed(text, place, 'Others')).toBe('gone');
    }
    const two = '\\wire \\wire';
    const second = from(two, 1, { kind: 'drawing', nth: 2 });
    expect(changed(`% !alt = one\n% !alt 2 = two\n${two}`, second, '')).toBe(`% !alt = one\n${two}`);
  });

  it('is written as plain words, whatever signs they have', () => {
    expect(altSource('50 % of A&B, x_1 = $5\n#3  {a} C:\\d ~ ^')).toBe('50 \\% of A\\&B, x\\_1 = \\$5 \\#3 \\{a\\} C:\\textbackslash{}d \\textasciitilde{} \\textasciicircum{}');
    expect(altSource(' Größe, [klein] = α ')).toBe('Größe, [klein] = α');
  });

  it('goes into the options, which stay as they were', () => {
    expect(applied('\\includegraphics{a.pdf}', at(1), 'A cup')).toBe('\\includegraphics[alt={A cup}]{a.pdf}');
    expect(applied('\\includegraphics[width=3cm]{a.pdf}', at(1), 'A cup')).toBe('\\includegraphics[alt={A cup}, width=3cm]{a.pdf}');
    expect(applied('\\includegraphics[]{a.pdf}', at(1), 'A cup')).toBe('\\includegraphics[alt={A cup}]{a.pdf}');
    expect(applied('\\includegraphics*<2->[scale=.5]{a.pdf}', at(1), 'A cup')).toBe('\\includegraphics*<2->[alt={A cup}, scale=.5]{a.pdf}');
    expect(applied('\\includegraphics\n  {a.pdf}', at(1), 'A cup')).toBe('\\includegraphics[alt={A cup}]\n  {a.pdf}');
    const lines = '\\includegraphics[%\n  width=3cm, % half, a third\n  trim={0 1 2 3},\n]{a.pdf}';
    expect(applied(lines, at(1), 'A cup')).toBe(lines.replace('[%', '[alt={A cup},%'));
  });

  it('leaves a written one alone, and an empty one, which says decoration', () => {
    for (const key of ['alt={Tea, hot}', 'alt={}', 'alt=', 'artifact']) expect(applied(`\\includegraphics[width=3cm,${key},clip]{a.pdf}`, at(1), 'A cup')).toBe('already');
    expect(applied('% !alt = Tea\n% a note\n\\includegraphics{a.pdf}', at(3), 'A cup')).toBe('already');
    expect(applied('% !alt = Tea\n\n\\includegraphics{a.pdf}', at(3), 'A cup')).toContain('[alt={A cup}]');
  });

  it('takes the place of one without words', () => {
    expect(applied('\\includegraphics[alt={\\foo{} --}, clip]{a.pdf}', at(1), 'A cup')).toBe('\\includegraphics[alt={A cup}, clip]{a.pdf}');
  });

  it('says that a picture is decoration with a key every graphicx since 2021 knows', () => {
    expect(applied('\\includegraphics[width=3cm]{a.pdf}', at(1), null)).toBe('\\includegraphics[alt={}, width=3cm]{a.pdf}');
  });

  it('finds the picture again after the text moved', () => {
    const text = '% \\includegraphics{a.pdf}\n\\verb|\\includegraphics{a.pdf}|\n\\begin{verbatim}\n\\includegraphics{a.pdf}\n\\end{verbatim}\n5\\%\n\\includegraphics{b}\\includegraphics{a.pdf}';
    expect(picturesIn(text).map((g) => [g.argument, g.line])).toEqual([['b', 7], ['a.pdf', 7]]);
    expect(applied(text, at(2), 'A cup')).toBe(text.replace(/\\includegraphics\{a\.pdf\}$/, '\\includegraphics[alt={A cup}]{a.pdf}'));
    expect(applied(text, at(7, 'c'), 'A cup')).toBe('gone');
  });

  it('gives each of two uses of a picture its own', () => {
    const two = '\\includegraphics{a.pdf}\n\n\\includegraphics{a.pdf}';
    const one = applied(two, at(3), 'Second');
    expect(one).toBe('\\includegraphics{a.pdf}\n\n\\includegraphics[alt={Second}]{a.pdf}');
    expect(applied(one, at(3), 'First')).toBe('\\includegraphics[alt={First}]{a.pdf}\n\n\\includegraphics[alt={Second}]{a.pdf}');
  });

  it('puts a drawing’s into the options TikZ skips when it does not know them', () => {
    const text = '\\begin{figure}\n  \\begin{tikzpicture}[scale=2]\n\\draw(0,0);\n\\end{tikzpicture}\n\\begin{circuitikz}\n\\end{circuitikz}\n\\end{figure}';
    expect(applied(text, drawing(text, 2), 'A 50 % line')).toBe(text.replace('[scale', '[alt/.try={A 50 \\% line}, scale'));
    expect(applied(text, drawing(text, 2), null)).toBe(text.replace('[scale', '[artifact/.try, scale'));
    expect(applied(text, drawing(text, 5), 'A line')).toBe(text.replace('{circuitikz}\n', '{circuitikz}[alt/.try={A line}]\n'));
    expect(applied(text.replace('[scale', '[alt={A line}, scale'), drawing(text, 2), 'B')).toBe('already');
    // where the paper has an alt of its own
    expect(applied(text, drawing(text, 2), 'A 50 % line', ['tikz'])).toBe(text.replace('  \\begin{tikz', '  % !alt = A 50 % line\n  \\begin{tikz'));
  });

  it('puts any other picture’s into a comment above its line', () => {
    const text = '\\newcommand{\\fig}[1]{\\includegraphics{#1}}\nText\n\t\\fig{a.pdf}\n\\begin{forest}\n[a]\n\\end{forest}';
    const own = from(text, 3, { kind: 'includegraphics', graphic: 'a.pdf' });
    const one = applied(text, own, '50 % of\n A_1 \\x');
    expect(one).toBe(text.replace('\t\\fig', '\t% !alt = 50 % of A_1 \\x\n\t\\fig'));
    expect(applied(one, own, 'Again')).toBe('already');
    expect(applied(text, own, null)).toBe(text.replace('\t\\fig', '\t% !alt =\n\t\\fig'));
    expect(applied(text, drawing(text, 4), 'A tree')).toBe(text.replace('\\begin{forest}', '% !alt = A tree\n\\begin{forest}'));
    // lines added above since
    expect(applied(`a\nb\n${text}`, own, 'A cup')).toContain('\t% !alt = A cup\n\t\\fig{a.pdf}');
    expect(lineNow(`a\nb\n${text}`, own)).toBe(5);
    expect(applied(text.replace('\\fig{a.pdf}', 'nothing'), own, 'A cup')).toBe('gone');
  });

  it('numbers the pictures of one line', () => {
    const text = '\\pair{a}{b}';
    const two = applied(text, from(text, 1, { nth: 2 }), 'B');
    expect(two).toBe('% !alt 2 = B\n\\pair{a}{b}');
    expect(applied(two, from(text, 1), 'A')).toBe('% !alt 2 = B\n% !alt = A\n\\pair{a}{b}');
    const literal = '\\includegraphics{a}\\begin{tikzpicture}\\end{tikzpicture}\\begin{tikzpicture}\\end{tikzpicture}';
    const last = applied(literal, drawing(literal, 1, { nth: 3 }), 'Last');
    expect(last).toBe('\\includegraphics{a}\\begin{tikzpicture}\\end{tikzpicture}\\begin{tikzpicture}[alt/.try={Last}]\\end{tikzpicture}');
    // the line has changed by it, and is found all the same
    expect(applied(last, drawing(literal, 1, { nth: 2 }), 'First')).toBe('\\includegraphics{a}\\begin{tikzpicture}[alt/.try={First}]\\end{tikzpicture}\\begin{tikzpicture}[alt/.try={Last}]\\end{tikzpicture}');
    expect(applied(last, from(literal, 1, { kind: 'includegraphics', graphic: 'a' }), 'A')).toContain('\\includegraphics[alt={A}]{a}');
  });

  it('adds no option that would stop the paper', () => {
    const corners = '\\includegraphics[0,0][100,100]{a.pdf}';
    expect(applied(corners, at(1, 'a.pdf', corners), 'A cup')).toBe(`% !alt = A cup\n${corners}`);
    expect(applied('\\includegraphics{a.pdf}', at(1), null, ['graphicx'])).toBe('% !alt =\n\\includegraphics{a.pdf}');
    expect(applied('\\includegraphics[width=1cm]{a.pdf}', at(1), 'A cup', ['graphicx'])).toBe('\\includegraphics[alt={A cup}, width=1cm]{a.pdf}');
    const lines = '\\includegraphics\n  [0,0][1,1]\n  {a.pdf}';
    expect(applied(lines, from(lines, 3, { kind: 'includegraphics', graphic: 'a.pdf' }), 'A cup'), 'above the line reported').toBe('\\includegraphics\n  [0,0][1,1]\n  % !alt = A cup\n  {a.pdf}');
    expect(applied('\\includegraphicsx{a.pdf} \\includegraphics[width=3cm', at(1), 'A cup')).toBe('gone');
  });

  it('is quick on a long file', () => {
    const long = 'Words and words, 5\\% of them.\n'.repeat(60_000) + '\\includegraphics{a.pdf}';
    const start = performance.now();
    expect(applied(long, at(60_001), 'A cup')).toContain('[alt={A cup}]');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
