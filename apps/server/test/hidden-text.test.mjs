// Text the PDF may not show (hiddentext.ts, submission.ts takeOutUnprinted):
// what is printed always stays, what is not goes or is named, and nothing
// goes without a PDF that is the same byte for byte. Real typesets where
// there is a TeX; without one the search for the places alone is checked.
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const { cleanFiles, cleanInWorker, withoutTexts, CLEAN_LIMITS } = await import('../src/hiddentext.ts');
const { takeOutUnprinted } = await import('../src/submission.ts');

const works = (cmd, arg) => { try { execFileSync(cmd, [arg], { stdio: 'ignore' }); return true; } catch { return false; } };
const hasTex = works('latexmk', '--version') && works('kpsewhich', 'etoolbox.sty');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-hidden-'));

/** The PDF of the files as the export typesets them: the same folder, the same clock. Null: TeX stopped with an error. */
const typeset = (name, files, engine = '-pdf') => new Promise((resolve) => {
  const dir = path.join(tmp, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), t);
  execFile('latexmk', ['-norc', engine, '-interaction=nonstopmode', '-synctex=1', '-outdir=out', 'main.tex'], { cwd: dir, env: { ...process.env, SOURCE_DATE_EPOCH: '1700000000' }, maxBuffer: 1e9 }, (err) => {
    try { resolve(err ? null : fs.readFileSync(path.join(dir, 'out/main.pdf'))); } catch { resolve(null); }
  });
});

const paper = (preamble, body, more = {}) => Object.fromEntries(Object.entries({ 'main.tex': `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`, ...more }).map(([k, v]) => [k, Buffer.from(v)]));
const inBody = (files) => { const t = files['main.tex'].toString(); return t.slice(t.indexOf('\\begin{document}') + 16, t.indexOf('\\end{document}')); };
const SECRET = /SECRET|秘密/;

