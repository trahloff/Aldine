import { describe, expect, it } from 'vitest';
import { idleSections, matchedRanges, matchScore, pushRecent, rankCommands } from '../paletteRank';

const cmd = (group: string, title: string, keywords?: string) => ({ group, title, keywords });

describe('palette matching', () => {
  it('matches the title, not the section it is listed under', () => {
    expect(matchScore('op', 'thesis-ch3-methods')).toBeNull();
    expect(matchScore('op', 'Doomed Project')).toBeNull();
    expect(matchScore('op', 'Open settings')).not.toBeNull();
  });

  it('ranks a match at the start of a word above one inside a word, above a scattered one', () => {
    const atWord = matchScore('set', 'Project settings')!;
    const inside = matchScore('set', 'Typeset document')!;
    const scattered = matchScore('pst', 'Project settings')!;
    expect(atWord).toBeLessThan(inside);
    expect(inside).toBeLessThan(scattered);
  });

  it('takes the words of a query in any order', () => {
    expect(matchScore('claude connect', 'Connect Claude or ChatGPT (MCP connector)…')).not.toBeNull();
  });

  it('ignores case and accents', () => {
    expect(matchScore('uber', 'Über die Konvergenz')).toBe(0);
  });

  it('falls back to keywords, ranked below a title match', () => {
    const viaKeyword = matchScore('theme', 'Dark', 'theme appearance');
    expect(viaKeyword).not.toBeNull();
    expect(viaKeyword!).toBeGreaterThan(matchScore('dark', 'Dark')!);
  });

  it('ranks a whole keyword above a title word that only starts with the query', () => {
    const typeset = matchScore('compile', 'Typeset document', 'compile recompile build pdf')!;
    const settings = matchScore('compile', 'Project settings: compiler, main document, TeX Live')!;
    expect(typeset).toBeLessThan(settings);
    expect(matchScore('history', 'Show history')!).toBeLessThan(matchScore('history', 'Save a checkpoint…', 'history versions commit')!);
    // A keyword typed halfway still ranks below any title match.
    expect(matchScore('comp', 'Typeset document', 'compile recompile build pdf')!).toBeGreaterThan(settings);
  });

  it('scores the best occurrence in a title, not the first', () => {
    expect(matchScore('set', 'Typeset settings')).toBeLessThan(matchScore('set', 'Typeset document')!);
  });
});

describe('palette sections', () => {
  const commands = [
    cmd('New', 'New project…'),
    cmd('New', 'Import a ZIP…'),
    cmd('Projects', 'Neurips submission'),
    cmd('Projects', 'Palette Destination'),
    cmd('More', 'About Aldine and its source code'),
  ];

  it('lists sections in the given order before anything is typed', () => {
    const s = rankCommands(commands, '', ['Projects', 'New', 'More']);
    expect(s.map((x) => x.group)).toEqual(['Projects', 'New', 'More']);
    expect(s[0].items.map((c) => c.title)).toEqual(['Neurips submission', 'Palette Destination']);
  });

  it('puts the command a keyword names first, ahead of a title that merely contains the word', () => {
    const editor = [
      cmd('Actions', 'Typeset document', 'compile recompile build pdf'),
      cmd('View', 'Project settings: compiler, main document, TeX Live'),
    ];
    expect(rankCommands(editor, 'compile')[0].items[0].title).toBe('Typeset document');
    expect(rankCommands(editor, 'recompile')[0].items[0].title).toBe('Typeset document');
  });

  it('puts the section with the best match first once something is typed', () => {
    expect(rankCommands(commands, 'new', ['Projects', 'New', 'More'])[0].group).toBe('New');
    expect(rankCommands(commands, 'palette dest', ['New', 'Projects'])[0].items[0].title).toBe('Palette Destination');
  });

  it('keeps each section once and drops empty ones', () => {
    const s = rankCommands(commands, 'zip');
    expect(s).toHaveLength(1);
    expect(s[0]).toEqual({ group: 'New', items: [commands[1]] });
  });

  it('caps the number of rows across sections', () => {
    const many = Array.from({ length: 100 }, (_, i) => cmd(i % 2 ? 'A' : 'B', `Item ${i}`));
    const s = rankCommands(many, '', [], 30);
    expect(s.reduce((n, x) => n + x.items.length, 0)).toBe(30);
  });

  it('keeps every section in view when one section is long', () => {
    const projects = Array.from({ length: 70 }, (_, i) => cmd('Projects', `Paper ${i}`));
    const s = rankCommands([...projects, ...commands.filter((c) => c.group !== 'Projects')], '', ['Projects', 'New', 'More']);
    expect(s.map((x) => x.group)).toEqual(['Projects', 'New', 'More']);
    expect(s.reduce((n, x) => n + x.items.length, 0)).toBe(60);
    expect(s[1].items.map((c) => c.title)).toEqual(['New project…', 'Import a ZIP…']);
  });

  it('shows a few rows of a section before anything is typed, all of them once something is', () => {
    const projects = Array.from({ length: 70 }, (_, i) => cmd('Projects', `Paper ${i}`));
    const all = [...projects, ...commands];
    expect(rankCommands(all, '', ['Projects', 'New', 'More'], 60, 8)[0].items).toHaveLength(8);
    expect(rankCommands(all, 'paper', ['Projects', 'New', 'More'], 60, 8)[0].items).toHaveLength(60);
  });
});

