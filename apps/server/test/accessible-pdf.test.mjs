/**
 * "Download accessible PDF" (accessible.ts) against a stand-in for the
 * compiler's POST /accessible: who may ask, what the report looks like after
 * the server read it, which answers hand out no PDF or no web page, and what
 * is left behind.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-accessible-')));
process.env.AUTH_ENABLED = '1';
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_AUTOCOMMIT_MS = '600000';
process.env.ALDINE_ACCESSIBLE_JOB_TTL_MS = '1500';
process.env.ALDINE_ACCESSIBLE_TIMEOUT_MS = '5000';
process.env.RL_COMPILE_CONCURRENCY = '1';
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_HOST', 'ALDINE_PUBLIC_URL', 'ALDINE_PROTECTED_PROJECTS', 'ALDINE_BASE_PATH', 'ALDINE_TEST_HOOKS']) delete process.env[k];

let answer = {};
let status = 200;
let hold = null;
/** What a long run does after its first blank: 'answer', 'cut' or 'silent'. */
let long = null;
const asked = [];
const compiler = http.createServer((req, res) => {
  if (req.url !== '/accessible') { res.statusCode = 503; res.end(); return; }
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    const body = JSON.parse(raw);
    const dir = path.join(process.env.DATA_DIR, body.projectDir);
    asked.push({ url: req.url, ...body, files: fs.readdirSync(dir).sort() });
    fs.mkdirSync(path.join(dir, '.aldine-out'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.aldine-out/main.accessible.pdf'), `%PDF-1.7\nrun ${asked.length}`);
    fs.writeFileSync(path.join(dir, '.aldine-out/main.accessible.html'), `<!DOCTYPE html>\n<title>run ${asked.length}</title>`);
    fs.symlinkSync('/etc/passwd', path.join(dir, '.aldine-out/link.pdf'));
    if (hold) await hold;
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    if (long) {
      res.write(' ');
      await new Promise((f) => setTimeout(f, 50));
      if (long === 'cut') { res.destroy(); return; }
      if (long === 'silent') return;
    }
    res.end(JSON.stringify(answer));
  });
});
await new Promise((r) => compiler.listen(0, '127.0.0.1', r));
process.env.COMPILER_URL = `http://127.0.0.1:${compiler.address().port}`;

