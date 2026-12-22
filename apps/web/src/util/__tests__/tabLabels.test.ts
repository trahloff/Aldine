import { describe, expect, it } from 'vitest';
import { tabParts } from '../tabLabels';

/** The kept parts of each name. */
const kept = (paths: string[]) => [...tabParts(paths).values()].map((p) => p.dirKept + p.baseKept);
const at = (paths: string[], path: string) => tabParts(paths).get(path)!;

describe('tabParts', () => {
  it('leaves names that begin differently as they are', () => {
    const p = tabParts(['main.tex', 'methods.tex', 'chapters/intro.tex']);
    expect(p.get('main.tex')).toMatchObject({ dirCut: '', dirKept: '', dirRest: '', baseCut: '', baseKept: 'main.tex' });
    expect(p.get('chapters/intro.tex')).toMatchObject({ dirCut: 'chapters/', dirKept: '', dirRest: '', baseCut: '', baseKept: 'intro.tex' });
    // no more than the narrowest tab has: 88px less 46px, at 8px a character
    for (const { need } of p.values()) expect(need).toBeLessThan(5.25);
  });

  it('cuts the beginning names share, at a word', () => {
    expect(kept(['chapter-results-alpha.tex', 'chapter-results-ablation.tex', 'chapter-results-beta.tex', 'main.tex']))
      .toEqual(['alpha.tex', 'ablation.tex', 'beta.tex', 'main.tex']);
    expect(tabParts(['ch/part_one.tex', 'ch/part_two.tex']).get('ch/part_one.tex')).toMatchObject({ dirCut: 'ch/', dirKept: '', baseCut: 'part_', baseKept: 'one.tex' });
  });

  it('keeps the word before when the end alone is in another tab too', () => {
    expect(kept(['chapter-a-1.tex', 'chapter-a-2.tex', 'chapter-b-1.tex', 'chapter-b-2.tex'])).toEqual(['a-1.tex', 'a-2.tex', 'b-1.tex', 'b-2.tex']);
    expect(kept(['results-a-2.tex', 'results-a-3.tex'])).toEqual(['a-2.tex', 'a-3.tex']);
    expect(kept(['chapter-1.tex', 'chapter-2.tex'])).toEqual(['1.tex', '2.tex']);
  });

  it('asks for the whole name, however long, when only that tells it apart', () => {
    const p = at(['ab-1', 'ab-2', 'a-chapter-ab-1'], 'ab-1');
    expect(p).toMatchObject({ baseCut: '', baseKept: 'ab-1', need: null });
    expect(at(['ch-a-1.tex', 'ch-a-2.tex', 'ch-b-1.tex'], 'ch-a-1.tex')).toMatchObject({ baseCut: '', baseKept: 'ch-a-1.tex' });
  });

  it('takes a number at the end of a word as a word, and keeps a short word whole', () => {
    expect(kept(['chapter1.tex', 'chapter2.tex', 'chapter10.tex'])).toEqual(['1.tex', '2.tex', '10.tex']);
    expect(kept(['intro.tex', 'introduction.tex'])).toEqual(['intro.tex', 'introduction.tex']);
  });

  it('keeps an ending that is the only difference, with its dot', () => {
    expect(kept(['references.tex', 'references.bib'])).toEqual(['.tex', '.bib']);
  });

  it('cuts inside a very long word, never inside a character', () => {
    expect(kept(['supplementarymaterialone.tex', 'supplementarymaterialtwo.tex'])).toEqual(['one.tex', 'two.tex']);
    expect(kept(['supplementary\u{1F600}.tex', 'supplementary\u{1F601}.tex'])).toEqual(['\u{1F600}.tex', '\u{1F601}.tex']);
    expect(kept(['supplementary\u{1F600}/a.tex', 'supplementary\u{1F601}/a.tex'])).toEqual(['\u{1F600}/a.tex', '\u{1F601}/a.tex']);
  });

  it('keeps the folders that tell files of one name apart', () => {
    expect(kept(['book/one/intro.tex', 'book/two/intro.tex'])).toEqual(['one/intro.tex', 'two/intro.tex']);
    expect(kept(['a/x/intro.tex', 'b/x/intro.tex', 'intro.tex'])).toEqual(['a/x/intro.tex', 'b/x/intro.tex', 'intro.tex']);
  });

  it('cuts what those folders begin with alike, and the end of a long one', () => {
    expect(kept(['chapter-results-delta-one/introduction-long-name.tex', 'chapter-results-delta-two/introduction-long-name.tex'])).toEqual(['one/introduction-long-name.tex', 'two/introduction-long-name.tex']);
    expect(kept(['chapter-results-alpha/intro.tex', 'chapter-results-beta/intro.tex'])).toEqual(['alpha/intro.tex', 'beta/intro.tex']);
    expect(at(['introduction-and-motivation/a.tex', 'methods/a.tex'], 'introduction-and-motivation/a.tex')).toMatchObject({ dirCut: '', dirKept: 'intr', dirRest: 'oduction-and-motivation/' });
  });

  it('asks for the room up to the first difference from what any other tab keeps', () => {
    const p = tabParts(['chapter-alpha-long1.tex', 'section-alpha-long2.tex', 'chapter-beta.tex', 'section-beta.tex']);
    // "alpha-long" alone would read the same in both
    for (const name of ['chapter-alpha-long1.tex', 'section-alpha-long2.tex']) { const { need } = p.get(name)!; expect(need === null || need > 10).toBe(true); }
    expect(at(['chapter-results-alpha.tex', 'chapter-results-beta.tex'], 'chapter-results-beta.tex').need).toBeLessThan(6);
  });

  it('always spells the whole path, and what it keeps differs between tabs', () => {
    const paths = ['main.tex', 'x/main.tex', 'y/x/main.tex', 'chapter-1.tex', 'chapter-10.tex', 'chapter-11.tex', 'x/chapter-1.tex', 'chapter-1', 'part.tex', 'parts.tex'];
    const p = tabParts(paths);
    for (const path of paths) { const t = p.get(path)!; expect(t.dirCut + t.dirKept + t.dirRest + t.baseCut + t.baseKept).toBe(path); }
    expect(new Set(kept(paths)).size).toBe(paths.length);
  });
});