const OFF = '\\newif\\ifdn\\dnfalse\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\n';
const D = '\\newif\\ifdn\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\n';
// name, preamble, body, other files. REAL is printed and stays; SECRET is not, and goes or is named.
const CASES = [
  ['etoolbox booltrue','\\usepackage{etoolbox}'+D+'\\booltrue{dn}','A \\own{REAL} b'],
  ['etoolbox setbool','\\usepackage{etoolbox}'+D+'\\setbool{dn}{true}','A \\own{REAL} b'],
  ['pgfkeys is if','\\usepackage{pgfkeys}'+D+'\\pgfkeys{/my/dn/.is if=dn}\\pgfkeys{/my/dn=true}','A \\own{REAL} b'],
  ['csname dynamic',D+'\\newcommand{\\turnon}[1]{\\csname #1true\\endcsname}\\turnon{dn}','A \\own{REAL} b'],
  ['csname static',D+'\\csname dntrue\\endcsname','A \\own{REAL} b'],
  ['unless','\\newif\\ifdn\\newcommand{\\own}[1]{\\unless\\ifdn#1\\fi}','A \\own{REAL} b'],
  ['AtBeginDocument',D+'\\AtBeginDocument{\\dntrue}','A \\own{REAL} b'],
  ['file read twice',D+'\\input{on}\\dnfalse\\input{on}','A \\own{REAL} b',{'on.tex':'\\dntrue\n'}],
  ['input without braces',D+'\\input on\n','A \\own{REAL} b',{'on.tex':'\\dntrue\n'}],
  ['InputIfFileExists',D+'\\InputIfFileExists{on.tex}{}{}','A \\own{REAL} b',{'on.tex':'\\dntrue\n'}],
  ['class option',"\\usepackage[show]{p}",'A \\own{REAL} b',{'p.sty':'\\newif\\ifdn\\DeclareOption{show}{\\dntrue}\\ProcessOptions\\relax\\newcommand{\\own}[1]{\\ifdn#1\\fi}\n'}],
  ['patchcmd','\\usepackage{etoolbox}\\newcommand{\\own}[1]{\\relax}\\patchcmd{\\own}{\\relax}{#1}{}{}','A \\own{REAL} b'],
  ['apptocmd','\\usepackage{etoolbox}\\newcommand{\\own}[1]{}\\apptocmd{\\own}{#1}{}{}','A \\own{REAL} b'],
  ['@namedef','\\newcommand{\\own}[1]{}\\makeatletter\\@namedef{own}#1{#1}\\makeatother','A \\own{REAL} b'],
  ['csdef','\\usepackage{etoolbox}\\newcommand{\\own}[1]{}\\csdef{own}#1{#1}','A \\own{REAL} b'],
  ['csname def','\\newcommand{\\own}[1]{}\\expandafter\\def\\csname own\\endcsname#1{#1}','A \\own{REAL} b'],
  ['RenewCommandCopy','\\newcommand{\\own}[1]{}\\newcommand{\\re}[1]{#1}\\RenewCommandCopy{\\own}{\\re}','A \\own{REAL} b'],
  ['DeclareTextFontCommand','\\newcommand{\\own}[1]{}\\let\\own\\undefined\\DeclareTextFontCommand{\\own}{\\bfseries}','A \\own{REAL} b'],
  ['as user cmd argument',OFF+'\\newcommand{\\wrap}[1]{(#1)}','A \\wrap\\own{REAL} b'],
  ['star',OFF,'A \\own*{REAL} b'],
  ['section arg toc',OFF,'\\tableofcontents\\section{T\\own{SECRET} x}\\section{U \\own{SECRET}} b'],
  ['caption',OFF,'\\begin{figure}x\\caption[S\\own{SECRET}]{REAL\\own{SECRET} y}\\end{figure} b'],
  ['footnote numbering',OFF,'A\\own{x\\footnote{SECRET}\\label{q}} b\\footnote{REAL} c'],
  ['label ref in off',OFF,'\\section{X}\\own{SECRET\\label{q}} b REAL'],
  ['state in group',OFF,'{\\dntrue A \\own{REAL} b} c'],
  ['off empty with cr',OFF,'A\r\n\r\n\\own{SECRET}\r\n\r\nREAL b\r\n'],
  ['after hyphen/quote',OFF,'a``\\own{SECRET}`b REAL -\\own{SECRET}- q'],
  ['before punctuation space factor',OFF,'REAL A.\\own{SECRET} B. C\\own{SECRET}. D'],
  ['table cells',OFF,'\\begin{tabular}{l|l}\\own{SECRET}&\\own{SECRET}REAL\\\\\\own{SECRET}\\multicolumn{2}{c}{REAL}\\\\ x&\\own{SECRET}\\end{tabular}'],
  ['def inline off text',OFF,'A \\ifdn SECRET note \\fi REAL b'],
  ['inline off with else',OFF,'A \\ifdn SECRET note \\else REAL\\fi b'],
  ['inline off block',OFF,'A\n\n\\ifdn\nSECRET note\n\\fi\n\nREAL b'],
  ['ifthenelse inline','\\usepackage{ifthen}\\newboolean{dn}','A \\ifthenelse{\\boolean{dn}}{SECRET note}{} REAL b'],
  ['iftoggle own','\\usepackage{etoolbox}\\newtoggle{dn}\\newcommand{\\own}[1]{\\iftoggle{dn}{#1}{}}','A \\own{SECRET note} REAL b'],
  ['gobble idiom','\\newif\\ifdn\\makeatletter\\newcommand{\\own}{\\ifdn\\expandafter\\@firstofone\\else\\expandafter\\@gobble\\fi}\\makeatother','A \\own{SECRET note} REAL b'],
  ['gobble let','\\makeatletter\\let\\own\\@gobble\\makeatother','A \\own{SECRET note} REAL b'],
  ['let in conditional','\\newif\\ifdn\\newcommand{\\own}[1]{#1}\\makeatletter\\ifdn\\else\\let\\own\\@gobble\\fi\\makeatother','A \\own{SECRET note} REAL b'],
  ['renew off at end','\\newcommand{\\own}[1]{\\textbf{#1}}\\renewcommand{\\own}[1]{}','A \\own{SECRET note} REAL b'],
  ['uncertain CJK bytes','\\ifdefined\\DRAFT\\newcommand{\\own}[1]{#1}\\else\\newcommand{\\own}[1]{}\\fi','A \\own{秘密秘密这里需要修改} REAL b'],
  ['uncertain email','\\ifdefined\\DRAFT\\newcommand{\\own}[1]{#1}\\else\\newcommand{\\own}[1]{}\\fi','A \\own{SECRET.name@example.org} REAL b'],
  ['savebox','\\newsavebox{\\bx}\\newcommand{\\own}[1]{\\sbox{\\bx}{#1}}','A \\own{SECRET note} REAL b'],
  ['phantom','\\newcommand{\\own}[1]{\\phantom{#1}}','A \\own{SECRET note} REAL b'],
  ['def store','\\newcommand{\\own}[1]{\\gdef\\stored{#1}}','A \\own{SECRET note} REAL b'],
  ['wrapper with colour group','\\newcommand{\\todo}[1]{}\\newcommand{\\ada}[1]{{\\color{red}\\todo{#1}}}\\usepackage{color}','A \\ada{SECRET note} REAL b'],
  ['wrapper text+todo','\\newcommand{\\todo}[1]{}\\newcommand{\\ada}[1]{\\textbf{}\\todo{Ada: #1}}','A \\ada{SECRET note} REAL b'],
  ['ada switch wraps todo','\\newif\\ifdn\\newcommand{\\todo}[1]{x#1}\\newcommand{\\ada}[1]{\\ifdn\\todo{Ada: #1}\\fi}','A \\ada{SECRET note} REAL b'],
  ['ada ON wraps todo','\\newif\\ifdn\\dntrue\\newcommand{\\todo}[1]{}\\newcommand{\\ada}[1]{\\ifdn\\todo{Ada: #1}\\fi}','A \\ada{SECRET note} REAL b'],
  ['NewEnviron','\\usepackage{environ}\\NewEnviron{own}{}','A \\begin{own}SECRET note\\end{own} REAL b'],
  ['env switch','\\usepackage{comment}\\newif\\ifdn\\ifdn\\includecomment{own}\\else\\excludecomment{own}\\fi','A\n\\begin{own}\nSECRET note\n\\end{own}\nREAL b'],
  ['stub overridden by package','\\providecommand{\\own}[1]{}\\input{later}','A \\own{REAL} b',{'later.tex':'\\renewcommand{\\own}[1]{#1}'}],
  ['DeclareRobust',OFF.replace('newcommand','DeclareRobustCommand'),'A\\own{SECRET} REAL \\section{q\\own{SECRET}}'],
  ['newline arg',OFF,'A \\own\n{SECRET} REAL b'],
  ['blank arg','\\newcommand{\\own}[1]{}','A \\own\n\n{REAL} b'],
  ['xspace next','\\usepackage{xspace}\\newcommand{\\cm}{REAL\\xspace}'+OFF,'\\cm\\own{SECRET} b \\cm{}\\own{SECRET}, c'],
  ['skip glue',OFF,'A\\hskip 3pt\\own{SECRET}plus REAL b\\vspace{1em}\\own{SECRET}\n\nc'],
  ['begin of env',OFF,'\\begin{center}\\own{SECRET}\nREAL\\end{center}\\begin{itemize}\\own{SECRET}\\item REAL\\end{itemize}'],
  ['align','\\usepackage{amsmath}'+OFF,'\\begin{align}a&=\\own{SECRET}b\\\\\\own{SECRET}[c]&=d REAL\\end{align}'],
  ['set off in a later file',D+'\\dntrue\\input{settings}','A \\own{SECRET note} REAL b',{'settings.tex':'\\dnfalse\n'}],
  ['set off in a later package',D+'\\dntrue\\usepackage{fin}','A \\own{SECRET note} REAL b',{'fin.sty':'\\dnfalse\n'}],
  ['two switches, one on','\\newif\\ifdn\\newif\\ifrev\\dntrue\\newcommand{\\own}[1]{\\ifdn\\ifrev#1\\fi\\fi}','A \\own{SECRET note} REAL b'],
  ['own package with an option','\\usepackage{labnotes}','A \\own{SECRET note} REAL b',{'labnotes.sty':'\\ProvidesPackage{labnotes}\\newif\\ifdn\\DeclareOption{show}{\\dntrue}\\ProcessOptions\\relax\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\n'}],
  ['switch let to iffalse',D+'\\dntrue\\let\\ifdn\\iffalse','A \\own{SECRET note} REAL b'],
  ['switch in the preamble too',OFF+'\\ifdn\\newcommand{\\tea}{x}\\else\\newcommand{\\tea}{REAL}\\fi','\\tea{} \\own{SECRET note} b'],
  ['bib/cite optional',OFF,'x \\cite\\own{SECRET}[p. 3]{k} REAL'],
];