const { initDb, db } = await import('../src/db/index.ts');
await initDb();
const auth = await import('../src/auth.ts');
const { GUEST_COOKIE } = await import('../src/guest.ts');
const { registerRoutes } = await import('../src/routes.ts');
const { avoidIn, readReport, accessibleMemory, sweepAccessibleWork } = await import('../src/accessible.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);
await app.ready();

let ip = 0;
const call = (method, url, who, payload) => app.inject({ method, url, remoteAddress: `10.0.0.${++ip % 250 + 1}`, headers: who ?? {}, ...(payload ? { payload } : {}) });
async function person(email) {
  const user = await auth.register(email, 'password123', email.split('@')[0]);
  await db().setEmailPending(user.id, null);
  return { cookie: `${auth.COOKIE}=${await auth.createSession(user.id)}` };
}
const owner = await person('olive@example.com');
const sam = await person('sam@example.com');
const kim = await person('kim@example.com');
const lee = await person('lee@example.com');
const P = (await call('POST', '/api/projects', owner, { name: 'Tea & cups' })).json().id;
const base = `/api/projects/${P}/accessible`;

/** Starts one and follows it to its end. */
async function make(who = owner) {
  const started = await call('POST', base, who, { branch: 'main' });
  eq(started.statusCode, 202, `it starts: ${started.body}`);
  for (;;) {
    const r = await call('GET', `${base}/${started.json().job}`, who);
    if (r.json().state !== 'running') return { status: r.statusCode, ...r.json() };
    await new Promise((f) => setTimeout(f, 20));
  }
}

// ---- the report is read, not trusted
const figure = { file: 'main.tex', line: 88, page: 4, kind: 'includegraphics', graphic: 'plots/speed.pdf', label: 'Figure 2', part: 1, parts: 2, caption: 'Speed\nover time' };
const read = readReport({
  passed: 'yes', title: { text: 'A paper', from: 'source' }, language: { tag: 'en-US', from: 'default' },
  pages: { total: 12, equal: 11, standIn: [4, 'x', -1], different: [] },
  figures: [figure, { file: '/usr/share/x.tex', line: 3, page: 1, kind: 'other' }, { file: '../../secret.tex', line: 3 }, 'nonsense'],
  described: 3, fonts: [{ name: 'Helvetica', standIn: null, pages: [4], graphic: 'a.pdf' }], notes: [{ kind: 'table', text: 'x'.repeat(5000), file: 'main.tex', line: 1 }, { kind: 'table' }],
});
eq(read.figures[0], { ...figure, caption: 'Speed over time', nth: 1, source: null, twin: null, command: null, times: 1, inFormula: false, group: null }, 'a figure arrives as it was sent, its caption on one line');
eq(read.figures.slice(1).map((f) => [f.file, f.line, f.kind, f.parts]), [[null, null, 'other', 1], [null, null, 'other', 1], [null, null, 'other', 1]], 'a file outside the project is no place to go to');
eq([read.passed, read.pages.standIn, read.notes.length, read.notes[0].text.length], [false, [4], 1, 401], 'other values are dropped or cut');
eq(readReport({ notes: [{ kind: 'drawing', text: '3 drawings', mend: 'Say it', open: false, file: 'main.tex', line: 9, page: 2, places: [{ file: 'main.tex', line: 9, page: 2 }, { file: 7, page: 3 }] }, { kind: 'brand new', text: 'Something else' }, { text: 'No kind' }] }).notes,
  [{ kind: 'drawing', text: '3 drawings', mend: 'Say it', open: false, file: 'main.tex', line: 9, page: 2, places: [{ file: 'main.tex', line: 9, page: 2 }, { file: null, line: null, page: 3 }] }, ...[['brand new', 'Something else'], ['', 'No kind']].map(([kind, text]) => ({ kind, text, mend: '', open: true, file: null, line: null, page: null, places: [] }))], 'a note of any kind arrives');
eq(readReport({ notes: [{ kind: 'decoration', text: 'x' }, { kind: 'title', text: 'The source has no \\title, so the PDF is named after the largest text there: "x"' }, { kind: 'title', text: 'x' }, { kind: 'decoration', text: 'x', open: true }] }).notes.map((n) => n.open),
  [false, false, true, true], 'an older compiler does not say what is only to know');
const ofErrors = { kind: 'errors', text: 'The document has 2 errors. First error: Undefined control sequence (main.tex, line 4)', file: 'main.tex', line: 4 };
eq(readReport({ notes: [ofErrors], doubts: [{ check: 'cells', text: 'x' }] }), { ...readReport({}), notes: [{ ...ofErrors, page: null, mend: '', open: true, places: [] }] }, 'what the writer only doubts is not for authors');
eq(readReport({ named: [{ text: 'ORCID', times: 2 }, { text: 'E-mail' }, { times: 3 }, 'x'] }).named, [{ text: 'ORCID', times: 2 }, { text: 'E-mail', times: 1 }], 'small pictures that say what they are');
eq(readReport(null).figures, [], 'no report has empty lists');
const src = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Buffer.from(v)]));
const placed = readReport({ figures: [{ file: 'a.tex', line: 2, kind: 'other', nth: 2 }, { file: 'a.tex', line: 9 }, { file: 'toString', line: 1 }] }, src({ 'a.tex': 'x\n  \\pair{a}{b}\r\n' }));
const again = readReport({ figures: [{ file: 'a.tex', line: 1, kind: 'drawing', command: 'wire', times: 8, inFormula: true }] }).figures[0];
eq([again.command, again.times, again.inFormula], ['wire', 8, true], "a drawing the author's command makes again and again comes with its name");
const begin = '\\begin{figure}\n\\includegraphics{a}\n\\includegraphics[alt={A {b} c}, width=2cm]{b}\n\\end{figure}\n';
const grouped = readReport({ figures: [{ file: 'a.tex', line: 6, group: 3, parts: 2 }, { file: 'a.tex', line: 7 }], groups: [{ group: 3, file: 'a.tex', line: 5, label: 'Figure 2', caption: 'Two\nplots', parts: 2 }, { file: 'a.tex', line: 5 }] }, src({ 'a.tex': begin.repeat(3).replace('[alt={A {b} c}, width=2cm]', '[width=2cm]') }));
eq(grouped.groups, [{ file: 'a.tex', line: 5, page: null, group: 3, source: '\\begin{figure}', twin: { nth: 2, of: 3 }, label: 'Figure 2', caption: 'Two plots', parts: 2 }], 'pictures of one figure come with the line it begins at, and which of the equal lines that is');
eq(grouped.figures.map((f) => [f.group, f.twin]), [[3, { nth: 2, of: 3 }], [null, { nth: 2, of: 3 }]], 'a picture names its group; a description does not make a line another one');
eq(placed.figures.map((f) => [f.nth, f.source]), [[2, '\\pair{a}{b}'], [1, null], [1, null]], 'a figure comes with the line that puts it in');
eq(avoidIn(src({ 'main.tex': '\\usepackage{graphicx,tikz}\n\\tikzset{alt/.try={x}}' })), [], 'an ordinary paper takes both keys');
eq(avoidIn(src({ 'main.tex': '\\usepackage{graphics} % graphicx' })), ['graphicx'], 'the older package takes none');
eq(avoidIn(src({ 'main.tex': '\\includegraphics[width=2cm]{a}' })), [], 'options in use are taken');
eq(avoidIn(src({ 'main.tex': '\\usepackage{tikz}', 'my.sty': '\\tikzset{alt/.code args={<#1>#2#3}{}}' })), ['tikz'], 'an alt key of the paper’s own is not ours');
eq(avoidIn(src({ 'main.tex': '\\usepackage{tikz}\\usetikzlibrary{overlay-beamer-styles}' })), ['tikz'], 'nor one of a library');
eq(avoidIn(src({ 'main.tex': '\\usepackage[a={[b]}, c]{xcolor, tikz}' })), [], 'brackets among the options of a package');
{
  // this runs in the app's own process, so its time must grow with the file and not with its square
  const cost = (part, times) => { const files = src({ 'main.tex': part.repeat(times) }); const from = process.cpuUsage(); avoidIn(files); const { user, system } = process.cpuUsage(from); return (user + system) / 1000; };
  for (const part of ['\\includegraphics[', '\\usepackage{', '\\usepackage[', '\\usepackage[[', '\\usepackage[]{']) {
    const ms = Math.min(...[0, 1, 2].map(() => cost(part, 60_000)));
    check(ms < 1500, `many openings of ${part} that never close are read quickly (${Math.round(ms)} ms)`);
  }
}

eq([readReport({}).webError, readReport({ web: { error: null } }).webError, readReport({ web: { error: 'limit' } }).webError, readReport({ web: { error: 'odd' } }).webError], [null, null, 'limit', 'failed'], 'why there is no web page');

