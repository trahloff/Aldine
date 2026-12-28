/**
 * A revert where someone typed on the same or the next line: the change goes,
 * the typed words stay, and where they overlap the place is left and named.
 * Through the route, with the document open and typing in it not saved yet.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { check, eq } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-revert-parts-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['AUTH_ENABLED', 'DATABASE_URL', 'REDIS_URL', 'ALDINE_PROTECTED_PROJECTS']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const gitops = await import('../src/gitops.ts');
const { REVERT_LIMITS } = await import('../src/revertWorker.ts');
const { revertTurns } = await import('../src/ratelimit.ts');
const collab = await import('../src/collab.ts');
const { registerRoutes } = await import('../src/routes.ts');
const app = (await import('fastify')).default();
await registerRoutes(app);

const PARA = 'The survey ran for two weeks. Response was low. We plan a second round.\n';
const EDITED = PARA.replace('low', 'surprisingly high');

/** A project whose files the assistant changed in the given steps (null deletes); newest commit first in `hashes`. */
async function project(files, ...steps) {
  const p = await store.createProject('Revert parts', files);
  const dir = store.branchDir(p.id, 'main');
  const at = (f) => path.join(dir, f);
  const write = (change) => { for (const [f, c] of Object.entries(change)) { if (c === null) fs.rmSync(at(f)); else { fs.mkdirSync(path.dirname(at(f)), { recursive: true }); fs.writeFileSync(at(f), c); } } };
  const hashes = [];
  for (const [i, step] of steps.entries()) { write(step); hashes.unshift((await gitops.commitAll(p.id, 'main', `Step ${i + 1}`, 'Assistant')).hash); }
  return {
    id: p.id, hashes, write,
    read: (f) => (fs.existsSync(at(f)) ? fs.readFileSync(at(f), 'utf8') : null),
    person: async (change) => { write(change); await gitops.commitAll(p.id, 'main', 'By hand', 'Ada'); },
    revert: async (opts = {}, list = hashes) => { const r = await app.inject({ method: 'POST', url: `/api/projects/${p.id}/revert`, payload: { branch: 'main', hashes: list, ...opts } }); return { status: r.statusCode, ...r.json() }; },
    head: async () => (await gitops.log(p.id, 'main'))[0].message,
  };
}

