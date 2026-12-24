import { describe, expect, it } from 'vitest';
import type { SinceVisit } from '../../api';
import { parsePatch } from '../patch';
import { AWAY_MS, UNREAD_MS, WATCH_IDLE_MS, createSinceWatch, fileWho, hunkPlace, placeInText, sinceLine, sinceWhen } from '../sinceVisit';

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

describe('who', () => {
  it('counts the names an answer left out, and says someone when nobody is named', () => {
    expect(sinceLine({ ...news, assistants: [], people: ['Ada', 'Ben', 'Cy'], more: 19_997 }, 'main', NOW)).toBe('3 changes by Ada, Ben and 19,998 others since yesterday');
    expect(sinceLine({ ...news, people: [], assistants: [], unnamed: true }, 'main', NOW)).toBe('3 changes by someone since yesterday');
    expect(sinceLine({ ...news, people: ['Ben'], assistants: [], unnamed: true }, 'main', NOW)).toBe('3 changes by Ben and someone since yesterday');
    expect(fileWho({ path: 'a', status: 'modified', people: [], assistants: [] })).toBe('someone');
    expect(fileWho({ path: 'a', status: 'modified', people: ['Ada', 'Ben'], assistants: [], more: 4 })).toBe('Ada, Ben and 4 others');
  });
});

describe('when the mark moves', () => {
  const setup = (answer: SinceVisit) => {
    const s = { t: 0, answer, file: 'main.tex' as string | null, asks: 0, marks: [] as unknown[], shown: undefined as SinceVisit | null | undefined };
    const w = createSinceWatch({ ask: async () => { s.asks++; return s.answer; }, mark: async (m) => { s.marks.push(m.head); }, show: (x) => { s.shown = x; }, inView: () => s.file, now: () => s.t });
    const tick = async () => { w.tick(); await new Promise((r) => setTimeout(r)); };
    return { s, w, tick };
  };
  const change = (over: Partial<SinceVisit> = {}, path = 'main.tex'): SinceVisit => ({ ...news, head: 'h2', files: [{ path, status: 'modified', people: ['Ada'], assistants: [] }], fileCount: 1, ...over });

  it('stays while there is news, however long the page is open', async () => {
    const { s, w, tick } = setup(news);
    await w.use();
    expect(s.shown).toBe(news);
    w.committed(); await tick(); w.away();
    expect(s.marks).toEqual([]);
  });
  it('moves with an answer that has none, and never without an answer', async () => {
    const { s, w, tick } = setup(base);
    await w.use();
    expect(s.marks).toEqual(['h1']);
    await tick();
    expect([s.asks, s.marks]).toEqual([1, ['h1']]);
    s.answer = { ...base, head: 'h2' };
    w.committed(); s.t = 60_000; await tick();
    expect([s.asks, s.marks]).toEqual([2, ['h1', 'h2']]);
    // no signal reached the page for a while: asked, not assumed
    s.answer = change({}, 'notes.tex');
    for (let m = 2; m <= 7; m++) { s.t = m * 60_000 - 1; void w.use(); s.t = m * 60_000; await tick(); }
    expect([s.asks, s.marks]).toEqual([3, ['h1', 'h2']]);
    w.away();
    expect(s.marks).toHaveLength(2);
  });
  it('follows a change to the file on screen', async () => {
    const { s, w, tick } = setup(base);
    await w.use();
    s.answer = change(); w.committed(); await tick();
    expect(s.marks).toEqual(['h1', 'h2']);
    expect(s.shown).toBeUndefined();
  });
  it.each<[string, SinceVisit]>([
    ['another file', change({}, 'notes.tex')],
    ['a comment', change({ commentCounts: { comments: 1, decisions: 0 } })],
    ['a file that was added', change({ files: [{ path: 'main.tex', status: 'added', people: [], assistants: [] }] })],
    ['more files than are listed', change({ fileCount: 2 })],
    ['a replaced history', change({ state: 'rewritten' })],
  ])('keeps %s for the next return', async (_, answer) => {
    const { s, w, tick } = setup(base);
    await w.use();
    s.answer = answer; w.committed(); await tick();
    expect(s.marks).toEqual(['h1']);
    expect(s.shown).toBeUndefined();
    w.away(); s.t = 5_000;
    await w.use();
    expect(s.shown).toBe(answer);
  });
  it('does not take a file for watched that was not on screen all the time', async () => {
    const { s, w, tick } = setup(base);
    await w.use();
    s.file = 'notes.tex'; w.viewChanged(); s.file = 'main.tex'; w.viewChanged();
    s.answer = change(); w.committed(); await tick();
    expect(s.marks).toEqual(['h1']);
  });
  it('takes the first file that opens after the page asked', async () => {
    const { s, w, tick } = setup(base);
    s.file = null;
    await w.use();
    s.file = 'main.tex'; w.viewChanged();
    s.answer = change(); w.committed(); await tick();
    expect(s.marks).toEqual(['h1', 'h2']);
  });
  it('does not follow what lands in the background or in front of nobody', async () => {
    const { s, w, tick } = setup(base);
    await w.use();
    s.answer = change();
    w.away(); w.committed(); await tick();
    expect([s.asks, s.marks]).toEqual([1, ['h1']]);
    s.answer = base; await w.use(); s.answer = change();
    w.committed(); s.t = WATCH_IDLE_MS + 1; await tick();
    expect(s.marks).toHaveLength(2);
  });
  it('holds news back after a glance elsewhere, and shows it at the next return', async () => {
    const { s, w } = setup(base);
    await w.use();
    w.away(); s.answer = news; s.t = 30_000;
    await w.use();
    expect(s.shown).toBeUndefined();
    w.away(); s.t += 5_000;
    await w.use();
    expect(s.shown).toBe(news);
    expect(s.marks).toHaveLength(1);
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
    expect(await first).toBeUndefined();
    expect(s.shown).toBe(news);
  });
  it('asks again when the first look failed', async () => {
    const { s, w, tick } = setup(news);
    let tries = 0;
    const shown: unknown[] = [];
    const v = createSinceWatch({ ask: async () => { if (!tries++) throw new Error('down'); return news; }, mark: async () => {}, show: (x) => { shown.push(x); }, now: () => 0 });
    expect(await v.use()).toBeNull();
    v.tick(); await tick();
    expect(shown).toEqual([news]);
    void s; void w;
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
    expect(await w.markLine()).toBe(news);
    expect(s.marks).toEqual(['h1']);
    expect(s.shown).toBeNull();
  });
  it('a line that changed under the pointer is marked as it was read', async () => {
    const more = { ...news, head: 'h9', count: 8 };
    const { s, w } = setup(news);
    await w.use();
    // back after a night: the first movement refreshes the line, and the press follows
    s.t = 8 * 3600_000; s.answer = more;
    await w.use();
    expect(s.shown).toBe(more);
    s.t += UNREAD_MS / 2;
    expect(await w.markLine()).toBe(news);
    expect(s.marks).toEqual(['h1']);
    expect(s.shown).toBe(more);
    s.t += UNREAD_MS;
    s.answer = { ...base, head: 'h9' };
    expect(await w.markLine()).toBe(more);
    expect(s.marks).toEqual(['h1', 'h9', 'h9']);
  });
  it('a page left before the answer came moves nothing', async () => {
    const { s, w } = setup(base);
    const p = w.use();
    w.away();
    await p;
    expect(s.marks).toEqual([]);
  });
});