// ---- questions about the notation: what goes into the source comes as it was sent or not at all
const power = { kind: 'script', notation: 'q^a', tex: 'q^a', options: [{ answer: 'power', told: 'q to the a' }, { answer: 'label', told: 'q superscript a' }], now: 'q superscript a', times: 7, file: 'a.tex', line: 2, page: 3 };
const arrived = { ...power, answer: null, said: null };
const askedOf = (ask, files) => readReport({ open: { ask } }, files).open.ask;
eq([{}, { open: 'x' }, { open: [power] }, { open: { ask: 'x', more: -1 } }, { open: { more: 4 } }].map((r) => readReport(r).open), [0, 0, 0, 0, 4].map((more) => ({ ask: [], more })), 'a compiler that asks nothing');
eq(askedOf([power], src({ 'a.tex': 'x\n$q^a$\n\n$q^a$' })), [{ ...arrived, source: '$q^a$', twin: { nth: 1, of: 2 } }], 'a question arrives as it was sent, with its line');
eq(askedOf([{ ...power, file: '../x.tex', times: 'many', page: 'x', answer: 'label', now: null, comment: '% !say q^a = label' }]), [{ ...power, file: null, line: null, page: null, times: 1, answer: 'label', said: null, now: '', source: null, twin: null }], 'other values are dropped');
const typed = { file: 'parts/b.tex', line: 8, tex: '\\qq^a' };
const saidOf = (said, answer = 'label') => askedOf([{ ...power, answer, said }])[0].said;
eq([saidOf({ ...typed, more: 1 }), saidOf({ ...typed, file: './parts/../b.tex' })], [typed, { ...typed, file: 'b.tex' }], 'an answer comes with the place of its comment');
eq([undefined, 'x', { ...typed, file: '../b.tex' }, { ...typed, file: '/b.tex' }, { ...typed, line: 0 }, { ...typed, line: '8' }, { ...typed, tex: 'q'.repeat(201) }, { ...typed, tex: 'q\n^a' }, { ...typed, tex: '' }].map((x) => saidOf(x)), Array(9).fill(null), 'a place that cannot be edited is none');
eq(saidOf(typed, null), null, 'nor has an open question one');
const table = { kind: 'table', notation: '', now: 'none', options: [{ answer: 'none', told: 'no head' }], file: 'a.tex', line: 2, answer: 'none' };
eq(askedOf([{ ...table, said: { file: 'a.tex', line: 1, tex: undefined } }, { ...table, options: [], said: { file: 'a.tex', line: 1, tex: '% !header' } }, { ...table, said: { file: '/a.tex', line: 1 } }, { ...table, options: [], answer: null }]).map((q) => [q.answer, q.said]), [['none', { file: 'a.tex', line: 1, tex: '' }], ['none', { file: 'a.tex', line: 1, tex: '' }], ['none', null]], 'an answered table comes with its comment line');
const alike = { 'a.tex': '\\begin{tabular}{l}\n% !header = none\n\\begin{tabular}{l}', 'b.tex': '\\begin{tabular}{l}' };
const alsoOf = (more) => readReport({ open: { ask: [{ ...table, line: 1, said: { file: 'a.tex', line: 2 }, ...more }] } }, src(alike)).open.ask[0];
const tabular = '\\begin{tabular}{l}';
eq(alsoOf({ also: [{ file: 'a.tex', line: 3, more: 1 }, { file: 'b.tex', line: 1 }, { file: 'a.tex', line: 3 }, { file: 'a.tex', line: 1 }, { file: '../b.tex', line: 1 }, { file: 'b.tex' }, 'x'] }).also, [{ file: 'a.tex', line: 3, source: tabular, twin: { nth: 2, of: 2 } }, { file: 'b.tex', line: 1, source: tabular, twin: { nth: 1, of: 1 } }], 'the other tables of a question come once each, with their lines, and not the one it asks about');
eq([alsoOf({}), alsoOf({ also: 'x' })].map((q) => [Object.hasOwn(q, 'also'), Object.hasOwn(q.said, 'also')]), [[false, false], [false, false]], 'none from an older compiler');
eq(alsoOf({ also: Array.from({ length: 90 }, (_, i) => ({ file: 'c.tex', line: i + 1 })) }).also.length, 60, 'sixty at most');
eq(alsoOf({ said: { file: 'b.tex', line: 1, also: [{ file: 'a.tex', line: 2 }, { file: 'b.tex', line: 1 }, { file: '/a.tex', line: 2 }] } }).said, { file: 'b.tex', line: 1, tex: '', also: [{ file: 'a.tex', line: 2, source: '% !header = none', twin: { nth: 1, of: 1 } }] }, 'and so do their comments');
eq(Object.hasOwn(askedOf([{ ...power, also: [{ file: 'a.tex', line: 1 }] }])[0], 'also'), false, 'a notation has none');
const rows = { kind: 'table', notation: '', options: ['2 columns', 'rows 1, 7 and 13', `rows ${Array.from({ length: 20 }, (_, i) => 101 + i * 7).join(', ')} and 3 columns`, 'r'.repeat(401)].map((answer) => ({ answer, told: 'x' })), file: 'a.tex', line: 1 };
eq(askedOf([rows])[0].options, rows.options.slice(0, 3), 'the heads of a long table are listed in full');
const several = (n, letter, more) => Array.from({ length: n }, (_, i) => ({ ...power, tex: `${letter}^${i}`, ...more }));
eq(askedOf([...several(50, 'r', { answer: 'label' }), ...several(30, 'q')]).map((q) => [q.tex, q.answer]), [...Array.from({ length: 20 }, (_, i) => [`q^${i}`, null]), ...Array.from({ length: 40 }, (_, i) => [`r^${i}`, 'label'])], 'twenty open ones at most, then forty with an answer, the first of each');
eq(askedOf([{ ...power, kind: 'else' }, 'x', { ...power, tex: '' }, { ...power, tex: 'q'.repeat(81) }, { ...power, tex: 'q\n^a' }, { ...power, tex: 'q\u202e^a' }, { ...power, options: [] }, { ...power, options: 'x' }]), [], 'what cannot be answered is not asked');
eq(askedOf([{ ...power, now: 'a' }, { ...power, now: 'b' }, { ...power, tex: 'r^b' }, { ...power, tex: 'r^b', answer: 'label' }]).map((q) => [q.tex, q.now, q.answer]), [['q^a', 'a', null], ['r^b', 'q superscript a', 'label']], 'one comment answers for a notation, so it is asked about once');
const [told] = askedOf([{ ...power, notation: 'n'.repeat(900), now: 't'.repeat(900), options: [{ answer: 'v'.repeat(61), told: 'x' }, { answer: 'a\nb', told: 'x' }, { answer: 'power', told: 'y'.repeat(900) }, { answer: 'power', told: 'again' }, { answer: 'label' }, 'x', 'x', 'x', { answer: 'ninth' }] }]);
eq([told.notation.length, told.now.length, told.options.map((x) => [x.answer, x.told.length])], [401, 401, [['power', 401], ['label', 5]]], 'texts to show are cut, answers are not');
eq(askedOf([{ kind: 'sign', notation: '~', tex: '\\sim' }, { kind: 'table', notation: '', comment: '% !header', options: [{ answer: 'none', told: 'no head' }], file: 'a.tex', line: 1 }]).map((q) => [q.kind, q.tex, q.options.length]), [['sign', '\\sim', 0], ['table', '', 1]], 'a sign takes own words, a table has no formula');