// Code for another engine or output: a PDF from this engine says nothing about it, so the paper must typeset to the same bytes in the other one as well.
const XE = '\\ifdefined\\XeTeXversion';
const TEA = '\\newcommand{\\tea}{Tee}\\else\\newcommand{\\tea}{Tea}\\fi';
const ENGINES = [
  ['XeTeXversion', XE + TEA, '\\tea{} is hot. ' + XE + ' Xe text\\else pdf text\\fi'],
  ['undefined test', '\\ifx\\XeTeXversion\\undefined\\newcommand{\\tea}{Tea}\\else\\newcommand{\\tea}{Tee}\\fi', '\\tea'],
  ['pdfoutput number', '\\newif\\ifpdf\\ifx\\pdfoutput\\undefined\\pdffalse\\else\\ifnum\\pdfoutput>0 \\pdftrue\\fi\\fi', '\\ifpdf pdf text\\else other text\\fi'],
  ['own switch set by a test', '\\newif\\ifweb' + XE + '\\webtrue\\fi', '\\ifweb Xe text\\else pdf text\\fi'],
  ['switch set by that switch', '\\newif\\ifweb\\newif\\ifrich' + XE + '\\webtrue\\fi\\ifweb\\richtrue\\fi', '\\ifrich Xe text\\else pdf text\\fi'],
  ['switch set through a command', '\\newif\\ifweb\\newcommand{\\goweb}{\\webtrue}' + XE + '\\goweb\\fi', '\\ifweb Xe text\\fi b'],
  ['switch set in a file of one engine', '\\newif\\ifweb' + XE + '\\input{xe}\\fi', '\\ifweb Xe text\\fi b', { 'xe.tex': '\\webtrue\n' }],
  ['command defined by a test', XE + '\\newcommand{\\own}[1]{#1}\\else\\newcommand{\\own}[1]{}\\fi', '\\own{Xe text} b'],
  ['command that holds a test', '\\newcommand{\\own}[1]{' + XE + '#1\\fi}\\newcommand{\\more}[1]{\\own{#1}}', '\\own{Xe text} \\more{Xe words} b'],
  ['note behind a test', '\\newif\\ifdn\\dntrue\\newcommand{\\loud}[1]{\\ifdefined\\relax#1\\fi}', XE + '\\loud{Xe text}\\ifdn Xe words\\fi\\fi b'],
  ['etoolbox ifdef', '\\usepackage{etoolbox}\\ifdef{\\XeTeXversion}{\\newcommand{\\tea}{Tee}}{\\newcommand{\\tea}{Tea}}', '\\tea \\ifdef{\\XeTeXversion}{Xe text}{pdf text}'],
  ['toggle', '\\usepackage{etoolbox}\\newtoggle{web}' + XE + '\\toggletrue{web}\\fi', '\\iftoggle{web}{Xe text}{pdf text}'],
  ['iftex', '\\usepackage{iftex}\\ifxetex' + TEA, '\\tea \\ifXeTeX Xe text\\else pdf text\\fi'],
];

