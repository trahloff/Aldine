import { describe, expect, it } from 'vitest';
import { makeSafeStore } from '../../util/safeStorage';
import { loadDraft, saveDraft } from '../draft';
import { requestSpots } from '../asks';
import { counts, duplicateIds, joinUp, mayAsk, mergeUp, pastedWidth, pointIds, reviveGroups, setId, setKind, splitAt, splitAtAll, splitReviews, splitSpots, startReviewer, type Group } from '../split';
import { FIRST_POINTS } from './firstPoints';
import { LAST_WORDS } from './lastWords';
import { SAMPLES } from './reviews';

const letters = (s: string) => s.normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');
/** Everything on screen, in order. */
const shown = (groups: Group[]) => letters(groups.map((g) => g.raw + g.blocks.map((b) => b.text).join('')).join(''));
const firstWords = (text: string, n: number) => text.split(/\s+/).slice(0, n).join(' ');
const pointsOf = (g: Group) => g.blocks.filter((b) => b.kind === 'point');

describe('splitting reviews', () => {
  for (const s of SAMPLES) {
    it(s.name, () => {
      const groups = splitReviews(s.text);
      expect(groups.map((g) => g.name)).toEqual(s.expect.map((e) => e.name));
      s.expect.forEach((e, i) => {
        expect(pointsOf(groups[i]).map((b, k) => firstWords(b.text, (e.points[k] ?? '').split(' ').length))).toEqual(e.points);
        if (e.headings) expect(groups[i].blocks.filter((b) => b.kind === 'heading').map((b) => b.text)).toEqual(e.headings);
      });
      expect(shown(groups)).toBe(letters(s.text));
    });
  }

  it('says what it could not place instead of dropping it', () => {
    const [editor, first] = splitReviews(SAMPLES[0].text);
    expect(editor.blocks.map((b) => b.kind)).toEqual(['text']);
    expect(first.blocks[0]).toMatchObject({ kind: 'text', text: expect.stringContaining('It reads well') });
  });

  it('loses nothing of any mix of lines, and never throws', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const pool = SAMPLES.flatMap((s) => s.text.split('\n')).concat(['', '', '   ', '1.', '-', '(', '> ', '\t2) x', 'Reviewer', 'Reviewer #', 'AE', '***', 'Comment 12', '\u200b', 'I. Intro', '1.1 a', '1.2 b', '2.1 c']);
    for (let i = 0; i < 1500; i++) {
      const text = Array.from({ length: 1 + rnd(25) }, () => pool[rnd(pool.length)]).join(rnd(4) ? '\n' : '\r\n');
      expect(shown(splitReviews(text)), JSON.stringify(text)).toBe(letters(text));
    }
  });

  it('gives an empty paste no groups', () => {
    expect(splitReviews('')).toEqual([]);
    expect(splitReviews(' \n\n ')).toEqual([]);
  });

  it('does not take a sentence about a reviewer for a heading', () => {
    const groups = splitReviews('Reviewer 2:\n\nReviewer 1 is right about the units.\n\nReview the references.\n\nThe editor should decide.');
    expect(groups.map((g) => g.name)).toEqual(['Reviewer 2']);
    expect(pointsOf(groups[0])).toHaveLength(3);
  });
});

describe('point numbers', () => {
  const ids = (text: string) => [...pointIds(splitReviews(text)).values()];
  it('are the reviewer’s own where those are unique', () => {
    expect(ids(SAMPLES[0].text)).toEqual(['R1.1', 'R1.2', 'R1.3', 'R2.1', 'R2.2']);
    expect(ids(SAMPLES[6].text)).toEqual(['AE.1', 'AE.2', 'R1.1', 'R1.2']);
  });
  it('are counted through where a list starts again', () => {
    expect(ids(SAMPLES[1].text)).toEqual(['R1.1', 'R1.2', 'R1.3', 'R1.4', 'R2.1', 'R2.2']);
  });
  it('are unique for every sample, whatever the names', () => {
    for (const s of SAMPLES) {
      const all = splitReviews(s.text);
      expect(duplicateIds(pointIds(all))).toEqual(new Set());
      expect(duplicateIds(pointIds(all.map((g) => ({ ...g, name: 'X' }))))).toEqual(new Set());
    }
  });
  it('keep the one a person typed and work around it', () => {
    const groups = setId(splitReviews('Reviewer 1\n\nfirst paragraph\n\nsecond paragraph'), 0, 0, 'R1.2');
    expect([...pointIds(groups).values()]).toEqual(['R1.2', 'R1.3']);
    const own = splitReviews('Reviewer 1\n\n1. One.\n2. Two.');
    expect([...pointIds(setId(own, 0, 1, 'R1.1')).values()]).toEqual(['R1.1', 'R1.1']);
    expect(duplicateIds(pointIds(setId(groups, 0, 1, 'R1.2')))).toEqual(new Set(['R1.2']));
  });
});