// ---- every table of the paper, as it is told
const loaves = { file: 'a.tex', line: 2, page: 4, name: 'Loaves sold', cells: [['Bakery', '2025'], ['North', null]], rows: 2, columns: 2, head: { rows: 1, columns: [1] }, said: false, build: 'll/1' };
const tablesOf = (tables, files) => readReport({ tables }, files).tables;
eq([Object.hasOwn(readReport({}), 'tables'), tablesOf('x'), tablesOf([])], [false, undefined, []], 'an older compiler lists no tables');
eq(tablesOf([loaves], src({ 'a.tex': 'x\n\\begin{tabular}{ll}\n\\begin{tabular}{ll}' })), [{ ...loaves, saidAt: null, source: '\\begin{tabular}{ll}', twin: { nth: 1, of: 2 } }], 'a table arrives as it was sent, with its line');
eq(tablesOf([{ ...loaves, more: 1, file: '../a.tex', name: 7, page: 4, cells: [['a\u0007b', 5], ['x'], 'y'], rows: -1, columns: 'x', head: 'x', said: 'yes', build: 3 }]), [{ file: null, line: null, page: 4, name: 'Table on page 4', cells: [['a b', ''], ['x', ''], ['', '']], rows: 3, columns: 2, head: { rows: 0, columns: [] }, said: false, saidAt: null, build: '', source: null, twin: null }], 'other values are dropped, and short rows filled up');
eq(tablesOf([{ ...loaves, rows: 30, columns: 20, head: { rows: [9, 1, 1, '2', 31, 0, -3], columns: [3, 1, 21] } }, { ...loaves, head: { rows: 9, columns: 1 } }]).map((t) => t.head), [{ rows: [1, 9], columns: [1, 3] }, { rows: 2, columns: [] }], 'only rows and columns the table has');
const spansOf = (spans, more = {}) => tablesOf([{ ...loaves, spans, ...more }])[0].spans;
eq([spansOf(undefined), spansOf('x'), spansOf([])], [undefined, undefined, []], 'a compiler that sends no spans is told from a table without any');
eq(spansOf([[2, 1, 1, 2], [1, 1, 2, 2], [1, 1, 1, 1], [0, 1, 2, 1], [1, 1, 0, 2], [1, -1, 1, 2], [2, 1, 2, 1], [1, 2, 1, 2], [1, 1, 1.5, 2], ['1', 1, 1, 2], [1, 1, 2], [1, 1, 2, 1, 1], null, 'x', {}]), [[2, 1, 1, 2], [1, 1, 2, 2]], 'only spans of more than one place, within the picture');
eq(spansOf(Array(200).fill([1, 1, 1, 2])).length, 96, 'and no more than places');
const saidAtOf = (saidAt, more = {}) => tablesOf([{ ...loaves, said: true, saidAt, ...more }], src({ 'b.tex': 'x\n% !header = none\n% !header = none' }))[0].saidAt;
eq(saidAtOf({ file: 'b.tex', line: 3 }), { file: 'b.tex', line: 3, source: '% !header = none', twin: { nth: 2, of: 2 } }, 'the comment that decides, in another file, with its line');
eq(saidAtOf({ file: 'c.sty', line: 3, more: 1 }), { file: 'c.sty', line: 3, source: null, twin: null }, 'or without, where the file is not known');
eq([undefined, 'x', {}, { file: '../b.tex', line: 2 }, { file: '/b.tex', line: 2 }, { file: 'b.tex' }, { file: 'b.tex', line: 0 }].map((v) => saidAtOf(v)), Array(7).fill(null), 'nothing outside the project or without a line');
eq(saidAtOf({ file: 'b.tex', line: 2 }, { said: false }), null, 'and none of a table that nobody spoke for');
const [wide] = tablesOf([{ ...loaves, cells: Array(20).fill(Array(20).fill('\u{1F956}'.repeat(50))), rows: 20, columns: 20, build: 'b'.repeat(900) }]);
eq([wide.cells.length, wide.cells[0].length, [...wide.cells[0][0]].length, wide.rows, wide.columns, wide.build.length], [8, 12, 40, 20, 20, 64], 'eight rows of twelve columns, and short texts');
eq(new Set(tablesOf(['b', 'c'].map((x) => ({ ...loaves, build: 'b'.repeat(900) + x }))).map((t) => t.build)).size, 2, 'long ways to build one stay apart');
eq([tablesOf(Array(70).fill(loaves)).length, tablesOf([{ ...loaves, cells: [] }, { ...loaves, cells: [[]] }, { ...loaves, cells: 'x' }, 'x'])], [60, []], 'sixty at most, and none without cells');
eq([{ tablesMore: 15 }, {}, { tablesMore: -1 }, { tablesMore: '15' }, { tables: Array(70).fill(loaves), tablesMore: 5 }].map((r) => readReport({ tables: [loaves], ...r }).tablesMore), [15, 0, 0, 0, 15], 'how many are not listed');
eq(readReport({ tablesMore: 3 }).tablesMore, undefined, 'and nothing of it without a list');
eq(Object.hasOwn(readReport({ decisions: [{ text: 'x' }] }), 'decisions'), false, 'what the writer decided stays here');

