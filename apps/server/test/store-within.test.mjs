/**
 * However someone types, no edit waits longer than 8 s for the disk: the tab's
 * "Saved" counts on it. Hocuspocus alone looks at the limit only when an edit
 * comes, and then waits its whole pause again.
 */
import { mock } from 'node:test';
import { eq } from './assert.mjs';
import { collab, finish, part } from './disk-full-tabs.mjs';

const { debouncer, configuration } = collab.hocuspocus;
const { debounce: PAUSE, maxDebounce: LIMIT } = configuration;

/** Edits at these times (ms); when each save ran. */
function saves(at) {
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  try {
    const ran = [];
    let now = 0;
    const to = (t) => { for (; now < t; now += 100) mock.timers.tick(100); };
    for (const t of at) { to(t); debouncer.debounce('doc', () => { ran.push(now + 100); }, PAUSE, LIMIT); }
    to(at.at(-1) + 20_000);
    return ran;
  } finally { mock.timers.reset(); }
}
const every = (ms, until) => Array.from({ length: Math.floor(until / ms) + 1 }, (_, i) => i * ms);

await part('the limit', async () => {
  eq([PAUSE, LIMIT], [1500, 8000], 'the times the web app counts on');
  eq(saves([0]), [1500], 'one edit: after the pause');
  eq(saves([0, 1000]), [2500], 'the pause starts again with each edit');
  eq(saves(every(1400, 7000)), [8000], 'typed on, and stopped just before the limit: at the limit, once');
  eq(saves([...every(1400, 7000), 7900]), [8000], 'also with an edit right before it');
  const long = saves(every(200, 30_000));
  eq(long.length, 4, '30 s of typing: no more saves than the limit asks for');
  eq(long.slice(0, 2), [8000, 16_000], 'each counted from the first edit it has');
});
finish('store-within');
