/**
 * Several tabs type while the disk refuses files, snapshots or both, tears
 * files, recovers and fails again; something else edits the file, tabs close
 * and come back with the copy they kept. At the end every line anyone wrote is
 * there once, and file, snapshot and document are equal.
 *
 * DISK_FULL_SEEDS=100-400 runs other seeds.
 */
import fs from 'node:fs';
process.env.ALDINE_SAVE_RETRY_MS = '40';
const { check } = await import('./assert.mjs');
const { faults } = await import('./disk-faults.mjs');
const { RETRY, START, collab, finish, gone, heal, part, project, refuse, say, sleep, tab, type, until } = await import('./disk-full-tabs.mjs');
Object.assign(collab.hocuspocus.configuration, { debounce: 80, maxDebounce: 300 });

const [from, to = from] = (process.env.DISK_FULL_SEEDS ?? '1-14').split('-').map(Number);
/** mulberry32 */
const random = (a) => () => {
  a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

for (let seed = from; seed <= to; seed++) await part(`seed ${seed}`, async () => {
  const rnd = random(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const p = await project();
  const lines = ['head', 'middle', 'tail'], did = [];
  const kept = [];
  let open = [await tab(p)], n = 0;
  const line = (who) => { const s = `${who}${seed}.${n++};`; lines.push(s); return s; };
  /** Where a line of `text` begins, or its end. */
  const place = (text) => pick([0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)]);
  for (let i = 0; i < 45; i++) {
    const op = pick(['type', 'type', 'type', 'type', 'open', 'close', 'back', 'disk', 'disk', 'heal', 'wait', 'wait', 'flush', 'outside']);
    did.push(op);
    if (op === 'disk') {
      refuse(pick([null, 'ENOSPC', 'EACCES', 'EIO']), pick([null, 'ENOSPC', 'EACCES']));
      faults.tear = rnd() < 0.4;
      did.push(`(${faults.files} ${faults.snapshots} ${faults.tear})`);
    }
    if (op === 'heal') heal();
    if ((op === 'open' || !open.length) && open.length < 3) open.push(await tab(p));
    if (op === 'back' && kept.length && open.length < 4) open.push(await tab(p, kept.splice(Math.floor(rnd() * kept.length), 1)[0]));
    if (op === 'type') { const t = pick(open); await type(t, `${line('t')}\n`, place(t.text.toString())); }
    if (op === 'close') { const t = pick(open); open = open.filter((o) => o !== t); t.close(); kept.push(t.document); }
    if (op === 'wait') await sleep(pick([20, 100, 250, 500]));
    if (op === 'flush') try { collab.flushBranchDocs(p.id, 'main'); } catch { /* refused */ }
    if (op === 'outside' && p.disk().includes('tail')) { // not into a file in pieces
      const { files, tear } = faults;
      faults.files = null;
      const text = p.disk(), at = place(text);
      fs.writeFileSync(p.file, `${text.slice(0, at)}${line('o')}\n${text.slice(at)}`);
      Object.assign(faults, { files, tear });
      collab.refreshBranchDocsFromDisk(p.id, 'main', ['main.tex']);
    }
  }
  heal();
  for (const t of open) t.close();
  await until('everything to be stored', () => !p.loaded());
  const last = await tab(p, open[0]?.document ?? kept[0]);
  const text = last.text.toString();
  last.close();
  await gone(p);
  const bad = lines.filter((l) => text.split('\n').filter((x) => x === l).length !== 1);
  check(!bad.length && text.split('\n').length === lines.length + 1, `every line once: ${bad.join(' ')}\n${JSON.stringify(text)}\n${did.join(' ')}`);
  check(p.disk() === text && p.snapshot() === text, `file, snapshot and document are equal\n${did.join(' ')}`);
});
say(`seeds ${from}-${to}`);
finish('disk-full-random');
