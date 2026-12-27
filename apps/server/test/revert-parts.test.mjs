/**
 * A revert where someone typed on the same or the next line: the change goes,
 * the typed words stay, and where they overlap the place is left and named.
 * Through the route, with the document open and typing in it not saved yet.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
    const p = await project({ 'main.tex': PARA, 'x.tex': 'X.\n' }, { 'main.tex': EDITED, 'x.tex': 'Y.\n' });
    await p.person({ 'main.tex': null, 'x.tex': 'Y. Mine.\n' });
    const r = await p.revert({ partial: true });
    eq([r.status, p.read('main.tex'), p.read('x.tex'), r.left.map((l) => [l.file, l.why])], [200, null, 'X. Mine.\n', [['main.tex', 'file-gone']]], 'a file deleted since stays deleted and is named');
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