// ---- a PDF, its web page and its report
answer = { ok: true, reason: null, error: null, pdf: '.aldine-out/main.accessible.pdf', web: '.aldine-out/main.accessible.html', report: { passed: false, pages: { total: 1, equal: 1, standIn: [], different: [] }, figures: [figure], described: 0 } };
const done = await make();
eq([done.status, done.state, done.report.figures.length], [200, 'done', 1], `it is made: ${done.error}`);
eq([asked[0].url, asked[0].projectDir.startsWith('accessible-work/'), asked[0].rootFile, asked[0].fixedClock], ['/accessible', true, 'main.tex', true], 'from a copy of the project');
eq([asked[0].web, asked[0].fontsOf], [true, `projects/${P}`], 'with the web page, and fonts of this project only');
check(Math.abs(asked[0].sourceDateEpoch - Date.now() / 1000) < 60, 'dated today, since people read it');
eq(fs.readdirSync(path.join(process.env.DATA_DIR, 'accessible-work')), [], 'the copy is gone');
const file = await call('GET', done.url, owner);
eq([file.statusCode, file.headers['content-type'], file.body], [200, 'application/pdf', '%PDF-1.7\nrun 1'], 'the PDF downloads');
check(/attachment; filename="[^"]*-accessible\.pdf"; filename\*=UTF-8''Tea%20%26%20cups%20\(accessible\)\.pdf/.test(file.headers['content-disposition']), `under the paper's name: ${file.headers['content-disposition']}`);
const page = await call('GET', done.web, owner);
eq([page.statusCode, page.headers['content-type'], page.headers['x-content-type-options'], page.headers['content-security-policy'], page.body], [200, 'text/html; charset=utf-8', 'nosniff', 'sandbox', '<!DOCTYPE html>\n<title>run 1</title>'], 'the web page of the same run downloads, with no origin of ours');
check(/^attachment; filename="[^"]*-accessible\.html"; filename\*=UTF-8''Tea%20%26%20cups%20\(accessible\)\.html$/.test(page.headers['content-disposition']), `under the paper's name: ${page.headers['content-disposition']}`);
check((await call('GET', `/api/projects/${P}/log?branch=main&limit=50`, owner)).body.includes('accessible') === false, 'nothing of it is in the history');

// ---- who may ask
eq((await call('POST', base, null, {})).statusCode, 401, 'nobody without an account');
eq((await call('POST', base, sam, {})).statusCode, 403, 'nor someone the project is not shared with');
eq((await call('GET', base, sam)).statusCode, 403, 'who does not see the one made last either');
const token = (await call('POST', '/api/tokens', owner, { name: 't' })).json().token;
check(token, 'setup: a token');
eq((await call('POST', base, { authorization: `Bearer ${token}` }, {})).statusCode, 403, 'an access token starts none');
const link = (role) => call('POST', `/api/projects/${P}/links`, owner, { role, guests: true }).then((r) => r.json().link);
const view = await link('view');
eq((await call('POST', '/api/share-links/join', sam, { project: P, token: view.token })).statusCode, 200, 'setup: Sam joins to view');
answer.report.passed = true;
eq((await make(sam)).state, 'done', 'a viewer may, as they may typeset');
eq((await call('GET', `${base}/${done.job}`, sam)).statusCode, 404, 'but not follow another person’s');
const joined = await call('POST', '/api/share-links/guest', null, { project: P, token: (await link('edit')).token, name: 'Gus' });
const gus = { cookie: [joined.headers['set-cookie']].flat().find((c) => c.startsWith(`${GUEST_COOKIE}=`)).split(';')[0] };
eq((await call('POST', base, gus, {})).statusCode, 403, 'a guest never typesets');
const latest = await call('GET', base, gus);
eq(latest.statusCode, 200, 'but sees the one made last');
const madeSaid = async (who, branch = 'main') => (await call('GET', `/api/projects/${P}/compile-status?branch=${branch}`, who)).json().accessibleMade;
eq([await madeSaid(gus), await madeSaid(gus, 'empty'), await madeSaid(owner)], [true, undefined, undefined], 'and is told that there is one as the project opens, where there is; who can make one needs no telling');
eq((await call('GET', latest.json().url, gus)).body, '%PDF-1.7\nrun 2', 'and downloads it, as they do the PDF');
eq([latest.json().older, Date.now() - latest.json().madeAt < 60_000], [false, true], 'made just now, from the text as it is');
eq((await call('GET', latest.json().web, gus)).body, '<!DOCTYPE html>\n<title>run 2</title>', 'and its web page');
const main = (await call('GET', `/api/projects/${P}/file?branch=main&path=main.tex`, owner)).body;
const save = (content) => call('PUT', `/api/projects/${P}/file`, owner, { branch: 'main', path: 'main.tex', content });
const mine = await make();
eq(mine.older, false, 'the one who made it is told the same');
eq((await save(`${main}\n% later`)).statusCode, 200, 'setup: an edit');
eq((await call('GET', base, gus)).json().older, true, 'older than the text after an edit');
eq((await call('GET', `${base}/${mine.job}`, owner)).json().older, true, 'for its maker too');
eq((await call('POST', `/api/projects/${P}/commit`, owner, { branch: 'main', message: 'A checkpoint' })).statusCode, 200, 'setup: a checkpoint');
eq((await call('GET', base, gus)).json().older, true, 'and after a checkpoint of it');
eq((await save(main)).statusCode, 200, 'setup: the edit taken back');
eq((await call('GET', base, gus)).json().older, false, 'not when the text is what it was');

// ---- one at a time
let go;
hold = new Promise((r) => { go = r; });
const one = (await call('POST', base, owner, {})).json();
eq((await call('POST', base, owner, {})).json().job, one.job, 'asking again joins the one that runs');
eq((await call('POST', `/api/projects/${P}/submission`, owner, {})).statusCode, 429, 'it takes the place of a typeset');
go(); hold = null;
while ((await call('GET', `${base}/${one.job}`, owner)).json().state === 'running') await new Promise((f) => setTimeout(f, 20));

// ---- the others wait in line
const poll = (project, job, who) => call('GET', `/api/projects/${project}/accessible/${job}`, who);
const state = async (project, job, who) => { const r = await poll(project, job, who); return r.statusCode === 404 ? 'gone' : r.json().waiting ? r.json().step : r.json().state; };
const until = async (what, fn) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await new Promise((f) => setTimeout(f, 20)); } check(false, what); };
const ANOTHER = 'Waiting for another accessible PDF on this server';
const S = (await call('POST', '/api/projects', sam, { name: 'Sam’s' })).json().id;
const S2 = (await call('POST', '/api/projects', sam, { name: 'Sam’s other' })).json().id;
const K = (await call('POST', '/api/projects', kim, { name: 'Kim’s' })).json().id;
const L = (await call('POST', '/api/projects', lee, { name: 'Lee’s' })).json().id;
const start = async (project, who) => { const r = await call('POST', `/api/projects/${project}/accessible`, who, {}); eq(r.statusCode, 202, `nobody is turned away: ${r.body}`); return r.json(); };
const leave = (project, job, who) => call('POST', `/api/projects/${project}/accessible/${job}/leave`, who);
const names = async () => (await call('GET', `/api/projects/${S}/accessible`, sam)).json();
/** Holds the compiler until `let()`. */
const held = () => { let free; hold = new Promise((r) => { free = r; }); return () => { hold = null; free(); }; };