describe('palette highlights and idle state', () => {
  it('marks the run of letters that matched, else every word, else the scattered letters', () => {
    expect(matchedRanges('set', 'Typeset document')).toEqual([[4, 7]]);
    expect(matchedRanges('doc type', 'Typeset document')).toEqual([[0, 4], [8, 11]]);
    expect(matchedRanges('tsd', 'Typeset document')).toEqual([[0, 1], [4, 5], [8, 9]]);
    expect(matchedRanges('', 'Typeset document')).toEqual([]);
    expect(matchedRanges('compile', 'Typeset document')).toEqual([]);
  });

  it('marks the letters of the title as written, accents and all', () => {
    expect(matchedRanges('uber', 'Über die Konvergenz')).toEqual([[0, 4]]);
    expect(matchedRanges('ole', 'Rolé')).toEqual([[1, 4]]);
  });

  it('searches a command’s detail as it does its keywords', () => {
    const sections = rankCommands([{ group: 'View', title: 'Project settings…', detail: 'Compiler, main document, TeX Live' }], 'tex live');
    expect(sections.map((s) => s.items.map((c) => c.title))).toEqual([['Project settings…']]);
  });

  it('starts with the recent commands, then the suggested ones, and leaves settings toggles for a query', () => {
    const cmds = [
      { id: 'typeset', title: 'Typeset document' },
      { id: 'spell', title: 'Turn spellcheck off', setting: true },
      { id: 'share', title: 'Share…' },
      { id: 'open-a.tex', title: 'a.tex' },
      { id: 'history', title: 'Show history' },
    ];
    const out = idleSections(cmds, ['open-a.tex', 'spell', 'gone', 'share'], ['typeset', 'share', 'spell', 'history']);
    expect(out.map((s) => [s.group, s.items.map((c) => c.id)])).toEqual([
      ['Recent', ['open-a.tex', 'share']],
      ['Suggested', ['typeset', 'history']],
    ]);
    expect(idleSections(cmds, [], ['typeset']).map((s) => s.group)).toEqual(['Suggested']);
    expect(idleSections(cmds, ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => 'open-a.tex'), []).flatMap((s) => s.items)).toHaveLength(1);
  });

  it('keeps a recent list newest first, without repeats', () => {
    expect(pushRecent(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    expect(pushRecent(['a', 'b'], 'c', 2)).toEqual(['c', 'a']);
  });
});

describe('palette words split between title and keywords', () => {
  it('finds a command whose words are partly in its title and partly in its detail', () => {
    const rows = rankCommands([
      { group: 'Actions', title: 'Hide change marks', detail: 'Lines and files changed since the last checkpoint', keywords: 'diff gutter' },
      { group: 'Actions', title: 'Typeset document' },
    ], 'hide the lines and files changed');
    expect(rows.flatMap((s) => s.items.map((c) => c.title))).toEqual(['Hide change marks']);
    expect(matchScore('hide gutter', 'Hide change marks', 'diff gutter')!).toBeGreaterThan(matchScore('hide', 'Hide change marks', 'diff gutter')!);
  });
});

describe('palette idle state leaves out what must not run on ⌘K ↵', () => {
  it('drops noRecent commands from Recent and Suggested', () => {
    const cmds = [
      { id: 'delete-file', title: 'Delete main.tex', noRecent: true },
      { id: 'typeset', title: 'Typeset' },
    ];
    const s = idleSections(cmds, ['delete-file', 'typeset'], ['delete-file']);
    expect(s.flatMap((x) => x.items.map((c) => c.id))).toEqual(['typeset']);
  });
});

describe('split words start at a word boundary', () => {
  it('does not find a word inside another', () => {
    expect(matchScore('hide lines', 'Hide marks', 'splines')).toBeNull();
    expect(matchScore('hide splines', 'Hide marks', 'splines')).not.toBeNull();
  });
});