describe('correcting the split', () => {
  const start = () => splitReviews('Reviewer 1\n\n1. One. And more, see Fig. 2 for it. Third sentence.\n2. Two.');

  it('cuts a block after a sentence and puts it back as it was', () => {
    const groups = start();
    const text = groups[0].blocks[0].text;
    const spots = splitSpots(text);
    expect(spots.map((s) => text.slice(s, s + 5))).toEqual(['One. ', 'And m', 'Third'].slice(1));
    const cut = splitAt(groups, 0, 0, spots[0]);
    expect(cut[0].blocks.map((b) => b.text)).toEqual(['1. One.', 'And more, see Fig. 2 for it. Third sentence.', '2. Two.']);
    expect(mergeUp(cut, 0, 1)[0].blocks.map((b) => b.text)).toEqual(groups[0].blocks.map((b) => b.text));
  });

  it('merges into a point when either half was one', () => {
    const groups = setKind(start(), 0, 0, 'text');
    expect(mergeUp(groups, 0, 1)[0].blocks).toMatchObject([{ kind: 'point' }]);
    expect(mergeUp(groups, 0, 0)).toBe(groups);
  });

  it('starts a reviewer at a block, and undoes a reviewer that was none', () => {
    const two = startReviewer(start(), 0, 1);
    expect(two.map((g) => [g.name, g.blocks.length])).toEqual([['Reviewer 1', 1], ['Reviewer 2', 1]]);
    const one = joinUp(splitReviews('Reviewer 1:\n\nA\n\nReviewer 2:\n\nB'), 1);
    expect(one).toHaveLength(1);
    expect(one[0].blocks.map((b) => b.text)).toEqual(['A', 'Reviewer 2:', 'B']);
  });

  it('counts what goes where', () => {
    expect(counts(setKind(start(), 0, 0, 'skip'))).toEqual({ points: 1, texts: 0, skipped: 1, people: 1, asking: 0 });
    expect(counts(splitReviews('Dear authors,\n1. Shorten it.\n\nEditor:\n1. Two columns.\n\nReviewer 1:\n1. A.')).people).toBe(2);
  });
});

describe('who wrote what', () => {
  const kinds = (g: Group) => g.blocks.map((b) => [b.kind, b.text]);
  it('takes a signature and the mail’s footer for no person and no point', () => {
    const footer = 'Best regards,\nJo Example\nAssociate Editor\nJournal of Examples\n\nThis message is confidential.\n\nTo unsubscribe, click here.';
    const groups = splitReviews(`Reviewer 1:\n\nThe text is long.\n\nThe title is short.\n\n${footer}`);
    expect(groups.map((g) => g.name)).toEqual(['Reviewer 1']);
    expect(kinds(groups[0])).toEqual([['point', 'The text is long.'], ['point', 'The title is short.'], ['text', footer]]);
  });
  it('still sees people and points below a signature', () => {
    const groups = splitReviews('Please revise.\n\nSincerely,\nJo Example\nEditor-in-Chief\n\nAssociate Editor\n\n1. Shorten it.\n\nReviewer 1:\n1. A.');
    expect(groups.map((g) => [g.name, pointsOf(g).length])).toEqual([['Editor', 0], ['Associate editor', 1], ['Reviewer 1', 1]]);
    expect(pointsOf(splitReviews('Reviewer 1:\n\nKind regards\n\n1. A.\n2. B.')[0])).toHaveLength(2);
  });
  it('knows a first and a second reviewer', () => {
    const groups = splitReviews('First reviewer:\nThe text is long.\n\nSecond reviewer: The title is short.\n\nThe first reviewer is right.');
    expect(groups.map((g) => [g.name, g.raw, pointsOf(g).length])).toEqual([['Reviewer 1', 'First reviewer:', 1], ['Reviewer 2', 'Second reviewer:', 2]]);
  });
  it('keeps what someone wrote into a heading or between ruled lines', () => {
    const [g] = splitReviews('Reviewer 2 (my demands were ignored):\n-----\n1. Your code:\nif x:\n***\n---\nend\n-----');
    expect(g).toMatchObject({ name: 'Reviewer 2', raw: 'Reviewer 2' });
    expect(kinds(g)).toEqual([['text', '(my demands were ignored)'], ['point', '1. Your code:\nif x:\n***\n---\nend']]);
    expect(splitReviews('Reviewer 2 (Comments to the Author):\n1. A.')[0].blocks).toHaveLength(1);
  });
});