const { compileGate } = await import('../src/ratelimit.ts');
const samId = `u:${(await call('GET', '/api/auth/me', sam)).json().user.id}`;
let free = held();
const count = asked.length;
const first = await start(P, owner);
await until('the first is with the compiler', () => asked.length > count);
const second = await start(S, sam);
eq([second.waiting, second.step, first.waiting], [true, ANOTHER, undefined], 'who comes second waits, and is told what for');
eq((await start(S, sam)).job, second.job, 'one place for one person and branch');
const refused = await call('POST', `/api/projects/${S2}/accessible`, sam, {});
eq([refused.statusCode, refused.json().error], [409, 'You already have an accessible PDF waiting in line, for another project or branch. Try again when that one has begun, or cancel it where you asked for it. If you closed that tab, wait three minutes.'], 'nor a second one for another project');
eq((await call('POST', `/api/projects/${S}/accessible`, sam, { branch: 'draft' })).statusCode, 409, 'nor for another branch');
const own = await start(P, owner);
eq(own.job, first.job, 'who has one running is given that');
const O = (await call('POST', '/api/projects', owner, { name: 'Olive’s other' })).json().id;
const beside = await start(O, owner);
eq(beside.waiting, true, 'one that runs takes no place in line: its owner may wait with another');
await leave(O, beside.job, owner);
const third = await start(K, kim);
const fourth = await start(L, lee);
eq((await call('POST', `/api/projects/${S}/submission`, sam, {})).statusCode, 202, 'whoever waits may typeset');
await call('PUT', `/api/projects/${S}/file`, sam, { branch: 'main', path: 'late.tex', content: 'x' });
eq(fs.readdirSync(path.join(process.env.DATA_DIR, 'accessible-work')), [first.job], 'and takes no room on the disk');
eq((await leave(S, second.job, owner)).statusCode, 403, 'nobody else gives up the place');
await leave(S, second.job, sam);
eq(await state(S, second.job, sam), ANOTHER, 'of two who asked for it, one still waits');
await leave(K, third.job, kim);
eq(await state(K, third.job, kim), 'gone', 'Cancel gives up the place');
const anew = await start(O, owner);
eq(anew.waiting, true, 'and who left the line may take a place again');
await leave(O, anew.job, owner);
await leave(P, first.job, owner);
eq(await state(P, first.job, owner), 'running', 'not one that has begun');
await until('Sam’s own typeset is over, or theirs would be passed', () => compileGate.tryAcquire(samId) && (compileGate.release(samId), true));
free();
await until('all are made', async () => (await state(L, fourth.job, lee)) === 'done');
eq(asked.slice(count).map((a) => a.projectDir.split('/')[1]), [first.job, second.job, fourth.job], 'in the order they were asked for, without the one that left');
check(asked[count + 1].files.includes('late.tex'), 'from the text as it is when the turn comes');
check((await names()).url, 'the PDF is there');

free = held();
const ahead = await start(P, owner);
const clock = Date.now;
Date.now = () => clock() - 181_000;
const asleep = await start(S, sam);
const awake = await start(K, kim);
const closed = await start(L, lee);
Date.now = clock;
await state(K, awake.job, kim);
const L2 = (await call('POST', '/api/projects', lee, { name: 'Lee’s other' })).json().id;
const next = await start(L2, lee);
eq([next.waiting, await state(L, closed.job, lee)], [true, 'gone'], 'the place of a closed tab does not keep its owner from a new one');
await leave(L2, next.job, lee);
free();
await until('the one still followed is made', async () => (await state(K, awake.job, kim)) === 'done');
eq([await state(P, ahead.job, owner), await state(S, asleep.job, sam)], ['done', 'gone'], 'a tab that went away gives up its place');

// each dialog gives up its own place only, and a closed tab is no longer there because another one asks
{
  const url = `/api/projects/${K}/accessible`;
  const [dead, live, late] = ['dead-tab-1', 'live-tab-1', 'late-tab-1'];
  const ask = async (asker) => (await call('POST', url, kim, { asker })).json();
  const look = (job, asker) => call('GET', `${url}/${job}${asker ? `?asker=${asker}` : ''}`, kim).then((r) => r.statusCode);
  const go = (job, asker) => call('POST', `${url}/${job}/leave`, kim, asker ? { asker } : undefined);
  const K2 = (await call('POST', '/api/projects', kim, { name: 'Kim’s other' })).json().id;
  const other = async () => (await call('POST', `/api/projects/${K2}/accessible`, kim, {}));
  const long = async (fn) => { Date.now = () => clock() - 181_000; try { return await fn(); } finally { Date.now = clock; } };
  free = held();
  const busy = await start(P, owner);

  const a = await long(() => ask(dead));
  eq((await ask(live)).job, a.job, 'setup: two dialogs, one job');
  eq(await look(a.job, live), 200, 'setup: one of them is followed');
  await go(a.job, live);
  eq(await look(a.job), 404, 'when the one that is there cancels, a closed tab keeps no place');
  const free2 = await other();
  eq(free2.statusCode, 202, 'so a paper of another project can be asked for at once');
  await call('POST', `/api/projects/${K2}/accessible/${free2.json().job}/leave`, kim);

  const b = await ask(dead);
  await ask(live);
  for (const twice of [1, 2]) { await go(b.job, live); eq(await look(b.job, late), 200, `leaving ${twice} times takes away nobody else’s place`); }
  await go(b.job, late);
  await look(b.job, live);
  await go(b.job, dead);
  eq(await look(b.job), 404, 'an answer on its way to one that left does not bring it back');

  const e = await long(() => ask(dead));
  for (let i = 0; i < 60; i++) await look(e.job, `invented-${i}`);
  const { currentAccessible } = await import('../src/accessible.ts');
  const job = currentAccessible(`u:${(await call('GET', '/api/auth/me', kim)).json().user.id}`, K, 'main');
  eq([...job.askers.keys()], [dead], 'a question about it joins nobody');
  for (let i = 0; i < 60; i++) await ask(`joined-tab-${i}`);
  eq([job.askers.size, job.askers.has(dead), job.askers.has('joined-tab-59')], [50, false, true], 'and there is an end to those who join');
  for (const name of [...job.askers.keys()]) await go(e.job, name);
  eq(await look(e.job), 404, 'setup: all have left');

  // a page from before this has no name to give
  const c = await ask(live);
  eq((await start(K, kim)).job, c.job, 'setup: an older page joins');
  await go(c.job);
  await go(c.job);
  eq(await look(c.job, live), 200, 'an older page that leaves takes away no named one');
  await go(c.job, live);
  eq(await look(c.job), 404, 'and the last one gives up the place');
  const d = await long(() => start(K, kim));
  eq(await look(d.job), 200, 'an older page that asks');
  eq((await other()).statusCode, 409, 'keeps its place');
  await go(d.job);
  free();
  await until('the one in front is made', async () => (await state(P, busy.job, owner)) === 'done');
}