/** One case: what the export would hand out, and what it says about it. */
async function run(n, files, engine) {
  const { cleaned, hidden } = cleanFiles(files, Object.keys(files), '.');
  const secretsNamed = (list, now) => {
    const rest = withoutTexts(now, list);
    return !SECRET.test(inBody(rest));
  };
  check(secretsNamed(hidden, cleaned), `${n}: every hidden text is among the places to try`);
  if (!hasTex) return null;
  const all = await typeset(n, cleaned, engine);
  if (!all) return { failed: true };
  const r = await takeOutUnprinted(cleaned, hidden, async (without) => !!(await typeset(n, without, engine))?.equals(all));
  check(r.runs <= 5, `${n}: at most five more typesets, ${r.runs} were run`);
  eq((inBody(r.files).match(/REAL/g) ?? []).length, (inBody(cleaned).match(/REAL/g) ?? []).length, `${n}: what is printed stays`);
  check((await typeset(n, r.files, engine))?.equals(all), `${n}: the PDF is the same, byte for byte`);
  // what stayed is still where the finder saw it, so removing the named places leaves no secret
  check(!SECRET.test(inBody(cleaned)) || secretsNamed([...r.kept, ...r.removed], cleaned), `${n}: what is left is named`);
  eq(r.kept.length + r.removed.length, hidden.length, `${n}: each place is on one of the two lists`);
  return { ...r, body: inBody(r.files).trim() };
}