describe('requests in text that needs no answer', () => {
  const kinds = (text: string) => splitReviews(`${text}\n\nReviewer 1:\n1. A.`)[0].blocks.map((b) => [b.kind, b.text]);
  it('are points, with the sentence that leads to them', () => {
    expect(kinds('Dear Ann,\n\nThank you for your paper. Both reviewers liked it. The title has a typo. Please correct it. The board needs a data statement.\n\nBest regards,\nJo'))
      .toEqual([['text', 'Dear Ann,'], ['text', 'Thank you for your paper. Both reviewers liked it.'], ['point', 'The title has a typo. Please correct it.'], ['point', 'The board needs a data statement.'], ['text', 'Best regards,\nJo']]);
    // also above a reviewer's numbered list
    expect(splitReviews('Reviewer 1:\n\nA good paper. The English must be checked.\n\n1. A.\n2. B.')[0].blocks.map((b) => b.kind)).toEqual(['point', 'point', 'point']);
  });
  it('leave the decision, thanks and footers alone', () => {
    for (const t of ['I would like to invite a major revision.', 'Thank you for submitting to our journal.', 'The keywords are fine as they are.']) {
      expect(kinds(t)).toEqual([['text', t]]);
      expect(mayAsk(splitReviews(`${t}\n\nReviewer 1:\n1. A.`)[0].blocks[0])).toBe(false);
    }
  });
  it('are marked where every author is asked the same, until a person has decided', () => {
    const groups = splitReviews('Please send the revised manuscript with a point-by-point response\nwithin 60 days.\n\nReviewer 1:\n1. A.');
    expect(groups[0].blocks[0].kind).toBe('text');
    expect(counts(groups).asking).toBe(1);
    expect(counts(setKind(groups, 0, 0, 'text')).asking).toBe(0);
  });
  it('are offered as places to split a point at', () => {
    const text = 'The methods have gaps. It is not explained how trees were chosen. Nor do we learn who took the readings. Worse, each street has one species. This has to be admitted. Why 12 %? The number falls from the sky.';
    expect(requestSpots(text).map((s) => text.slice(s, s + 9))).toEqual(['Nor do we', 'Worse, ea', 'Why 12 %?']);
    expect(requestSpots('The interval is not stated. Please add it.')).toEqual([]);
    const cut = splitAtAll(splitReviews(`Reviewer 1:\n\n${text}`), 0, 0, requestSpots(text));
    expect(cut[0].blocks.map((b) => b.text).join(' ')).toBe(text);
  });
  it('make no point of a reviewer into less than one, however much it reads like a farewell or a footer', () => {
    const pastes = [...SAMPLES.map((s) => s.text), ...LAST_WORDS];
    expect(FIRST_POINTS).toHaveLength(pastes.length);
    pastes.forEach((paste, i) => {
      const width = pastedWidth(paste);
      let at = 0;
      const kept: string[] = [];
      for (const g of splitReviews(paste)) {
        at += letters(g.raw).length;
        for (const b of g.blocks) { const n = letters(b.text).length; if (b.kind === 'point' || mayAsk(b, width)) for (let k = at; k < at + n; k++) kept[k] = 'x'; at += n; }
      }
      for (const [from, to] of FIRST_POINTS[i]) for (let k = from; k < to; k++) if (!kept[k]) throw new Error(`lost in mail ${i}: ${letters(paste).slice(from, to)}`);
    });
  });
  it('are marked where a passage has bullets or names a place in the paper', () => {
    const asks = (t: string) => mayAsk(splitReviews(`${t}\n\nReviewer 1:\n1. A.`)[0].blocks[0]);
    expect(asks('Figure 3 is a photograph.')).toBe(true);
    expect(asks('- cover letter\n- graphical abstract')).toBe(true);
    expect(asks('Both reviewers liked it.')).toBe(false);
  });
  it('are marked under Summary and Strengths only when something is asked there', () => {
    const under = (heading: string, t: string) => {
      const groups = splitReviews(`Reviewer 1:\n\n${heading}\n${t}\n\nWeaknesses\n1. A.\n2. B.`);
      const b = groups[0].blocks[1];
      expect(b.kind).toBe('text');
      expect(mayAsk(reviveGroups(groups)![0].blocks[1])).toBe(mayAsk(b));
      return mayAsk(b);
    };
    expect(under('Summary', 'The paper maps wells. Section 2 describes the survey.')).toBe(false);
    expect(under('Strengths:', '- Clear maps.\n- The photograph on page 4 is a delight.')).toBe(false);
    expect(under('Summary', 'Section 2 describes the survey. Please say who did it.')).toBe(true);
    expect(under('Strengths', '- Clear maps.\n- Is Figure 2 in colour?')).toBe(true);
  });
  it('are marked in what was left out, too', () => {
    const groups = splitReviews('Reviewer 1:\n\nPlease add a scale.');
    expect(mayAsk({ ...groups[0].blocks[0], kind: 'skip' })).toBe(true);
    expect(mayAsk(setKind(groups, 0, 0, 'skip')[0].blocks[0])).toBe(false);
  });
});