free = held();
check(compileGate.tryAcquire(samId), 'setup: Sam typesets');
const heldBack = await start(S, sam);
eq(heldBack.step, 'Waiting for your other typesets', 'whose own typesets run waits for them');
const passing = await start(P, owner);
eq([passing.waiting, await state(S, heldBack.job, sam)], [undefined, ANOTHER], 'and holds up nobody');
free();
await until('the other one is made', async () => (await state(P, passing.job, owner)) === 'done');
eq(await state(S, heldBack.job, sam), 'Waiting for your other typesets', 'still in line');
compileGate.release(samId);
await until('then it is made', async () => (await state(S, heldBack.job, sam)) === 'done');
check(compileGate.tryAcquire(samId), 'and its place among the typesets is free again');
compileGate.release(samId);

// a failed one leaves nothing behind
free = held();
const fails = await start(S, sam);
const behind = await start(S2, sam);
answer = { ok: false, reason: 'failed', pdf: null, error: 'x' };
free();
await until('both have failed', async () => (await state(S2, behind.job, sam)) === 'failed');
eq(await state(S, fails.job, sam), 'failed', 'setup: both failed');
free = held();
await start(S, sam);
const freed = await start(S2, sam);
eq(freed.waiting, true, 'one that failed keeps no place');
await leave(S2, freed.job, sam);
free();

