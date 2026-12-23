import { describe, expect, it } from 'vitest';
import { editorIn, presenceRows } from '../presence';

const me = { name: 'Ada', color: '#e8554d' };
const bob = { name: 'Bob', color: '#2e933c' };
const cy = { name: 'Cy', color: '#3366cc' };
const peer = (clientId: number, u: { name: string; color: string }, file: string | null) => ({ clientId, ...u, file });

describe('presenceRows', () => {
  it('lists the people in this file first, then everyone else on the branch with their file', () => {
    const rows = presenceRows([me, bob], [peer(1, bob, 'main.tex'), peer(2, cy, 'intro.tex')], 'main.tex', me);
    expect(rows.map((r) => [r.name, r.here, r.file])).toEqual([['Bob', true, 'main.tex'], ['Cy', false, 'intro.tex']]);
  });

  it('leaves this person out, in every tab of theirs', () => {
    expect(presenceRows([me], [peer(1, me, 'main.tex'), peer(2, me, 'notes.tex')], 'main.tex', me)).toEqual([]);
  });

  it('counts a peer in this file as here before its caret arrives, and keeps agent sessions', () => {
    const agent = { name: 'Claude', color: '#7c3aed', isAgent: true };
    const rows = presenceRows([me, agent], [peer(3, cy, 'main.tex')], 'main.tex', me);
    expect(rows.map((r) => [r.name, r.here, !!r.isAgent])).toEqual([['Claude', true, true], ['Cy', true, false]]);
  });

  it('with no file open (a preview elsewhere, or nothing), everyone is elsewhere, sorted by file', () => {
    const rows = presenceRows([], [peer(1, cy, null), peer(2, bob, 'b.tex'), peer(3, cy, 'a.tex')], null, me);
    expect(rows.map((r) => [r.name, r.file])).toEqual([['Cy', 'a.tex'], ['Bob', 'b.tex'], ['Cy', null]]);
  });
});

describe('avatar refs', () => {
  it('build only this server\'s avatar route, never a URL a peer chose', async () => {
    const { avatarSrc } = await import('../../api');
    expect(avatarSrc('KQJrqeGCtGxo/19a7f3c2b10')).toBe('/api/users/KQJrqeGCtGxo/avatar?v=19a7f3c2b10');
    for (const bad of ['https://tracker.example/p.png', '../x/1', 'a/b/c', 'id/NOTHEX', '', 42, undefined]) expect(avatarSrc(bad)).toBeNull();
  });

  it('carry a peer\'s picture onto its row', () => {
    const rows = presenceRows([], [{ clientId: 1, ...bob, avatar: 'bob1/ab', file: 'a.tex' }], 'a.tex', me);
    expect(rows[0].avatar).toBe('bob1/ab');
  });
});

describe('editorIn', () => {
  it('names nobody who cannot be known to edit', () => {
    const rows = presenceRows([], [peer(1, bob, 'a.tex'), peer(2, cy, 'b.tex')], 'main.tex', me);
    const a = new Set(['a.tex']);
    expect(editorIn(a, rows, null)?.name).toBe('Bob');
    expect(editorIn(a, rows, [{ name: 'Bob' }])?.name).toBe('Bob');
    for (const people of [[], [{ name: 'Bob', canEdit: false as const }], [{ name: 'Bob' }, { name: 'Bob', canEdit: false as const }]]) expect(editorIn(a, rows, people)).toBeUndefined();
    expect(editorIn(new Set(['c.tex']), rows, null)).toBeUndefined();
  });
});
