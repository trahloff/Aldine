import { describe, expect, it } from 'vitest';
import type { SinceVisit } from '../../api';
import { parsePatch } from '../patch';
import { AWAY_MS, IDLE_MS, UNREAD_MS, createSinceWatch, fileWho, hunkPlace, newsLine, placeInText, sinceLine, sinceWhen } from '../sinceVisit';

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
  it('tells open questions from decisions', () => {
    const line = (commentCounts: SinceVisit['commentCounts']) => sinceLine({ ...news, commentCounts, assistants: [] }, 'main', NOW);
    expect(line({ comments: 1, decisions: 2, open: 1 })).toBe('3 changes, 1 comment, 1 decision and 1 open question by Ada since yesterday');
    expect(line({ comments: 0, decisions: 2, open: 2 })).toBe('3 changes and 2 open questions by Ada since yesterday');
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
    expect(fileWho({ path: 'a', status: 'modified', people: [], assistants: [] })).toBe('someone, perhaps you');
    expect(fileWho({ path: 'a', status: 'modified', people: ['Ada'], assistants: [], unnamed: true })).toBe('Ada and someone, perhaps you');
    expect(fileWho({ path: 'a', status: 'modified', people: ['Ada', 'Ben'], assistants: [], more: 4 })).toBe('Ada, Ben and 4 others');
  });
});

describe('the line on Home', () => {
  it('counts what the line over the editor counts', () => {
    expect(newsLine({ comments: 2, decisions: 1, open: 1 })).toBe('2 new comments, 1 open question');
    expect(newsLine({ comments: 1, decisions: 3, open: 1 })).toBe('1 new comment, 2 new decisions, 1 open question');
    expect([newsLine(null), newsLine(undefined), newsLine({ comments: 0, decisions: 0, open: 0 })]).toEqual(['', '', '']);
  });
});

