import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment, DecisionAnswer } from '../../api';

const KEY = 'aldine.decisionDrafts';
let kept: Map<string, string>;
/** The module as a page just loaded sees it. */
const load = async () => { vi.resetModules(); return import('../decisionDrafts'); };
const c = (answer?: Partial<DecisionAnswer>, resolved = !!answer): Comment => ({
  id: 'x', branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: 'Claude', body: '', resolved, createdAt: '', replies: [],
  decision: { question: 'Which?', options: [{ label: 'A' }, { label: 'B' }], ...(answer ? { answer: { text: 'A', by: 'Bea', byId: 'bea', at: 't1', ...answer } } : {}) },
});
const draft = { pick: 'own' as const, own: 'Both ', reason: '', begun: '' };

describe('decision drafts', () => {
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('window', { sessionStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } } });
  });
  it('are kept for the next page, by project, decision and person, until cleared', async () => {
    let m = await load();
    m.setDraft(m.draftKey('p', 'x', 'ada'), draft);
    expect(new Set([m.draftKey('p', 'x', 'ada'), m.draftKey('p', 'x', 'bea'), m.draftKey('p', 'x'), m.draftKey('q', 'x', 'ada'), m.draftKey('p', 'y', 'ada')]).size).toBe(5);
    m = await load();
    m.setDraft(m.draftKey('p', 'y', 'ada'), draft);
    expect(Object.keys(JSON.parse(kept.get(KEY)!))).toHaveLength(2);
    m.setDraft(m.draftKey('p', 'y', 'ada'), null);
    expect(Object.keys(JSON.parse(kept.get(KEY)!))).toEqual([m.draftKey('p', 'x', 'ada')]);
    m.clearDecisionDrafts();
    expect(kept.has(KEY)).toBe(false);
  });
  it('ignores what it cannot read', async () => {
    kept.set(KEY, '{"k":{"pick":"own"}}');
    const m = await load();
    m.setDraft('a', draft);
    expect(Object.keys(JSON.parse(kept.get(KEY)!))).toEqual(['a']);
  });
  it('are overtaken by an answer or a close since, but not by their own arrival', async () => {
    const { draftOvertaken: over, draftSent } = await load();
    expect(over(c(), draft, 'ada')).toBe(false);
    expect(over(c({}), undefined, 'ada')).toBe(false);
    expect(over(c({}), draft, 'ada')).toBe(true);
    expect(over(c(undefined, true), draft, 'ada')).toBe(true);
    expect(over(c({}), { ...draft, begun: 't1' }, 'ada')).toBe(false); // changing that answer
    expect(over(c({ at: 't2' }), { ...draft, begun: 't1' }, 'ada')).toBe(true);
    expect(draftSent(c({ text: 'Both', byId: 'ada' }), draft, 'ada')).toBe(true);
    expect(over(c({ text: 'Both', byId: 'ada' }), draft, 'ada')).toBe(false);
    expect(over(c({ text: 'Both' }), draft, 'ada')).toBe(true); // the same words, from someone else
    expect(over(c({ text: 'Both', byId: 'ada', reason: 'x' }), draft, 'ada')).toBe(true);
  });
});