try {
  // ---- typed in an open document, not saved yet, in the paragraph the assistant changed ----
  {
    const p = await project({ 'main.tex': PARA }, { 'main.tex': EDITED });
    const conn = await collab.hocuspocus.openDirectConnection(collab.docName(p.id, 'main', 'main.tex'), {});
    const text = collab.hocuspocus.documents.get(collab.docName(p.id, 'main', 'main.tex')).getText('content');
    text.insert(text.toString().indexOf('.\n') + 1, ' Mine.');
    const r = await p.revert();
    eq([r.status, r.ok, r.left], [200, true, undefined], 'the change goes although the paragraph was typed in');
    const want = PARA.replace('round.', 'round. Mine.');
    eq(text.toString(), want, 'the open document has the old words and the typed ones');
    eq(p.read('main.tex'), want, 'and so has the file');
    eq((await gitops.uncommittedPaths(p.id, 'main')), [], 'nothing is left uncommitted');
    text.insert(0, 'More. ');
    const back = await p.revert({}, [r.hash]);
    eq([back.status, text.toString()], [200, `More. ${EDITED.replace('round.', 'round. Mine.')}`], 'undoing the revert brings the change back beside newer typing');
    await conn.disconnect();
  }

  // ---- one of two places overlaps, another file is untouched ----
  {
    const p = await project({ 'main.tex': `Intro.\n\n${PARA}\nHeat rises in summer.\n`, 'other.tex': 'Old.\n' },
      { 'main.tex': `Intro.\n\n${EDITED}\nHeat climbs in summer.\n`, 'other.tex': 'New.\n' });
    const now = `Intro.\n\n${EDITED.replace('surprisingly high', 'surprisingly very high')}\nHeat climbs in summer. True.\n`;
    await p.person({ 'main.tex': now });
    let r = await p.revert();
    eq(r.status, 409, 'a caller that does not ask for a part of it gets the refusal it always got');
    check(r.error.startsWith(`Could not revert "Step 1" (${p.hashes[0].slice(0, 7)}) — later edits overlap it.`), `with the same message: ${r.error}`);
    eq([p.read('main.tex'), p.read('other.tex'), await p.head()], [now, 'New.\n', 'By hand'], 'and nothing changed');
    const place = { file: 'main.tex', line: 3, text: 'surprisingly very high', back: 'low', why: 'edited' };
    eq(r.left, [place], 'the refusal names the place');
    r = await p.revert({ partial: true });
    eq([r.status, r.ok, r.left], [200, true, [place]], 'asked for, the rest is taken back and the place named');
    eq(p.read('main.tex'), now.replace('climbs', 'rises'), 'the overlapping passage stays, the other one goes');
    eq(p.read('other.tex'), 'Old.\n', 'and so does the other file');
    r = await p.revert({ partial: true }, [r.hash]);
    eq([r.status, p.read('main.tex'), p.read('other.tex')], [200, now, 'New.\n'], 'the undo brings back what was taken');
  }

  // ---- everything overlaps ----
  {
    const p = await project({ 'main.tex': 'Low.\n' }, { 'main.tex': 'High.\n' });
    await p.person({ 'main.tex': 'Higher.\n' });
    const r = await p.revert({ partial: true });
    eq([r.status, r.left?.length, p.read('main.tex'), await p.head()], [409, 1, 'Higher.\n', 'By hand'], 'with nothing to take back it is a refusal, and no commit');
  }

  // ---- two commits, newest first, on one passage and beside it ----
  {
    const p = await project({ 'main.tex': 'One. Two.\n' }, { 'main.tex': 'One. Added here. Two.\n' }, { 'main.tex': 'One. Added there. Two.\n' });
    await p.person({ 'main.tex': 'One. Added there. Two. Mine.\n' });
    const r = await p.revert();
    eq([r.status, p.read('main.tex')], [200, 'One. Two. Mine.\n'], 'a stack of changes goes from under a typed word');
  }

  // ---- half a pair of braces is never undone alone ----
  {
    const p = await project({ 'main.tex': 'We saw a long and very clear signal here.\n' }, { 'main.tex': 'We saw \\textbf{a long and very clear signal} here.\n' });
    await p.person({ 'main.tex': 'We saw \\textit{a long and very clear signal} here.\n' });
    const r = await p.revert({ partial: true });
    eq([r.status, p.read('main.tex')], [409, 'We saw \\textit{a long and very clear signal} here.\n'], 'the closing brace stays with the command');
  }

  // ---- structures: whole or not at all, and still a document ----
  const tex = (body, head = '') => `\\documentclass{article}\n${head}\\begin{document}\n${body}\n\\end{document}\n`;
  const pdflatex = spawnSync('pdflatex', ['--version']).status === 0;
  const compiles = (text, what) => {
    if (!pdflatex) return;
    const dir = fs.mkdtempSync(path.join(tmp, 'tex-'));
    fs.writeFileSync(path.join(dir, 'main.tex'), text);
    const r = spawnSync('pdflatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], { cwd: dir, encoding: 'utf8' });
    check(r.status === 0, `${what} compiles: ${r.stdout?.slice(-600)}`);
  };
  /** Refused with nothing changed and the place named; asked for in part, `rest` is what the file says. */
  const stays = async (what, before, after, now, { rest = now, why, places = 1 } = {}) => {
    const p = await project({ 'main.tex': before }, { 'main.tex': after });
    await p.person({ 'main.tex': now });
    const r = await p.revert();
    eq([r.status, p.read('main.tex'), await p.head()], [409, now, 'By hand'], `${what}: refused, nothing changed`);
    eq(r.left.length, places, `${what}: every place is named: ${JSON.stringify(r.left)}`);
    if (why) eq(r.left.map((l) => l.why), why, `${what}: and why`);
    const q = await p.revert({ partial: true });
    eq([q.status, p.read('main.tex')], [rest === now ? 409 : 200, rest], `${what}: the rest`);
    compiles(p.read('main.tex'), what);
  };
  const TWO = 'A & 1 \\\\\nB & 2 \\\\\n', THREE = 'A & 1 & 10 \\\\\nB & 2 & 20 \\\\\n';
  const tabular = (cols, rows) => tex(`Intro.\n\n\\begin{tabular}{${cols}}\n${rows}\\end{tabular}\n\nHeat rises in summer.`);
  await stays('a row in a table that got a column', tabular('ll', TWO), tabular('lll', THREE), tabular('lll', `${THREE}C & 3 & 30 \\\\\n`));
  await stays('one new cell changed', tabular('ll', TWO), tabular('lll', THREE).replace('rises', 'climbs'), tabular('lll', THREE.replace('20', '25')).replace('rises', 'climbs'), { rest: tabular('lll', THREE.replace('20', '25')) });
  const items = (list) => tex(`\\begin{itemize}\n${list.map((i) => `\\item ${i}\n`).join('')}\\end{itemize}`);
  await stays('an item at the end of a new list', tex('Cold samples.\nWarm samples.'), items(['Cold samples.', 'Warm samples.']), items(['Cold samples.', 'Warm samples.', 'Mine.']));
  await stays('an item in the middle of a new list', tex('Cold samples.\nWarm samples.'), items(['Cold samples.', 'Warm samples.']), items(['Cold samples.', 'Mine.', 'Warm samples.']));
  const AMS = '\\usepackage{amsmath}\n', align = (more = '') => tex(`\\begin{align}\nx &= 1${more}\n\\end{align}`, AMS);
  await stays('a line in a formula that became an align', tex('\\begin{equation}\nx = 1\n\\end{equation}', AMS), align(), align(' \\\\\ny &= 2'));
  await stays('a comment someone went on with', tex('We ran it twice.\nThen we stopped.'), tex('We ran it twice. % check\nThen we stopped.'), tex('We ran it twice. % check with Ada, reviewer 2 is wrong\nThen we stopped.'));
  await stays('a comment line someone went on with', tex('We ran it twice.\nThen we stopped.'), tex('We ran it twice.\n% check\nThen we stopped.'), tex('We ran it twice.\n% check with Ada, reviewer 2 is wrong\nThen we stopped.'));
  await stays('a percent sign on an added number', tex('It grew last year.'), tex('It grew by 5 last year.'), tex('It grew by 5\\% last year.'));
  await stays('a percent sign on an added cell', tabular('l', 'A \\\\\n'), tabular('ll', 'A & 2 \\\\\n'), tabular('ll', 'A & 2\\% \\\\\n'));
  await stays('a skip on an added line break', tex('One line here\nand another.'), tex('One line here \\\\\nand another.'), tex('One line here \\\\[2pt]\nand another.'));
  await stays('new signs around a formula', tex('Before.\n\n$$ x = 1 $$\n\nAfter.'), tex('Before.\n\n\\[ x = 1 \\]\n\nAfter.'), tex('Before.\n\n\\[ y = 1 \\]\n\nAfter.'));

  // ---- moved words, however few ----
  await stays('a year moved to the end of its sentence', tex('In 2020, we measured the depth at every site.'), tex('We measured the depth at every site in 2020.'), tex('Later we measured the depth at every site in 2020.'), { places: 2 });
  {
    const middle = 'The first survey ran for two weeks. It reached nine stations along the coast.\n\nWind kept the crew ashore on three days.';
    const short = 'Four boats were used.', long = 'A second survey followed in spring, with more people, better weather and a longer list of stations than before.';
    const after = tex(`${middle}\n\n${long}\n\n${short}\n\nEnd.`);
    const p = await project({ 'main.tex': tex(`${short}\n\n${middle}\n\nEnd.`) }, { 'main.tex': after });
    await p.person({ 'main.tex': after.replace('better', 'much better') });
    const r = await p.revert({ partial: true });
    eq(p.read('main.tex').split(short).length, 2, `a short paragraph moved below a new one stands once: ${r.status} ${p.read('main.tex')}`);
  }

  await stays('a "not" that moved', tex('Not every sample that we took from the river that year was clean.'), tex('Every sample that we took from the river that year was not clean.'), tex('Almost every sample that we took from the river that year was not clean.'), { places: 2 });
  await stays('an "only" that moved', tex('Only the boats that left the harbour before noon reached the outer stations.'), tex('The boats that left the harbour before noon reached only the outer stations.'), tex('Two of the boats that left the harbour before noon reached only the outer stations.'), { places: 2 });

  // ---- passages somebody moved, took out or wrote again since ----
  {
    const [A, B, C, D] = ['The first survey ran for two weeks.', 'Wind kept the crew ashore on three days.', 'A second survey is planned for spring.', 'It reached nine stations.'];
    const B2 = B.replace('three', 'four');
    await stays('a sentence both moved', tex(`${B} ${A} ${D}\n\n${C}`), tex(`${A} ${D} ${B}\n\n${C}`), tex(`${A} ${D}\n\n${C} ${B2}`), { places: 2, why: ['not-back', 'moved'] });
    await stays('a moved sentence someone took out', tex(`${B} ${A} ${D}\n\n${C}`), tex(`${A} ${D} ${B}\n\n${C}`), tex(`${A} ${D}\n\n${C}`), { why: ['not-back'] });
    await stays('a deleted sentence someone wrote again', tex(`${A} ${B} ${D}\n${C}`), tex(`${A} ${D}\n${C}`), tex(`${A} ${D}\n${C} ${B2}`), { why: ['not-back'] });
    const section = (title) => `\\section{${title}}\\label{sec:t}`;
    const [x, y, z] = ['First text here.', 'Middle text here.', 'Last text here.'];
    const more = 'More text here.\n\nStill more here.\n\nAnd a bit more.';
    await stays('a labelled heading both moved', tex(`${section('Tides')}\n${x}\n\n${more}\n\n${y}\n\n${more}\n\n${z}`), tex(`${x}\n\n${more}\n\n${section('Tides')}\n\n${y}\n\n${more}\n\n${z}`), tex(`${x} Mine.\n\n${more}\n\n${y}\n\n${more}\n\n${section('Spring tides')}\n\n${z}`), { places: 2 });
    await stays('a deleted heading someone wrote again', tex(`${section('Tides')}\n${x}\n\n${y}\n\n${z}`), tex(`${x}\n\n${y}\n\n${z}`), tex(`${x} Mine.\n\n${y}\n\n${section('Spring tides')}\n\n${z}`), { why: ['not-back'] });
    const t = (n) => `\\begin{tabular}{ll}\nDepth & ${n} \\\\\nWidth & 22 \\\\\n\\end{tabular}`;
    await stays('an added table someone moved', tex(`${x}\n\n${y}\n\n${more}\n\n${z}`), tex(`${x}\n${t(11)}\n\n${y}\n\n${more}\n\n${z}`), tex(`${x} Mine.\n\n${y}\n\n${more}\n\n${t(12)}\n\n${z}`), { why: ['moved'] });
    const p = await project({ 'main.tex': `${x}\n\n${y}\n`, 'other.tex': `${z}\n` }, { 'main.tex': `${x}\n${t(11)}\n\n${y}\n` });
    await p.person({ 'main.tex': `${x} Mine.\n\n${y}\n`, 'other.tex': `${z}\n\n${t(12)}\n` });
    const r = await p.revert();
    eq([r.status, r.left?.map((l) => [l.file, l.why])], [409, [['other.tex', 'moved']]], 'also when it is in another file now');
  }
  {
    const p = await project({ 'main.tex': 'It was low there and dry.\n' }, { 'main.tex': 'It was high there and dry.\n' });
    await p.person({ 'main.tex': 'It was high there and $x$ dry.\n' });
    eq((await p.revert()).left.map((l) => [l.text, l.why]), [['high', 'near']], 'an edit elsewhere in the paragraph is told from one on the words');
  }

  // ---- names that came and went between the commits ----
  {
    const eqn = (label) => `\\begin{equation}${label && `\\label{${label}}`}\nx = 1\n\\end{equation}\n`;
    const p = await project({ 'main.tex': tex(`${eqn('')}\nEnd.`) }, { 'main.tex': tex(`${eqn('eq:a')}\nEnd.`) });
    await p.person({ 'main.tex': tex(`${eqn('eq:a')}\nEnd.\n\nSee \\ref{eq:a}.`) });
    p.write({ 'main.tex': tex(`${eqn('eq:b')}\nEnd.\n\nSee \\ref{eq:b}.`) });
    const second = (await gitops.commitAll(p.id, 'main', 'Rename', 'Assistant')).hash;
    // so that git alone cannot
    await p.person({ 'main.tex': tex(`${eqn('eq:b')}\nEnd.\n\nSee \\ref{eq:b}. Mine.`) });
    const r = await p.revert({ partial: true }, [second, ...p.hashes]);
    const text = p.read('main.tex'), [, used] = /\\ref\{(.*?)\}/.exec(text);
    check(text.includes(`\\label{${used}}`), `a label someone refers to stays, whatever it was called: ${JSON.stringify(r)} ${text}`);
  }

  // ---- what people wrote between two of the commits ----
  {
    const [one, two, three] = ['The mast was raised in autumn by a team of nine.', 'Each blade weighs more than a loaded truck.', 'Local farmers were asked about the noise at night.'];
    const note = 'Our own field notes show heavy icing on two blades.', text = (...paras) => tex(paras.join('\n\n'));
    const steps = async (then, last) => {
      const p = await project({ 'main.tex': text(one, two, three) }, { 'main.tex': text(one.replace('raised', 'put up'), two, three) });
      await p.person({ 'main.tex': text(one.replace('raised', 'put up'), `${two} ${note}`, three) });
      p.write({ 'main.tex': text(one.replace('raised', 'put up'), then, three) });
      const second = (await gitops.commitAll(p.id, 'main', 'Second', 'Assistant')).hash;
      await p.person({ 'main.tex': text(one.replace('raised', 'quickly put up').replace('autumn', 'late autumn'), last ?? then, three) });
      return { p, r: await p.revert({ partial: true }, [second, ...p.hashes]) };
    };
    const whole = text(one.replace('raised', 'quickly raised').replace('autumn', 'late autumn'), `${two} ${note}`, three);
    const cut = await steps(two);
    eq([cut.r.status, cut.r.left, cut.p.read('main.tex')], [200, undefined, whole], 'a sentence someone wrote and the assistant deleted comes back');
    const changed = await steps(`${two} ${note.replace('heavy icing', 'much ice')}`);
    eq([changed.r.status, changed.r.left, changed.p.read('main.tex')], [200, undefined, whole], 'and so does one the assistant rewrote');
    const again = await steps(two, `${two} ${note.replace('two', 'three')}`);
    eq([again.r.left?.map((l) => l.why), again.p.read('main.tex').split('Our own field notes').length], [['edited'], 2], 'unless they wrote it again: then theirs stays, and the list says so');
  }

  // ---- terms a paper repeats ----
  {
    const seen = 'Crews had walked the site before.';
    for (const [was, is, typed] of [
      ['The blades are made of glass fibre and wood.', 'The blades are made of composite material and wood.', 'They had seen glass fibre dust.'],
      ['The tower is 90 m high.', 'The tower is 95 metres tall.', 'A chimney 90 m high stands near.'],
    ]) {
      const p = await project({ 'main.tex': tex(`${was}\n${seen}`) }, { 'main.tex': tex(`${is}\n${seen}`) });
      await p.person({ 'main.tex': tex(`${is}\n${seen} ${typed}`) });
      const r = await p.revert();
      eq([r.status, r.left, p.read('main.tex')], [200, undefined, tex(`${was}\n${seen} ${typed}`)], `that someone uses it elsewhere keeps nothing back: ${typed}`);
    }
  }

  // ---- a short paragraph moved twice ----
  {
    const long = ['The first survey ran for two weeks.', 'Wind kept the crew ashore.', 'A second survey is planned.', 'Ships will not be needed.', 'It reached nine stations.'];
    for (const [to, why] of [[1, 'near'], [2, 'moved']]) {
      const at = (i, text, last = long[4]) => tex([...long.slice(0, i), text, ...long.slice(i, 4), last].join('\n\n'));
      const p = await project({ 'main.tex': at(0, 'It works.') }, { 'main.tex': at(to, 'It works.', long[4].replace('nine', 'ten')) });
      await p.person({ 'main.tex': at(3, 'It works well.', long[4].replace('nine', 'ten').replace('.', ' in May.')) });
      const r = await p.revert({ partial: true });
      eq([r.status, p.read('main.tex')], [200, at(3, 'It works well.', long[4].replace('.', ' in May.'))], 'it stays where they put it');
      check(r.left?.some((l) => l.why === why), `and the list says so: ${JSON.stringify(r.left)}`);
    }
  }

  // ---- what stands again, and what only looks like it ----
  {
    const seen = 'Crews had walked the site before.';
    const run = async (before, after, now) => {
      const p = await project({ 'main.tex': tex(before) }, { 'main.tex': tex(after) });
      await p.person({ 'main.tex': tex(now) });
      const r = await p.revert({ partial: true });
      return { status: r.status, left: r.left?.map((l) => [l.text, l.why]), text: p.read('main.tex'), now: tex(now) };
    };
    const [first, second] = ['The first sample was heated to 40 degrees.', 'The second sample was heated to 60 degrees.'];
    let r = await run(`${first}\n${seen}`, seen, `${seen} ${second}`);
    eq([r.status, r.left, r.text], [200, undefined, tex(`${first}\n${seen} ${second}`)], 'a sentence about another sample keeps the first one from nothing');
    r = await run(`${first}\n${seen}`, seen, `${seen} ${first.replace('heated', 'slowly heated')}`);
    eq([r.status, r.left, r.text], [409, [['', 'not-back']], r.now], 'the same one, slightly edited, does');
    const rain = 'The mast was raised in autumn.', wet = rain.replace('autumn', 'autumn despite heavy rain');
    r = await run(`${rain}\n${seen}`, `${wet}\n${seen.replace('walked', 'seen')}`, `${rain}\n${seen.replace('walked', 'seen').replace('before', 'before despite heavy rain')}`);
    eq([r.status, r.left?.some(([text, why]) => why === 'moved' && text.includes('despite heavy rain'))], [200, true], `a short phrase someone moved is named: ${JSON.stringify(r)}`);
    r = await run(`${rain}\n${seen}`, `${wet}\n${seen.replace('walked', 'seen')}`, `${rain}\n${seen.replace('walked', 'seen')} It was dry.`);
    eq([r.status, r.left, r.text], [200, undefined, tex(`${rain}\n${seen} It was dry.`)], 'one someone took out is not');
    r = await run(`The pump failed. ${rain}\n${seen}`, `${wet}\n${seen}`, `${wet}\n${seen} The pump failed.`);
    eq([r.text.split('The pump failed.').length, r.left?.map(([, why]) => why)], [2, ['not-back']], `a very short sentence someone wrote again stands once: ${JSON.stringify(r)}`);
    r = await run(`Depth rises (see Fig. 3). ${rain}\n${seen}`, `${rain}\n${seen}`, `${rain}\n${seen} It fell later (see Fig. 5).`);
    eq([r.status, r.left], [200, undefined], 'an abbreviation does not end a sentence');
  }

  // ---- a deleted file that is not put back, and text that goes on ----
  {
    const text = 'The marmots of the northern valley sleep through the whole winter.';
    const p = await project({ 'main.tex': PARA, 'notes.tex': `${text}\n` }, { 'main.tex': EDITED, 'notes.tex': null });
    await p.person({ 'main.tex': EDITED.replace('round.', `round. ${text}`) });
    const r = await p.revert({ partial: true });
    eq([r.status, r.left?.map((l) => [l.file, l.why, l.missing]), p.read('notes.tex')], [200, [['notes.tex', 'not-back', true]], null], `the place says that there is no such file: ${JSON.stringify(r)}`);
    const q = await project({ 'main.tex': 'Low.\n\nMore of it.\n' }, { 'main.tex': 'High.\n' });
    await q.person({ 'main.tex': 'Higher.\nAnd on.\n' });
    const l = (await q.revert()).left;
    check(l?.some((x) => x.back === 'Low.' && x.cut?.back), `a text shown in part says so: ${JSON.stringify(l)}`);
  }

  // ---- one comparison at a time ----
  {
    const make = async () => { const p = await project({ 'main.tex': PARA }, { 'main.tex': EDITED }); await p.person({ 'main.tex': EDITED.replace('round.', 'round. Mine.') }); return p; };
    const clean = await project({ 'main.tex': PARA }, { 'main.tex': EDITED });
    /** Once so many wait for a turn, however long a busy machine takes to get there. */
    const queued = async (n) => { for (let i = 0; revertTurns.waiting.length !== n; i++) { check(i < 1200, `${n} waiting, not ${revertTurns.waiting.length}`); await new Promise((r) => setTimeout(r, 50)); } };
    let done;
    const held = revertTurns.run('someone', () => new Promise((r) => { done = r; }));
    eq((await clean.revert()).status, 200, 'what git can take back alone waits for nobody');
    const [a, b] = [await make(), await make()];
    const first = a.revert();
    await queued(1);
    const second = await b.revert();
    eq([second.status, await b.head()], [429, 'By hand'], 'a second one of the same person is refused');
    check(second.error.startsWith('Could not revert yet — another revert from your network address is'), `that says why: ${second.error}`);
    b.write({ 'main.tex': EDITED.replace('round.', 'round. Mine, too.') });
    eq((await Promise.race([gitops.commitAll(b.id, 'main', 'Go on', 'Ada'), new Promise((r) => setTimeout(r, 5000))]))?.hash?.length > 0, true, 'the project is not locked meanwhile');
    done();
    await held;
    eq((await first).status, 200, 'the first had its turn');
    const { NoTurnError } = await import('../src/ratelimit.ts');
    const hers = revertTurns.run('u:ada', () => new Promise((r) => { done = r; }));
    const refused = await gitops.revertCommits(b.id, 'main', b.hashes, 'Back', 'Ada', { client: 'u:ada' }).catch((e) => e);
    check(refused.message.includes('another revert of yours'), `someone signed in is told it is theirs: ${refused.message}`);
    // someone who leaves while waiting
    await app.listen({ port: 0, host: '127.0.0.1' });
    const c = await make(), leave = new AbortController();
    const url = `http://127.0.0.1:${app.server.address().port}/api/projects/${c.id}/revert`, body = JSON.stringify({ branch: 'main', hashes: c.hashes });
    const asked = fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: leave.signal }).catch((e) => e.name);
    await queued(1);
    const other = ['x', 'y'].map((k) => revertTurns.run(k, async () => {}).catch((e) => e));
    check(await other[1] instanceof NoTurnError, 'they had a place');
    leave.abort();
    eq(await asked, 'AbortError', 'they leave');
    await queued(1);
    const third = revertTurns.run('z', async () => 'ran').catch((e) => e);
    done();
    eq([await hers, await third], [undefined, 'ran'], 'their place is free');
    await other[0];
    await new Promise((r) => setTimeout(r, 1000));
    eq(await c.head(), 'By hand', 'and their revert is not carried out');
    // another two wait, a third is told
    const ran = [];
    const hold = revertTurns.run('a', () => new Promise((r) => { done = r; }));
    const waits = ['b', 'c'].map((k) => revertTurns.run(k, async () => { ran.push(k); }));
    const full = await b.revert();
    eq(full.status, 429, 'with the queue full nobody else gets in');
    check(full.error.startsWith('Could not revert yet — the server is busy'), `that says why: ${full.error}`);
    done();
    await Promise.all([hold, ...waits]);
    eq(ran, ['b', 'c'], 'those who wait go in turn');
    eq((await b.revert()).status, 200, 'and then it is free again');
  }

  // ---- too much to compare ----
  {
    const p = await project({ 'main.tex': PARA }, { 'main.tex': EDITED });
    await p.person({ 'main.tex': EDITED.replace('round.', 'round. Mine.') });
    const { ms } = REVERT_LIMITS;
    REVERT_LIMITS.ms = 0;
    const r = await p.revert({ partial: true });
    REVERT_LIMITS.ms = ms;
    eq([r.status, r.left, await p.head()], [409, undefined, 'By hand'], 'past the time limit it is a refusal');
    check(r.error.includes('later edits overlap it, and comparing them took too long. Undo them by hand'), `that says why: ${r.error}`);
  }

  // ---- what the person uses now stays defined ----
  {
    const eqn = (label, text) => tex(`\\begin{equation}\\label{${label}}\nx = 1\n\\end{equation}\n\nSee \\ref{${label}} for it. ${text}`);
    await stays('a renamed label someone refers to', eqn('eq:a', 'It was low.'), eqn('eq:first', 'It was high.'), eqn('eq:first', 'It was high. Compare \\ref{eq:first}, too.'), { places: 3 });
    const macro = tex('Depth is given in \\unitm{}. Low.', '\\newcommand{\\unitm}{m}\n');
    const now = macro.replace('\n\\end{document}', '\n\nWidth is in \\unitm{} as well.\n\\end{document}');
    const p = await project({ 'main.tex': tex('Depth is given in metres. Low.') }, { 'main.tex': macro });
    await p.person({ 'main.tex': now });
    const r = await p.revert();
    eq([r.status, r.left.map((l) => l.why), p.read('main.tex')], [409, ['needed'], now], 'a macro someone uses stays, and the list says so');
    eq([(await p.revert({ partial: true })).status, p.read('main.tex')], [200, now.replace('given in \\unitm{}', 'given in metres')], 'while its other use goes');
    compiles(p.read('main.tex'), 'a macro that stays');
  }
  {
    const ruled = (rows) => `\\begin{tabular}{l}\n\\toprule\n${rows}\\bottomrule\n\\end{tabular}`;
    const table = (rows) => tex(`Intro.\n\n${ruled(rows)}\n\nNothing else here.\n\nHeat climbs.`, '\\usepackage{booktabs}\n');
    await stays('a package that a table someone edited needs', tex('Intro.\n\nNothing else here.\n\nHeat rises.'), table('A \\\\\n'), table('A \\\\\nMine \\\\\n'), { why: ['needed', 'edited'], places: 2, rest: table('A \\\\\nMine \\\\\n').replace('climbs', 'rises') });
    const p = await project({ 'main.tex': 'Intro. Low.\n' }, { 'main.tex': 'Intro. High.\n', 'plot.txt': 'data\n', 'part.tex': 'More.\n' });
    await p.person({ 'main.tex': 'Intro. High. Mine.\n\n\\input{part}\n' });
    const r = await p.revert({ partial: true });
    eq([r.left.map((l) => [l.file, l.why]), p.read('main.tex'), p.read('plot.txt')], [[['part.tex', 'needed']], 'Intro. Low. Mine.\n\n\\input{part}\n', null], 'an added file someone loads now stays');
  }
  {
    const cites = 'Shown before.\n';
    const p = await project({ 'main.tex': cites, 'refs.bib': '@book{old,\n title={Old}}\n' }, { 'main.tex': 'Shown before \\cite{new}.\n', 'refs.bib': '@book{old,\n title={Old}}\n\n@book{new,\n title={New}}\n' });
    await p.person({ 'main.tex': 'Shown before \\cite{new}.\nAnd again \\cite{new}.\n' });
    const r = await p.revert({ partial: true });
    check(p.read('refs.bib').includes('@book{new'), `a reference someone cites stays in the bibliography: ${JSON.stringify(r)}`);
  }

  // ---- a moved paragraph is neither doubled nor lost ----
  {
    const moved = 'This paragraph was moved to another chapter.\n';
    const p = await project({ 'a.tex': `Start.\n\n${moved}\nEnd.\n`, 'b.tex': 'Top.\n\nBottom.\n', 'c.tex': 'x\n' }, { 'a.tex': 'Start.\n\nEnd.\n', 'b.tex': `Top.\n\n${moved}\nBottom.\n`, 'c.tex': 'y\n' });
    await p.person({ 'b.tex': `Top.\n\n${moved.replace('another', 'the third')}\nBottom.\n` });
    const r = await p.revert({ partial: true });
    eq([r.status, p.read('a.tex'), p.read('c.tex')], [200, 'Start.\n\nEnd.\n', 'x\n'], 'edited at its new place, it does not come back at the old one as well');
    const q = await project({ 'a.tex': `Start.\n\n${moved}\nEnd.\n`, 'b.tex': 'Top.\n\nBottom.\n', 'c.tex': 'x\n' }, { 'a.tex': 'Start.\n\nEnd.\n', 'b.tex': `Top.\n\n${moved}\nBottom.\n`, 'c.tex': 'y\n' });
    await q.person({ 'a.tex': 'Start.\n\nMine instead.\n\nEnd.\n' });
    const s = await q.revert({ partial: true });
    eq([s.status, q.read('c.tex')], [200, 'x\n'], 'the rest goes');
    check(`${q.read('a.tex')}${q.read('b.tex')}`.split(moved.trim()).length === 2, `when its old place is taken it stays at the new one: ${q.read('a.tex')} / ${q.read('b.tex')}`);
  }

  // ---- files the assistant added, renamed or deleted ----
  {
    const p = await project({ 'main.tex': 'A.\n\nB.\n' }, { 'main.tex': 'A.\n\n\\input{part}\n\nB.\n', 'part.tex': 'First draft.\n', 'notes.tex': 'N.\n' }, { 'part.tex': 'First draft, refined.\n' });
    await p.person({ 'part.tex': 'First draft, refined.\nMine.\n' });
    const r = await p.revert({ partial: true });
    eq([r.status, p.read('part.tex'), p.read('notes.tex')], [200, 'First draft, refined.\nMine.\n', null], 'an added file someone wrote in stays whole, an untouched one goes');
    eq(p.read('main.tex'), 'A.\n\n\\input{part}\n\nB.\n', 'and the line that loads it stays');
    eq(r.left.map((l) => [l.file, l.why]), [['main.tex', 'together'], ['part.tex', 'file-changed']], 'both are named');
  }
  {
    const body = Array.from({ length: 12 }, (_, i) => `Sentence number ${i} of the text.\n`).join('');
    const p = await project({ 'old.tex': body, 'main.tex': PARA, 'gone.tex': 'G.\n' }, { 'old.tex': null, 'new.tex': body.replace('number 3', 'nr 3'), 'main.tex': EDITED, 'gone.tex': null });
    await p.person({ 'new.tex': body.replace('number 3 of the', 'nr 3 of my'), 'main.tex': `${EDITED}Mine.\n` });
    const r = await p.revert();
    eq([r.status, p.read('new.tex'), p.read('old.tex'), p.read('gone.tex'), p.read('main.tex')], [200, null, body.replace('3 of the', '3 of my'), 'G.\n', `${PARA}Mine.\n`], 'a rename is undone with what was typed in the file since, and a deleted file is back');
  }
  {
    const p = await project({ 'main.tex': PARA, 'x.tex': 'Old tide.\n' }, { 'main.tex': EDITED, 'x.tex': 'New tide.\n' });
    await p.person({ 'main.tex': null, 'x.tex': 'New tide. Mine.\n' });
    const r = await p.revert({ partial: true });
    eq([r.status, p.read('main.tex'), p.read('x.tex'), r.left.map((l) => [l.file, l.why])], [200, null, 'Old tide. Mine.\n', [['main.tex', 'file-gone']]], 'a file deleted since stays deleted and is named');
  }

  // ---- images are taken back whole or not at all ----
  {
    const png = (n) => Buffer.from([0x89, 0x50, 0, n, 0xff]);
    const p = await project({ 'main.tex': PARA, 'a.png': png(1), 'b.png': png(1) }, { 'main.tex': EDITED, 'a.png': png(2), 'b.png': png(2) });
    await p.person({ 'main.tex': `${EDITED}Mine.\n`, 'b.png': png(3) });
    const r = await p.revert({ partial: true });
    const bytes = (f) => [...fs.readFileSync(path.join(store.branchDir(p.id, 'main'), f))];
    eq([r.left.map((l) => l.file), bytes('a.png'), bytes('b.png')], [['b.png'], [...png(1)], [...png(3)]], 'an image replaced since stays, byte for byte');
  }
} finally {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log('revert-parts: all assertions passed');
process.exit(0);
