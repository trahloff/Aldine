/**
 * Taking a change back out of a text edited since (takeback.ts): words that
 * do not overlap are both respected, a passage edited since stays as it is,
 * and nothing typed since is ever lost.
 */
import { check, eq } from './assert.mjs';

const { undoParts, takeBack, scan, contentBeyond, namesIn, loads } = await import('../src/takeback.ts');
const back = (before, after, now) => { const r = takeBack(after, undoParts(after, before), now); return { text: r.text, left: r.left.map((l) => r.text.slice(l.from, l.to)) }; };

const before = 'The survey ran for two weeks. Response was low. We plan a second round.\n';
const after = 'The survey ran for two weeks. Response was surprisingly high. We plan a second round.\n';

eq(back(before, after, after), { text: before, left: [] }, 'an untouched change goes');
eq(back(before, after, after.replace('round.', 'round in May.')), { text: before.replace('round.', 'round in May.'), left: [] }, 'words typed elsewhere in the paragraph stay');
eq(back(before, after, after.replace('high.', 'high. Really.')), { text: before.replace('low.', 'low. Really.'), left: [] }, 'so do words right after it');
eq(back(before, after, after.replace('two weeks', 'three weeks')), { text: before.replace('two weeks', 'three weeks'), left: [] }, 'and words before it');
let r = back(before, after, after.replace('surprisingly high', 'surprisingly very high').replace('second', 'third'));
eq(r.text, after.replace('surprisingly high', 'surprisingly very high').replace('second', 'third'), 'a word typed inside the changed words keeps the passage');
eq(r.left, ['surprisingly very high'], 'and the passage is named');
eq(back(before, after, `${after}A new line.\n`), { text: `${before}A new line.\n`, left: [] }, 'a line typed directly below stays');

const added = 'Intro.\n\nAn added paragraph.\n\nEnd.\n';
eq(back('Intro.\n\nEnd.\n', added, added.replace('paragraph.', 'paragraph. My note.')).text, added.replace('paragraph.', 'paragraph. My note.'), 'an added paragraph someone typed in stays whole');
eq(back('Intro.\n\nEnd.\n', added, added.replace('An added', 'My note. An added')).text, added.replace('An added', 'My note. An added'), 'also when they typed at its start');
eq(back('Intro.\n\nEnd.\n', added, 'Intro.\n\nEnd.\nMine.\n'), { text: 'Intro.\n\nEnd.\nMine.\n', left: [] }, 'an addition the person took out is already gone');
const long = 'Middle one.\n\nMiddle two.\n\nMiddle three.\n\nEnd.\n';
eq(back(`Intro.\n\n${long}`, `Intro.\n\nAn added paragraph here.\n\n${long}`, `Intro.\n\n${long}\nAn added paragraph here.\n`).left, ['An added paragraph here.'], 'one the person moved is named where it is now');

const cut = back('One. Two. Three.\n', 'One. Three.\n', 'One. Mine. Three.\n');
eq(cut, { text: 'One. Mine. Three.\n', left: ['Mine. '] }, 'words typed where a sentence was cut keep their place: which comes first is not known');
eq(back('One. Two. Three.\n', 'One. Three.\n', 'One. Three, mine.\n').text, 'One. Two. Three, mine.\n', 'a cut sentence comes back beside edited ones');

// Two edits in one line, the person on one of them.
const two = back('Heat rises fast in summer and falls slowly in winter.\n', 'Heat climbs fast in summer and drops slowly in winter.\n', 'Heat climbs fast in summer and drops quickly in winter.\n'.replace('drops', 'plunges'));
eq(two.text, 'Heat rises fast in summer and plunges quickly in winter.\n', 'only the edited one of two changes stays');
eq(two.left.length, 1, 'and it is one place');

// A sentence rewritten from end to end shares small words by chance: it goes or stays as one.
const old = 'We measure the rate of decay in the sample.\n', neu = 'The decay rate of all samples was measured with care.\n';
eq(back(old, neu, neu.replace('care', 'patience')).text, neu.replace('care', 'patience'), 'a rewritten sentence is not undone in pieces');

eq(back('alpha gamma\n', 'alpha beta gamma\n', 'alpha betas gamma\n').text, 'alpha betas gamma\n', 'a letter added to a changed word is an edit of that word');
eq(back('ice x\r\nb\r\n', 'ice y\r\nb\r\n', 'ice y z\r\nb\r\n').text, 'ice x z\r\nb\r\n', 'Windows line ends stay');