// ---- answers without a PDF
const failing = async (a, code = 200) => { answer = a; status = code; const r = await make(); status = 200; return r; };
const changed = await failing({ ok: false, reason: 'changed', pdf: null, error: 'x', report: { pages: { total: 9, equal: 7, different: [3, 4] } } });
eq([changed.status, changed.state, changed.url, changed.report.pages.different], [200, 'done', null, [3, 4]], 'pages that look different: the report, no PDF');
const broken = await failing({ ok: false, reason: 'typeset', pdf: null, error: 'x', errors: [{ type: 'warning', message: 'w' }, { type: 'error', message: 'Undefined control sequence' }] });
eq([broken.status, broken.error], [422, 'The document gives no complete PDF (Undefined control sequence). Fix that first.'], 'an error of TeX is named');
const many = await failing({ ok: false, reason: 'typeset', pdf: null, error: 'x', errors: [{ type: 'error', message: 'Undefined control sequence', file: 'chapters/one.tex', line: 4 }, { type: 'warning', message: 'w' }, { type: 'error', message: 'Missing $ inserted' }] });
eq([many.status, many.error], [422, 'The document gives no complete PDF. It has 2 errors: fix the first one (chapters/one.tex, line 4: Undefined control sequence), then try again.'], 'of several errors, how many there are and where the first is');
eq((await failing({ ok: false, reason: 'typeset', error: 'x', errors: [] })).error, 'The document gives no complete PDF. Fix that first.', 'none is made up');
const turned = await failing({ ok: false, reason: 'direction', error: 'x' });
eq([turned.status, turned.error], [422, 'The document sets text from right to left, and with pdfLaTeX that would be read backwards. Choose LuaLaTeX or XeLaTeX under Compiler in the project settings.'], 'text from right to left: which compiler helps');
const nested = await failing({ ok: false, reason: 'limit', nested: true, error: 'x' });
eq([nested.status, /too deeply/.test(nested.error), /too long/.test(nested.error)], [422, true, false], 'nested too deeply is no matter of time');
const poster = await failing({ ok: false, reason: 'limit', pages: 1 });
eq([poster.status, poster.error.split('. ')[0]], [422, 'This document takes too much memory for an accessible PDF, although it has only 1 page'], 'nor is one page too many');
const late = await failing({ ok: false, reason: 'limit' });
eq([late.status, /took too long/.test(late.error)], [422, true], 'out of time');
const large = await failing({ ok: false, reason: 'limit', pages: 1002, fit: 768 });
eq([large.status, large.error], [422, 'This document is too large for an accessible PDF: it has 1,002 pages, and about 760 like these can be done at once. Make one of each part, for example with \\includeonly.'], 'too large, with how much would do');
const busy = await failing({ ok: false, reason: 'busy', error: 'x' });
eq([busy.status, busy.error], [503, 'Another accessible PDF is being made on this server. Try again in a minute.'], 'another one is being made');
const SHORT = 'The server is short of disk space, so no accessible PDF was made. Tell whoever runs the server.';
const full = await failing({ ok: false, reason: 'disk', error: 'x' });
eq([full.status, full.error], [507, SHORT], 'a full disk is no fault to report');
const starved = await failing({ ok: false, reason: 'memory', error: 'x' });
eq([starved.status, starved.error], [503, 'The server ran out of memory, so the accessible PDF was given up. Try again when nobody else is typesetting.'], 'nor is memory that ran out');
eq((await failing({ ok: false, reason: 'memory', pages: 300, error: 'x' })).error, starved.error, 'and nobody is told that a short paper is too long');
const heavy = await failing({ ok: false, reason: 'memory', pages: 1200, error: 'x' });
eq([heavy.status, heavy.error], [503, 'The server ran out of memory, so the accessible PDF was given up. A paper of 1,200 pages needs about 1.4 GB. Try again when nobody else is typesetting, or make one part of the paper at a time with \\includeonly.'], 'a long one needs much: how much, and what to do about it');
process.env.ALDINE_ACCESSIBLE_KEEP_FREE_MB = '1000000000';
const before = asked.length;
const shut = await failing({ ok: true });
eq([shut.status, shut.error, asked.length], [507, SHORT, before], 'the space that stays free is not even taken for the copy');
delete process.env.ALDINE_ACCESSIBLE_KEEP_FREE_MB;
eq((await failing({ ok: false, reason: 'stopped' })).status, 422, 'stopped');
eq((await failing({ ok: false, reason: 'unavailable' })).status, 501, 'an image that cannot do it');
eq((await failing({}, 404)).status, 501, 'an older compiler');
eq((await call('PATCH', `/api/projects/${P}`, owner, { engine: 'lualatex' })).statusCode, 200, 'setup: LuaLaTeX');
const lua = await failing({ ok: false, reason: 'unavailable' });
eq([lua.status, lua.error], [501, 'This server cannot make accessible PDFs of papers typeset with LuaLaTeX yet.'], 'an engine it cannot do is named');
eq((await call('PATCH', `/api/projects/${P}`, owner, { engine: 'pdf' })).statusCode, 200, 'setup: pdfLaTeX again');
eq((await failing({}, 500)).status, 503, 'a compiler that fails');
eq((await failing({ ok: false, reason: 'failed', error: 'boom' })).status, 500, 'a fault of ours');
const unmarked = await failing({ ok: false, reason: 'marks', error: 'x', errors: [{ type: 'error', message: 'Package enumitem Error: Non standard \\item.', file: 'chapters/one.tex', line: 27 }] });
eq([unmarked.status, unmarked.error.split('. ')[0]], [422, 'The document typesets, but not with the marks an accessible PDF needs (one.tex, line 27: Package enumitem Error: Non standard \\item.)'], 'a second run with errors: which one, and where');
check(/please report it\. Until then, leave out the package or command it stops at, or typeset with pdfLaTeX/.test(unmarked.error), 'and what helps');
check(/^The document typesets, but not with the marks an accessible PDF needs\. /.test((await failing({ ok: false, reason: 'marks', error: 'x', errors: [] })).error), 'also when TeX named none');
long = 'answer';
eq((await failing({ ok: false, reason: 'busy', error: 'x' })).status, 503, 'after blanks an answer is read the same');
eq((await failing({ ok: false, error: 'boom' })).status, 500, 'and an error without a reason is a fault');
long = 'cut';
eq((await failing({ ok: true })).status, 503, 'a compiler that dies after its first blank');
long = 'silent';
const slow = await failing({ ok: true });
eq([slow.status, slow.error], [422, 'Making the accessible PDF took too long, so it was given up.'], 'the limit counts after the first blank too');
long = null;
eq((await failing({ ok: true, pdf: '../../../../etc/passwd' })).status, 500, 'a path out of the copy is refused');
eq((await failing({ ok: true, pdf: '.aldine-out/link.pdf' })).status, 500, 'and a link');
const report = { passed: true };
const noPage = await failing({ ok: true, pdf: '.aldine-out/main.accessible.pdf', web: null, report: { ...report, web: { error: 'limit' } } });
eq([noPage.state, !!noPage.url, noPage.web, noPage.report.webError], ['done', true, null, 'limit'], 'no web page costs no PDF');
eq((await call('GET', base, gus)).json().web, null, 'nor is one of an earlier PDF offered beside it');
for (const web of ['../../../../etc/passwd', '.aldine-out/link.pdf', '.aldine-out/main.accessible.pdf']) {
  const bad = await failing({ ok: true, pdf: '.aldine-out/main.accessible.pdf', web, report });
  eq([bad.state, !!bad.url, bad.web, bad.report.webError], ['done', true, null, 'failed'], `no web page: ${web}`);
}
check((await call('GET', base, gus)).json().url, 'a failure leaves the one made before');

// ---- what a killed server left
const works = path.join(process.env.DATA_DIR, 'accessible-work');
eq(fs.readdirSync(works), [], 'every run cleared its copy away');
const left = (name, ageMs) => { fs.mkdirSync(path.join(works, name, 'sub'), { recursive: true }); fs.writeFileSync(path.join(works, name, 'sub/main.tex'), 'x'); const t = (Date.now() - ageMs) / 1000; fs.utimesSync(path.join(works, name), t, t); };
left('young', 0); left('old', 10 * 60_000);
eq([sweepAccessibleWork({ old: true }), fs.readdirSync(works)], [1, ['young']], 'later only what no run can still need goes');
answer = { ok: true, pdf: '.aldine-out/main.accessible.pdf', report };
let release;
hold = new Promise((r) => { release = r; });
const running = (await call('POST', base, owner, { branch: 'main' })).json().job;
for (let i = 0; i < 200 && fs.readdirSync(works).length < 2; i++) await new Promise((f) => setTimeout(f, 10));
eq([sweepAccessibleWork({ old: false }), fs.readdirSync(works)], [1, [running]], 'at the start all of it, but no run of this server');
const outDir = path.join(process.env.DATA_DIR, 'projects', P, '.aldine-out');
fs.writeFileSync(path.join(outDir, `accessible-${'a'.repeat(16)}-${'b'.repeat(40)}.pdf.1.tmp`), 'half');
release(); hold = null;
while ((await call('GET', `${base}/${running}`, owner)).json().state === 'running') await new Promise((f) => setTimeout(f, 20));
eq([fs.readdirSync(works), fs.readdirSync(outDir).filter((f) => f.endsWith('.tmp'))], [[], []], 'nor does a half-written result stay');

await new Promise((r) => setTimeout(r, 1700));
eq(accessibleMemory(), { jobs: 0, liveFiles: 0 }, 'a forgotten job leaves nothing behind');
await app.close();
compiler.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('accessible PDF: ok');
process.exit(0);
