import { describe, expect, it } from 'vitest';
import type { SinceVisit } from '../../api';
import { parsePatch } from '../patch';
import { AWAY_MS, WATCH_IDLE_MS, createSinceWatch, hunkPlace, placeInText, sinceLine, sinceWhen } from '../sinceVisit';

const NOW = new Date(2026, 11, 23, 15, 0).getTime();
const at = (d: number, h = 10) => new Date(2026, 11, d, h, 42).toISOString();
const base: SinceVisit = { first: false, since: at(22), asOf: at(23), state: 'ok', base: 'a', head: 'h1', count: 0, capped: false, people: [], assistants: [], files: [], fileCount: 0, comments: [], commentCounts: { comments: 0, decisions: 0 } };
const news: SinceVisit = { ...base, count: 3, people: ['Ada'], assistants: ['ChatGPT (for Ada)'] };

describe('the line', () => {
  it('says how much, by whom and since when', () => {
    expect(sinceLine({ ...news, since: at(18) }, 'main', NOW)).toBe('3 changes by Ada and an assistant since Friday');
    expect(sinceLine({ ...news, count: 1, assistants: [], capped: false }, 'main', NOW)).toBe('1 change by Ada since yesterday');
    expect(sinceLine({ ...news, count: 1200, capped: true, people: ['Ada', 'Ben', 'Cy', 'Di'] }, 'main', NOW)).toBe('More than 1,200 changes by Ada, Ben, 2 others and an assistant since yesterday');
  });
  it('counts comments and names who wrote them', () => {
    const c = { id: 'c', kind: 'comment' as const, at: at(23), text: 't', branch: 'main' };
    expect(sinceLine({ ...base, commentCounts: { comments: 2, decisions: 1 }, comments: [{ ...c, author: 'Ben' }, { ...c, author: 'Claude (for Ada)' }] }, 'main', NOW)).toBe('2 comments and 1 decision by Ben and an assistant since yesterday');
  });
  it('blames nobody when the history was replaced', () => {
    expect(sinceLine({ ...base, state: 'rewritten' }, 'main', NOW)).toBe('The history of main was replaced since yesterday, so Aldine can’t tell who changed what');
  });
  it('names a weekday only while it is unambiguous', () => {
    expect(sinceWhen(at(17), NOW)).toBe('Thursday');
    expect(sinceWhen(at(16), NOW)).toBe('Dec 16');
    expect(sinceWhen(at(23), NOW)).toMatch(/10:42/);
  });
});

describe('from a change to its place', () => {
  const rows = parsePatch('diff --git a/m b/m\n--- a/m\n+++ b/m\n@@ -3,4 +3,4 @@ x\n ctx\n-old\n+new\n tail\n@@ -20,3 +20,2 @@\n a\n-gone\n b\n@@ -40,2 +39,1 @@\n end\n-last\n');
  const hunks = rows.flatMap((r, i) => (r.kind === 'hunk' ? [hunkPlace(rows, i)] : []));
  it('is the first changed line, or the one after a removal', () => {
    expect(hunks[0]).toEqual({ line: 4, text: 'new' });
    expect(hunks[1]).toEqual({ line: 21, text: 'b' });
  });
  it('follows the text when it moved, else keeps the number', () => {
    expect(placeInText('x\nnew\ny\nz\nnew\nq', { line: 4, text: 'new' })).toEqual({ line: 5 });
    expect(placeInText('x\ny', { line: 9, text: 'new' })).toEqual({ line: 2 });
  });
});

describe('when the mark moves', () => {
  const setup = (answer: SinceVisit) => {
    const s = { t: 0, answer, marks: [] as unknown[], shown: undefined as SinceVisit | null | undefined };
    const w = createSinceWatch({ ask: async () => s.answer, mark: async (m) => { s.marks.push(m); }, show: (x) => { s.shown = x; }, now: () => s.t });
    return { s, w };
  };
  const seen = { head: 'h1', asOf: base.asOf };
  it('stays while there is news, however long the page is open', async () => {
    const { s, w } = setup(news);
    await w.use();
    expect(s.shown).toBe(news);
    w.committed(); w.tick(); w.away();
    expect(s.marks).toEqual([]);
  });
  it('moves with an answer that has none, and follows what lands while someone watches', async () => {
    const { s, w } = setup(base);
    await w.use();
    expect(s.marks).toEqual([seen]);
    w.tick();
    expect(s.marks).toHaveLength(1);
    w.committed(); s.t = 60_000; w.tick();
    expect(s.marks).toEqual([seen, null]);
  });
  it('does not follow what lands in the background or in front of nobody', async () => {
    const { s, w } = setup(base);
    await w.use();
    w.away(); w.committed(); w.tick();
    expect(s.marks).toHaveLength(1);
    await w.use();
    w.committed(); s.t = WATCH_IDLE_MS + 1; w.tick(); w.away();
    expect(s.marks).toHaveLength(2);
  });
  it('holds news back after a glance elsewhere, and shows it at the next return', async () => {
    const { s, w } = setup(base);
    await w.use();
    w.away(); s.answer = news; s.t = 30_000;
    await w.use();
    expect(s.shown).toBeUndefined();
    w.committed(); w.tick(); w.away();
    expect(s.marks).toHaveLength(1);
    s.t += 5_000;
    await w.use();
    expect(s.shown).toBe(news);
  });
  it('shows it at once after a longer absence', async () => {
    const { s, w } = setup(base);
    await w.use();
    w.away(); s.answer = news; s.t = AWAY_MS;
    await w.use();
    expect(s.shown).toBe(news);
  });
  it('still shows the news when the first look was cut short by a refocus', async () => {
    const { s, w } = setup(news);
    const first = w.use();
    w.away();
    await w.use();
    await first;
    expect(s.shown).toBe(news);
  });
  it('asks again when the first look failed', async () => {
    const shown: unknown[] = [];
    let tries = 0;
    const w = createSinceWatch({ ask: async () => { if (!tries++) throw new Error('down'); return news; }, mark: async () => {}, show: (x) => { shown.push(x); }, now: () => 0 });
    expect(await w.use()).toBeNull();
    w.tick();
    await new Promise((r) => setTimeout(r));
    expect(shown).toEqual([news]);
  });
  it('takes the line away when another tab marked it', async () => {
    const { s, w } = setup(news);
    await w.use();
    w.away(); s.answer = base; s.t = 1000;
    await w.use();
    expect(s.shown).toBeNull();
  });
  it('marks what was shown, not what came after', async () => {
    const { s, w } = setup(news);
    await w.use();
    s.answer = { ...news, head: 'h2', count: 1 };
    await w.markSeen(news);
    expect(s.marks).toEqual([seen]);
    expect(s.shown).toBeNull();
  });
  it('an answer that a later look replaced is told apart from none', async () => {
    const { w } = setup(news);
    const first = w.use();
    const second = w.refresh();
    expect(await first).toBeUndefined();
    expect(await second).toBe(news);
  });
  it('a page left before the answer came moves nothing', async () => {
    const { s, w } = setup(base);
    const p = w.use();
    w.away();
    await p;
    expect(s.marks).toEqual([]);
  });
});