describe('when the line comes up and the mark moves', () => {
  const M = 60_000;
  const setup = (answer: SinceVisit) => {
    const s = { t: 0, answer, asks: 0, marks: [] as unknown[], shown: undefined as SinceVisit | null | undefined };
    const w = createSinceWatch({ ask: async () => { s.asks++; return s.answer; }, mark: async (m) => { s.marks.push(m.head); }, show: (x) => { s.shown = x; }, now: () => s.t });
    const tick = async () => { w.tick(); await new Promise((r) => setTimeout(r)); };
    /** At the page for `m` minutes: a movement and a tick in each. */
    const work = async (m: number) => { for (let i = 0; i < m; i++) { s.t += M; await w.use(); await tick(); } };
    return { s, w, tick, work };
  };

  it('stays while there is news, however long the page is open', async () => {
    const { s, w, work } = setup(news);
    await w.use();
    expect(s.shown).toBe(news);
    w.committed(); await work(30);
    expect(s.marks).toEqual([]);
  });
  it('moves with an answer that has nothing in it, and never without an answer', async () => {
    const { s, w, tick, work } = setup(base);
    await w.use();
    await tick();
    expect([s.asks, s.marks]).toEqual([1, ['h1']]);
    s.answer = { ...base, head: 'h2' };
    w.committed(); await work(1);
    expect([s.asks, s.marks]).toEqual([2, ['h1', 'h2']]);
    // no signal reached the page for a while: asked, not assumed
    s.answer = news;
    await work(5);
    expect([s.asks, s.marks]).toEqual([3, ['h1', 'h2']]);
  });
  it('news that arrives while someone works waits, without a word, for a return after ten minutes', async () => {
    const { s, w, work } = setup(base);
    await w.use();
    s.answer = news; w.committed(); await work(20);
    s.t += 5 * M; await w.use(true);
    expect([s.shown, s.marks]).toEqual([undefined, ['h1']]);
    s.t += AWAY_MS; await w.use(true);
    expect([s.shown, s.marks]).toEqual([news, ['h1']]);
  });
  it('or for the next opening', async () => {
    const { s, w, work } = setup(base);
    await w.use();
    s.answer = news; w.committed(); await work(1); w.stop();
    const again = setup(news);
    await again.w.use();
    expect(again.s.shown).toBe(news);
    expect(s.marks).toEqual(['h1']);
  });
  it('a line that is up does not change under the reader', async () => {
    const { s, w, work } = setup(news);
    await w.use();
    s.answer = { ...news, head: 'h2', count: 9 };
    w.committed(); await work(6); await w.use(true);
    expect(s.shown).toBe(news);
  });
  describe('reading the new comments', () => {
    const said = (id: string, h: number, kind: 'comment' | 'reply' = 'comment') => ({ id, kind, author: 'Ben', at: at(h), text: 'x', branch: 'main' });
    const thread = (id: string, h: number, ...replies: number[]) => ({ id, createdAt: at(h), replies: replies.map((r) => ({ author: 'Ben', body: 'x', createdAt: at(r) })) });
    const two: SinceVisit = { ...base, since: at(10), comments: [said('b', 12), said('a', 11)], commentCounts: { comments: 2, decisions: 0 } };

    it('all of them, with nothing else new, is having seen them', async () => {
      const { s, w } = setup(two);
      await w.use();
      await w.readThread(thread('a', 11));
      expect([s.marks, s.shown]).toEqual([[], two]);
      await w.readThread(thread('b', 12));
      expect([s.marks, s.shown]).toEqual([['h1'], null]);
    });
    it('is not with a change to the text beside them', async () => {
      const { s, w } = setup({ ...two, count: 1 });
      await w.use();
      await w.readThread(thread('a', 11)); await w.readThread(thread('b', 12));
      expect(s.marks).toEqual([]);
    });
    it('does not cover a reply the page did not have yet', async () => {
      const { s, w } = setup({ ...two, comments: [said('a', 13, 'reply'), said('a', 11)] });
      await w.use();
      await w.readThread(thread('a', 11));
      expect(s.marks).toEqual([]);
      await w.readThread(thread('a', 11, 13));
      expect(s.marks).toEqual(['h1']);
    });
    it('nor comments the answer left out', async () => {
      const { s, w } = setup({ ...two, commentCounts: { comments: 60, decisions: 0 } });
      await w.use();
      await w.readThread(thread('a', 11)); await w.readThread(thread('b', 12));
      expect(s.marks).toEqual([]);
    });
    it('asks nothing for a thread from before the mark', async () => {
      const { s, w } = setup(two);
      await w.use();
      await w.readThread(thread('old', 9));
      expect(s.asks).toBe(1);
    });
  });
  it('asks nothing in front of nobody', async () => {
    const { s, w, tick } = setup(base);
    await w.use();
    w.committed(); s.t = IDLE_MS + 1; await tick();
    expect([s.asks, s.marks]).toEqual([1, ['h1']]);
  });
  it('saves that may be the person\'s own bring no line and are not marked as seen', async () => {
    const { s, w, work } = setup({ ...base, count: 1, unnamed: true, maybeYours: true });
    await w.use(); await work(6);
    expect([s.shown, s.marks]).toEqual([undefined, []]);
    s.answer = { ...s.answer, commentCounts: { comments: 1, decisions: 0 } };
    s.t += AWAY_MS; await w.use();
    expect(s.shown).toBe(s.answer);
  });
  it('asks again when the first look failed, and then shows it', async () => {
    let tries = 0;
    const shown: unknown[] = [];
    const v = createSinceWatch({ ask: async () => { if (!tries++) throw new Error('down'); return news; }, mark: async () => {}, show: (x) => { shown.push(x); }, now: () => 0 });
    expect(await v.use()).toBeNull();
    v.tick(); await new Promise((r) => setTimeout(r));
    expect(shown).toEqual([news]);
  });
  it('takes the line away when another tab marked it', async () => {
    const { s, w } = setup(news);
    await w.use();
    s.answer = base; s.t = 1000;
    await w.use(true);
    expect(s.shown).toBeNull();
  });
  it('marks what was shown, not what came after, and says nothing of the rest', async () => {
    const { s, w, work } = setup(news);
    await w.use();
    s.answer = { ...news, head: 'h2', count: 1 };
    expect(await w.markLine()).toBe(news);
    await work(6);
    expect([s.marks, s.shown]).toEqual([['h1'], null]);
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
    expect(await w.markLine()).toBe(more);
    expect(s.marks).toEqual(['h1', 'h9']);
  });
  it('a look that started before the mark does not bring the line back', async () => {
    const { s, w } = setup(news);
    await w.use();
    const waiting: Array<(a: SinceVisit) => void> = [];
    const asks: SinceVisit[] = [];
    const slow = createSinceWatch({ ask: () => new Promise((r) => { waiting.push(r); }), mark: async (m) => { s.marks.push(m.head); }, show: (x) => { s.shown = x; if (x) asks.push(x); }, now: () => s.t });
    const first = slow.use(); waiting[0](news); await first;
    s.t = AWAY_MS;
    const back = slow.use();
    await slow.markLine();
    waiting[1](news);
    expect(await back).toBeUndefined();
    expect([s.shown, s.marks, asks]).toEqual([null, ['h1'], [news]]);
    // the return had no answer that counts: the next tick asks, and may show what came after the mark
    slow.tick();
    const more = { ...news, head: 'h2', count: 1 };
    waiting[2](more); await new Promise((r) => setTimeout(r));
    expect(s.shown).toBe(more);
  });
  it('a mark that fails leaves the line', async () => {
    const shown: unknown[] = [];
    const w = createSinceWatch({ ask: async () => news, mark: async () => { throw new Error('offline'); }, show: (x) => { shown.push(x); }, now: () => 0 });
    await w.use();
    await expect(w.markLine()).rejects.toThrow('offline');
    expect(shown).toEqual([news]);
  });
  it('a look that takes over from the first one answers for it', async () => {
    let first!: (s: SinceVisit) => void;
    const asks = [new Promise<SinceVisit>((ok) => { first = ok; }), Promise.resolve(news)];
    const answers: Array<SinceVisit | null> = [];
    const w = createSinceWatch({ ask: () => asks.shift()!, mark: async () => {}, show: () => {}, answered: (s) => { answers.push(s); } });
    const opening = w.use();
    await w.refresh();
    first(base);
    expect(await opening).toBeUndefined();
    expect(answers).toEqual([news]);
  });
  it('what was reviewed elsewhere takes the line away only when the server says that nothing else is new', async () => {
    const { s, w } = setup(news);
    await w.use();
    expect(w.up()).toBe(true);
    await w.reviewed(async () => false);
    expect(s.shown).toBe(news);
    await w.reviewed(async () => true);
    expect([s.shown, w.up(), s.marks]).toEqual([null, false, []]);
  });
});