try {
  const results = {};
  const jobs = CASES.map(([n, pre, body, more], i) => async () => { results[n] = await run(`c${i}`, paper(pre, body, more)); });
  await Promise.all(Array.from({ length: 6 }, async () => { for (let j = jobs.shift(); j; j = jobs.shift()) await j(); }));
  if (hasTex) {
    const failed = Object.entries(results).filter(([, r]) => r.failed).map(([n]) => n);
    // the first two are errors in the paper itself; an export refuses those
    const may = ['skip glue', 'bib/cite optional', ...(works('kpsewhich', 'environ.sty') && works('kpsewhich', 'trimspaces.sty') ? [] : ['NewEnviron']), ...(works('kpsewhich', 'comment.sty') ? [] : ['env switch'])];
    eq(failed.filter((n) => !may.includes(n)), [], 'the test papers typeset');
    for (const n of ['def inline off text', 'inline off with else', 'inline off block', 'gobble idiom', 'gobble let', 'renew off at end', 'savebox', 'section arg toc', 'caption', 'table cells', 'uncertain CJK bytes', 'uncertain email']) {
      check(!SECRET.test(results[n].body), `${n}: proven and gone: ${results[n].body}`);
    }
    for (const n of ['etoolbox booltrue', 'csname dynamic', 'unless', '@namedef', 'phantom', 'state in group']) check(results[n].kept.length > 0, `${n}: named`);
    for (const engine of ['-pdfxe', '-pdflua']) {
      const r = await run(`e${engine}`, paper(`${OFF}`, 'REAL \\own{SECRET} \\ifdn SECRET \\else REAL\\fi'), engine);
      if (!r.failed) check(!SECRET.test(r.body), `${engine}: the PDF is the same each time, so the text goes`);
    }
    const other = works('xelatex', '--version');
    for (const [n, pre, body, more] of ENGINES) {
      const files = paper(pre, body, more);
      const { cleaned, hidden } = cleanFiles(files, Object.keys(files), '.');
      const all = await typeset('en', cleaned);
      check(all, `${n}: the paper typesets`);
      const r = await takeOutUnprinted(cleaned, hidden, async (without) => !!(await typeset('en', without))?.equals(all));
      eq(r.files['main.tex'].toString(), cleaned['main.tex'].toString(), `${n}: nothing goes`);
      if (!other) continue;
      const before = await typeset('en', cleaned, '-pdfxe');
      check(before, `${n}: the paper typesets in the other engine`);
      check((await typeset('en', r.files, '-pdfxe'))?.equals(before), `${n}: the ZIP typesets there to the same PDF`);
    }
    // several commands, of which some print: what is silent goes, what is not is named
    const r = await run('mixed', paper(`${D}\\newcommand{\\loud}[1]{\\ifdefined\\relax#1\\fi}\\newcommand{\\quiet}[1]{}`, 'A \\own{SECRET}\\quiet{SECRET} \\loud{REAL} \\ifdn SECRET\\else REAL\\fi'));
    check(!SECRET.test(r.body) && r.kept.every((h) => ['\\loud', '\\ifdn'].includes(h.command)), 'mixed: only what prints stays');
  }

  // ---- code for another engine, and code that loads or defines, is never tried
  for (const [n, pre, body, more] of ENGINES) {
    const files = paper(pre, body, more);
    eq(cleanFiles(files, Object.keys(files), '.').hidden.filter((h) => !h.fixed), [], `${n}: nothing to try`);
  }
  const offered = (pre, body, more) => { const f = paper(pre, body, more); const r = cleanFiles(f, Object.keys(f), '.'); return r.hidden.map((h) => `${h.fixed ? 'named' : 'tried'} ${r.cleaned[h.file].subarray(h.start, h.end)}`); };
  eq(offered(OFF + '\\ifdn\\usepackage{a}\\else\\usepackage{b}\\fi\\input{set}', 'x', { 'set.tex': '\\ifdn\\geometry{a5paper, landscape}\\fi' }), [], 'a branch before the document is code');
  eq(offered(OFF, '\\ifdn a note \\setlength{\\parindent}{1em}\\fi \\ifdn a \\newcommand{\\x}{y}\\fi \\ifdn b c\\newline\\fi'), ['named  a note \\setlength{\\parindent}{1em}', 'named  a \\newcommand{\\x}{y}', 'tried  b c\\newline'], 'a branch that sets or defines is named, not tried');
  eq(offered(OFF + '\\providecommand{\\SetUpList}[1]{}\\SetUpList{names=short, dates=long}\\title{Tea \\own{a b}}', 'x'), ['named names=short, dates=long', 'tried a b'], 'nor a call before the document that a definition of the paper turns off');
  eq(offered('', '\\ifdefined\\DRAFT a b\\else c d\\fi \\ifx\\a\\b e f\\fi \\ifdraft{g h}{i j}'), [], 'nor one on a test that is not the paper’s own switch');

  // ---- where a place is
  const crlf = cleanFiles(paper('\\newif\\ifdn % x\r\n% gone\r\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\r', '\r\n% gone\r\né \\own{SECRET}\r\n\\ifdn SECRET\r\n\\fi\r'), ['main.tex'], '.');
  const src = paper('\\newif\\ifdn % x\r\n% gone\r\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\r', '\r\n% gone\r\né \\own{SECRET}\r\n\\ifdn SECRET\r\n\\fi\r')['main.tex'].toString().split(/\r?\n/);
  eq(crlf.hidden.map((h) => [h.command, h.line]).sort(), [['\\ifdn', src.findIndex((l) => l.startsWith('\\ifdn S')) + 1], ['\\own', src.findIndex((l) => l.includes('\\own{S')) + 1]], 'the line is the one in the project, with comments and Windows line ends');
  check(crlf.hidden.every((h) => /^\s*SECRET\s*$/.test(crlf.cleaned['main.tex'].subarray(h.start, h.end).toString())), 'and the bytes are the ones in the cleaned file');
  const quiet = cleanFiles(paper(`${D}\\newcommand{\\move}[1]{\\ifdn\\input{#1}\\fi}`, '\\move{parts/x}\\verb|\\own{a}|\\url{\\own{b}}\\own{} \\todo{\\own{c}}\\iff', { 'parts/x.tex': 'x' }), ['main.tex', 'parts/x.tex'], '.');
  eq(quiet.hidden, [], 'a file name, a verbatim text, an empty argument and what was already removed are no hidden text');

  const places = (pre, body, more) => cleanFiles(paper(pre, body, more), Object.keys(paper(pre, body, more)), '.').hidden.map((h) => `${h.command} ${h.line}`);
  const ON = '\\newif\\ifdn\\dntrue\n\\newcommand{\\own}[1]{\\ifdn#1\\fi}\n';
  eq(places(ON, '\\own{a b} \\ifdn c d\\fi'), [], 'notes that are on are in the PDF: nothing to look for, and no typeset');
  eq(places(ON, '\\ifdn a\\else b c\\fi'), ['\\ifdn 6'], 'but what the switch leaves out is');
  eq(places(`${ON}\\dnfalse`, '\\own{a b} \\ifdn c\\else d\\fi').length, 3, 'set both ways: unsure, so all of it is tried');
  for (const [how, pre] of Object.entries({ macro: '\\newcommand{\\x}{\\dnfalse}', conditional: '\\ifdefined\\D\\dnfalse\\fi', 'by name': '\\setbool{dn}{false}' })) {
    eq(places(ON + pre, '\\own{a b}').length, 1, `set in another way (${how}): not taken for on`);
  }
  eq(places(ON, '{\\dnfalse\\own{a b}}').length, 1, 'nor when the document changes it');

  // ---- nothing goes without proof, whatever the typesets say
  const many = (n) => Array.from({ length: n }, (_, i) => ({ file: 'a', line: i + 1, command: `\\c${i % 4}`, group: `c${i % 4}`, start: i * 2, end: i * 2 + 1 }));
  const text = { a: Buffer.from('x '.repeat(40)) };
  let tried = 0;
  const never = await takeOutUnprinted(text, many(40), async () => { tried++; return false; });
  eq([never.removed.length, never.kept.length, never.runs, tried, never.files.a.equals(text.a)], [0, 40, 5, 5, true], 'no typeset agrees: all of it stays');
  let last = null;
  const some = await takeOutUnprinted(text, many(40), async (f) => { const ok = !many(40).some((h) => h.group === 'c1' && f.a[h.start - (text.a.length - f.a.length)] === undefined) && f.a.length >= 60; if (ok) last = f; return ok; });
  check(some.files === (last ?? text), 'what is handed out is what the last agreeing typeset saw');

  // ---- files made to be slow
  const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('\n');
  const nm = (i) => [...String(i)].map((c) => 'abcdefghij'[c]).join('');
  const ahead = (n) => lines(n, (i) => `\\newcommand{\\q${nm(i)}}{\\@ifnextchar[{\\q${nm(i + 1)}}{\\q${nm(i + 2)}}}`);
  const SLOW = {
    notes: ['\\newcommand{\\own}[1]{\\ifdefined\\D #1\\fi}', lines(20000, () => 'text \\own{some note} more')],
    todos: ['', lines(20000, () => 'text \\todo{some note} more')],
    'todos left': ['\\newcommand{\\todo}{TODO}', lines(20000, () => 'text \\todo more')],
    words: ['', lines(20000, () => 'plain words of a long text with \\emph{x} and more, some')],
    newifs: [lines(3000, (i) => `\\newif\\ifq${nm(i)}`), lines(3000, () => 'plain words of a long text and more')],
    lookahead: [ahead(60), 'x'],
    'lookahead under a note': [`\\newcommand{\\todo}{\\@ifnextchar[{\\qa}{\\qb}}\n${ahead(3000)}`, '\\todo{x}'],
    chain: [`${lines(5000, (i) => `\\newcommand{\\q${nm(i)}}[1]{\\q${nm(i + 1)}{#1}}`)}\n\\newcommand{\\q${nm(5000)}}[1]{\\todo{#1}}`, 'x'],
    'nested environments': ['\\newenvironment{todo}{}{}', `${lines(5000, () => '\\begin{todo}')}x${lines(5000, () => '\\end{todo}')}`],
    'nested uses': ['\\newcommand{\\own}[1]{}', `${'\\own{'.repeat(5000)}x${'}'.repeat(5000)}`],
    'nested conditionals': ['\\newif\\ifq', `${'\\ifq a '.repeat(5000)}x${'\\fi '.repeat(5000)}`],
    'many conditionals in one definition': [`\\newif\\ifq\\newcommand{\\own}[1]{${'\\ifdefined\\D a\\else b\\fi '.repeat(2000)}#1}`, '\\own{x y}'],
    'empty begins': ['\\newcommand{\\own}[1]{}', `\\own{${'\\begin{}'.repeat(5000)}x!}`],
    'one engine test after another': [lines(3000, (i) => `\\newif\\ifq${nm(i)}\\ifq${nm(i + 1)}\\q${nm(i)}true\\fi`) + '\\newif\\ifq' + nm(3000) + '\\ifdefined\\XeTeXversion\\q' + nm(3000) + 'true\\fi', lines(3000, (i) => `\\ifq${nm(i)} a b\\fi`)],
    'many engine tests': ['\\newcommand{\\own}[1]{}', lines(10000, () => '\\ifdefined\\XeTeXversion a\\fi \\own{b c}')],
    'nested engine tests': ['', `${'\\ifdefined\\XeTeXversion a '.repeat(5000)}x${'\\fi '.repeat(5000)}`],
    'open brackets': ['\\newcommand{\\own}[2][]{}', '\\own['.repeat(20000)],
  };
  for (const [n, [pre, body]] of Object.entries(SLOW)) {
    const started = Date.now();
    const files = paper(pre, body);
    const r = await cleanInWorker(files, ['main.tex'], '.').catch((err) => ({ err }));
    check(!r.err, `${n}: cleaned within the limits: ${r.err}`);
    if (process.env.TIMES) console.log(n, Date.now() - started, 'ms', r.hidden.length);
    withoutTexts(r.cleaned, r.hidden);
  }
  const table = Buffer.from('\\draw (0.1,0.2) -- (0.3,0.4);\n'.repeat(1e6));
  const large = await cleanInWorker({ ...paper(OFF, '\\own{SECRET} % x'), 'table.tex': table, 'points.csv': table }, ['main.tex', 'points.csv', 'table.tex'], '.');
  eq([large.stats.tooLarge, large.stats.comments, large.hidden.length, large.cleaned['table.tex'].equals(table)], [['points.csv', 'table.tex'], 1, 1, true], 'very large files stay as they are and are named; the paper is cleaned');
  const ms = CLEAN_LIMITS.ms;
  CLEAN_LIMITS.ms = 1;
  const stopped = await cleanInWorker(paper(...SLOW.notes), ['main.tex'], '.').then(() => null, (err) => err);
  CLEAN_LIMITS.ms = ms;
  check(stopped instanceof Error, 'a cleaning past its limit is ended');
  console.log(`hidden-text: ok${hasTex ? '' : ' (no TeX here: the proof was not run)'}`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
