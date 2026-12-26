/**
 * Several tabs type while the disk refuses files, snapshots or both, tears
 * files, recovers and fails again; something else edits the file, tabs close
 * and come back with the copy they kept. At the end every line anyone wrote is
 * there once, and file, snapshot and document are equal.
 *
 * DISK_FULL_SEEDS=100-400 runs other seeds. DISK_FULL_KILLS=1 also kills the
 * server at times: a line it had put nowhere may be missing then, and a tab
 * from before may be refused. A line something else wrote into the file can be
 * there twice: the last snapshot does not have it when no later one could be
 * written, and a tab from before brings its own copy. Those are counted.
 */
import fs from 'node:fs';
process.env.ALDINE_SAVE_RETRY_MS = '40';
const { check } = await import('./assert.mjs');
const { faults } = await import('./disk-faults.mjs');
const { RETRY, START, collab, finish, gone, heal, kill, part, project, refuse, say, sleep, tab, tabs, type, until } = await import('./disk-full-tabs.mjs');
Object.assign(collab.hocuspocus.configuration, { debounce: 80, maxDebounce: 300 });

/** 5051: a save cut off, then torn while it is finished. */
const seeds = (process.env.DISK_FULL_SEEDS ?? '1-14,5051').split(',').flatMap((s) => {
  const [from, to = from] = s.split('-').map(Number);
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
});
const KILLS = process.env.DISK_FULL_KILLS === '1';
/** mulberry32 */
const random = (a) => () => {
  a = (a + 0x6D2B79F5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A tab, or with kills null when the server refuses it. */
async function opened(p, document) {
  if (!KILLS) return tab(p, document);
  const before = new Set(tabs);
  const t = await Promise.race([tab(p, document).catch(() => null), sleep(1500)]);
  if (!t) for (const x of [...tabs]) if (!before.has(x)) x.close();
  return t ?? null;
}

for (const seed of seeds) await part(`seed ${seed}`, async () => {
  const rnd = random(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const p = await project();
  const lines = ['head', 'middle', 'tail'], did = [];
  const kept = [], lost = new Set();
  let open = [await tab(p)], n = 0;
  const line = (who) => { const s = `${who}${seed}.${n++};`; lines.push(s); return s; };
  /** Where a line of `text` begins, or its end. */
  const place = (text) => pick([0, ...[...text.matchAll(/\n/g)].map((m) => m.index + 1)]);
  for (let i = 0; i < 45; i++) {
    const op = pick(['type', 'type', 'type', 'type', 'open', 'close', 'back', 'disk', 'disk', 'heal', 'wait', 'wait', 'flush', 'outside', ...(KILLS ? ['kill'] : [])]);
    did.push(op);
    if (op === 'disk') {
      refuse(pick([null, 'ENOSPC', 'EACCES', 'EIO']), pick([null, 'ENOSPC', 'EACCES']));
      faults.tear = rnd() < 0.4;
      did.push(`(${faults.files} ${faults.snapshots} ${faults.tear})`);
    }
    if (op === 'heal') heal();
    if (op === 'kill' && !faults.tear) {
      await sleep(400);
      const disk = p.disk().split('\n');
      for (const l of lines) if (!disk.includes(l)) lost.add(l);
      for (const t of open) { t.close(); kept.push(t.document); }
      open = [];
      await sleep(30);
      await kill(p);
      collab.finishSaves();
    }
    if ((op === 'open' || !open.length) && open.length < 3) {
      const t = await opened(p) ?? (heal(), await tab(p));
      open.push(t);
    }
    if (op === 'back' && kept.length && open.length < 4) {
      const t = await opened(p, kept.splice(Math.floor(rnd() * kept.length), 1)[0]);
      if (t) open.push(t);
    }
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
  const last = await tab(p, KILLS ? undefined : open[0]?.document ?? kept[0]);
  const text = last.text.toString();
  last.close();
  await gone(p);
  const count = (l) => text.split('\n').filter((x) => x === l).length;
  const twice = KILLS ? lines.filter((l) => l.startsWith('o') && count(l) > 1) : [];
  if (twice.length) say(`seed ${seed}: twice ${twice.join(' ')}`);
  const bad = lines.filter((l) => count(l) !== 1 && !(count(l) === 0 && lost.has(l)) && !twice.includes(l));
  check(!bad.length && text.split('\n').length === lines.reduce((sum, l) => sum + count(l), 1), `every line once: ${bad.join(' ')}\n${JSON.stringify(text)}\n${did.join(' ')}`);
  check(p.disk() === text && p.snapshot() === text, `file, snapshot and document are equal\n${did.join(' ')}`);
});
say(`${seeds.length} seeds`);
finish('disk-full-random');