// what is not plain running text goes whole or stays whole
const whole = (b, a, n, what) => eq(back(b, a, n).text, n, what);
whole('Hot. Cold.\n', 'Hot \\textbf{very hot}. Cold.\n', 'Hot \\textbf{very, very hot}. Cold.\n', 'a command with its argument');
eq(back('Hot. Cold.\n', 'Hot \\textbf{very hot}. Cold.\n', 'Hot \\textbf{very hot}. Cold, too.\n'), { text: 'Hot. Cold, too.\n', left: [] }, 'one nobody touched goes from beside typed words');
whole('Hot. Cold.\n', 'Hot by 5. Cold.\n', 'Hot by 5\\%. Cold.\n', 'a sign typed right after a number');
eq(back('It was low there and dry.\n', 'It was high there and dry.\n', 'It was high there and dry \\cite{adams}.\n').text, 'It was low there and dry \\cite{adams}.\n', 'a citation typed clearly apart is no obstacle');
whole('It was low there and dry.\n', 'It was high there and dry.\n', 'It was high \\cite{adams} there and dry.\n', 'one beside the change is');
whole('It was low there and dry.\n', 'It was high there and dry.\n', 'It was high there and $x$ dry.\n', 'and so is a formula in the paragraph');
check(undoParts('A $x and more.\n', 'A.\n') === null && undoParts('\\[ x = 1 $$\n', 'A.\n') === null, 'a text whose pairs do not match is one piece');
for (const ok of ['\\[ x \\in [0,1) \\]', '\\verb|{$| a', '\\url{http://x.org/a%20b} a', '\\begin{verbatim}\n{$%\n\\end{verbatim}', '\\newif\\ifdraft \\ifdraft a \\else b \\fi', '\\\\[2pt] a', '$$x$$ a', '10\\% {a} % }'])
  check(scan(ok), `read as LaTeX: ${ok}`);
eq([...contentBeyond('In 2020, we saw it in Kiel', 'We saw it')], ['2020', 'kiel'], 'small words say nothing about where a text went');
const names = namesIn('\\label{a} % \\label{no}\n\\newcommand{\\foo}[1]{#1} \\cref{b, c} \\citep[p.~2]{d} \\input{ch/x}\n@book{e,\n');
eq([[...names.defines.keys()].sort(), ['label b', 'label c', 'cite d'].every((x) => names.uses.has(x)), names.loads], [['\\foo', 'cite e', 'label a'], true, '{ch/x}'], 'what a text defines and uses');
check(loads('\\input{ch/intro}', 'ch/intro.tex') && loads('\\includegraphics[width=1cm]{plot}', 'fig/plot.pdf') === true && !loads('an intro here', 'intro.tex'), 'a file is named by what loads it');

// Whatever is typed since: every typed word is there afterwards, in order, and
// what was neither changed nor typed is as it was.
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * n); };
const vocab = ['red', 'blue', 'the', 'of', 'a', 'sea', 'sky.', 'ship,', '\n', '\n\n', '\\emph{x}', '%'];
const text = (n, w = vocab) => Array.from({ length: n }, () => w[rnd(w.length)]);
let clean = 0, stayed = 0;
for (let t = 0; t < 4000; t++) {
  const a = text(5 + rnd(30));
  const edit = (words, make, n) => { const o = [...words]; for (let i = 0; i < n; i++) o.splice(rnd(o.length + 1), rnd(3), ...make(i)); return o; };
  const b = edit(a, () => text(rnd(4)), 1 + rnd(2));
  const mine = [];
  const c = edit(b, () => { const w = `MINE${t}x${mine.length}`; mine.push(w); return [w]; }, 1 + rnd(3));
  const [A, B, C] = [a, b, c].map((w) => w.join(' '));
  const parts = undoParts(B, A);
  const got = takeBack(B, parts, C);
  const typed = (s) => (s.match(/MINE\w+/g) ?? []).join(' ');
  if (typed(got.text) !== typed(C)) throw new Error(`typed words changed: ${JSON.stringify({ A, B, C, got })}`);
  let at = 0;
  for (const e of got.edits) { if (e.from < at || /MINE/.test(C.slice(e.from, e.to))) throw new Error(`an edit takes typed words: ${JSON.stringify({ A, B, C, got })}`); at = e.to; }
  for (const l of got.left) if (l.from > l.to || l.to > got.text.length) throw new Error(`a place outside the text: ${JSON.stringify({ A, B, C, got })}`);
  if (takeBack(B, parts, B).text !== A) throw new Error(`the parts do not give the old text: ${JSON.stringify({ A, B, parts })}`);
  if (got.left.length) stayed++; else clean++;
}
check(clean > 500 && stayed > 200, `both outcomes were seen: ${clean} went, ${stayed} left something`);
console.log('takeback: all assertions passed');
