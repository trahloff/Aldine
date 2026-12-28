/**
 * A deletion whose undo would lack text: the latest edits could not be
 * committed first, or not even stored. Who asked for an undo is asked before
 * anything goes; everyone else is told in the answer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { check, eq } from './assert.mjs';
const { START, app, finish, heal, part, project, refuse, tab, type, until } = await import('./disk-full-tabs.mjs');

const del = async (p, f, q = '') => {
  const r = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}/file?branch=main&path=${f}${q}` });
  return { status: r.statusCode, ...r.json() };
};
const log = (p) => execFileSync('git', ['log', '--format=%s'], { cwd: p.dir, encoding: 'utf8' }).trim().split('\n');
/** git takes no commit while another process holds the index. */
const lockGit = (p) => { const f = path.join(p.dir, '.git/index.lock'); fs.writeFileSync(f, ''); return () => fs.rmSync(f); };

await part('the latest edits cannot be committed', async () => {
  const p = await project({ 'main.tex': START, 'sub/a.tex': START }, 'sub/a.tex');
  const t = await tab(p);
  await type(t, 'LATEST ');
  const unlock = lockGit(p);
  for (const [f, q] of [['sub/a.tex', '&undoable=1'], ['sub', '&undoable=saved']]) {
    const r = await del(p, f, q);
    eq([r.status, r.code, r.reason], [409, 'no-undo', 'disk'], `${f}: asked first`);
    eq(p.disk(), `LATEST ${START}`, 'the file is there, with the latest text');
  }
  eq(log(p), ['Initial commit'], 'and nothing was committed');
  check(t.provider.synced && p.loaded(), 'the tab was never cut off');
  await type(t, 'MORE ');
  await until('typing to go on', () => p.disk() === `MORE LATEST ${START}`);
  const r = await del(p, 'sub/a.tex');
  eq([r.status, r.ok, r.reason], [200, true, 'disk'], 'without the question it goes, and the answer says what is lacking');
  eq(r.warning, 'The latest edits to sub/a.tex could not be saved to the project history before it was deleted. The history may have an earlier version.', 'in words');
  check(!fs.existsSync(p.file), 'it is gone');
  unlock();
});

await part('the latest edits cannot be stored', async () => {
  for (const manual of [false, true]) {
    const p = await project({ 'main.tex': START, 'b.tex': START, 'c.tex': 'c\n' }, 'b.tex');
    if (manual) await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { manualCommits: true } });
    const t = await tab(p);
    refuse('ENOSPC', 'ENOSPC');
    await type(t, 'LOST ');
    const other = await del(p, 'c.tex');
    eq([other.status, 'reason' in other, 'warning' in other], [200, false, false], 'a file whose own text is safe goes without a word');
    const r = await del(p, 'b.tex');
    eq([r.status, r.ok, r.reason, r.warning], [200, true, 'unsaved', 'The latest edits to b.tex were not saved and are lost. The history may have an earlier version.'], `the answer says so${manual ? ', with manual commits' : ''}`);
    heal();
    t.close();
  }
});

await part('nothing lacking', async () => {
  const p = await project({ 'main.tex': START, 'b.tex': START }, 'b.tex');
  const t = await tab(p);
  await type(t, 'SAFE ');
  const r = await del(p, 'b.tex');
  eq([r.status, 'reason' in r, 'warning' in r, log(p)], [200, false, false, ['Delete b.tex', 'aldine: autosave', 'Initial commit']], 'no warning');
});

finish('delete-unsafe');
