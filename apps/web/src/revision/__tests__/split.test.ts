import { describe, expect, it } from 'vitest';
import { counts, duplicateIds, joinUp, mergeUp, pointIds, setId, setKind, splitAt, splitReviews, splitSpots, startReviewer, type Group } from '../split';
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
    expect(counts(setKind(start(), 0, 0, 'skip'))).toEqual({ points: 1, texts: 0, skipped: 1 });
  });
});