describe('cutting wrapped lines', () => {
  const text = 'Reviewer 1:\n\n3. The abstract is longer than the limit we allow, and it is hard to read. You\nwill also see that the second table has no units and that nobody knows why the\nrest is there. Please fix it.\n4. Next.';
  it('offers no place inside a sentence', () => {
    const b = splitReviews(text)[0].blocks[0];
    expect(splitSpots(b.text, pastedWidth(text)).map((s) => b.text.slice(s, s + 6))).toEqual(['You\nwi', 'Please']);
  });
  it('keeps the reviewer’s numbers after it', () => {
    const groups = splitReviews(text);
    const at = splitSpots(groups[0].blocks[0].text, pastedWidth(text));
    expect([...pointIds(splitAtAll(groups, 0, 0, at)).values()]).toEqual(['R1.3', 'R1.3b', 'R1.3c', 'R1.4']);
    expect([...pointIds(reviveGroups(splitAtAll(groups, 0, 0, at))!).values()]).toEqual(['R1.3', 'R1.3b', 'R1.3c', 'R1.4']);
  });
});

describe('the draft', () => {
  const memory = () => { const m = new Map<string, string>(); return makeSafeStore(() => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }) as unknown as Storage); };
  it('comes back with every correction, and with keys that are not in use', () => {
    const store = memory();
    const groups = setKind(setId(splitReviews(SAMPLES[0].text), 1, 1, 'R1.9'), 1, 0, 'skip');
    expect(saveDraft('k', { text: 'x', groups, step: 'check', at: 5 }, store)).toBe(true);
    const back = loadDraft('k', store)!;
    const bare = (gs: Group[]) => gs.map(({ name, raw, blocks }) => ({ name, raw, blocks: blocks.map(({ kind, text, sep, id }) => ({ kind, text, sep, id })) }));
    expect(bare(back.groups!)).toEqual(bare(groups));
    expect(back).toMatchObject({ text: 'x', step: 'check', at: 5 });
    const keys = [...groups, ...back.groups!].flatMap((g) => [g.key, ...g.blocks.map((b) => b.key)]);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('is nothing when empty or damaged, and says when it cannot be kept', () => {
    const store = memory();
    saveDraft('k', { text: 'x', groups: null, step: 'paste', at: 1 }, store);
    saveDraft('k', { text: ' ', groups: null, step: 'paste', at: 1 }, store);
    expect(loadDraft('k', store)).toBeNull();
    store.set('k', '{"text":"x","step":"check","groups":[{"name":1}]}');
    expect(loadDraft('k', store)).toMatchObject({ text: 'x', groups: null, step: 'paste' });
    for (const v of [1, {}, [null], [{ name: 'a', raw: '', blocks: [{ kind: 'other', text: '', sep: '' }] }]]) expect(reviveGroups(v)).toBeNull();
    expect(saveDraft('k', { text: 'x', groups: null, step: 'paste', at: 1 }, makeSafeStore(() => null))).toBe(false);
  });
});
