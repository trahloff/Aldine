import { describe, expect, it } from 'vitest';
import type { Comment, Decision } from '../../api';
import { byBlocking, isFor, isOpenDecision, waitsOn } from '../decisions';
import { recordNote } from '../../components/DecisionBody';

const c = (over: Partial<Comment>, decision?: Partial<Decision>): Comment => ({
  id: 'x', branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: 'Claude (for Ada)', body: '', resolved: false,
  createdAt: '2026-12-01T10:00:00.000Z', replies: [], ...over,
  ...(decision ? { decision: { question: 'Which?', options: [{ label: 'A' }, { label: 'B' }], ...decision } } : {}),
});
const answer = { text: 'A', by: 'Ada', at: '2026-12-02T10:00:00.000Z' };

describe('open decisions', () => {
  it('are open until answered or closed, whatever the text says', () => {
    expect(isOpenDecision(c({}, {}))).toBe(true);
    expect(isOpenDecision(c({ body: 'Decided: A' }, { question: 'Decided by Ada: A' }))).toBe(true);
    expect(isOpenDecision(c({ resolved: true }, {}))).toBe(false);
    // reopened by a release that knows no decisions: still decided
    expect(isOpenDecision(c({}, { answer }))).toBe(false);
    expect(isOpenDecision(c({}))).toBe(false);
  });
  it('come with the most blocking first, then the oldest', () => {
    const list = [c({ id: 'new', createdAt: '2026-12-03T00:00:00.000Z' }, {}), c({ id: 'old' }, {}), c({ id: 'two', createdAt: '2026-12-04T00:00:00.000Z' }, { waiting: ['a', 'b'] })];
    expect(list.sort(byBlocking).map((x) => x.id)).toEqual(['two', 'old', 'new']);
  });
  it('wait on whoever may decide, unless they asked or someone else has it', () => {
    expect(waitsOn(c({}, {}), 'ada', true)).toBe(true);
    expect(waitsOn(c({}, {}), 'ada', false)).toBe(false);
    expect(waitsOn(c({ authorId: 'ada' }, {}), 'ada', true)).toBe(false);
    expect(waitsOn(c({ assignee: { id: 'bea', name: 'Bea', at: '' } }, {}), 'ada', true)).toBe(false);
    expect(waitsOn(c({ assignee: { id: 'vic', name: 'Vic', at: '' }, assigneeCannotDecide: true }, {}), 'ada', true)).toBe(true);
    expect(waitsOn(c({ assignee: { id: 'vic', name: 'Vic', at: '' }, assigneeCannotDecide: true }, {}), 'ada', false)).toBe(false);
  });
});

describe('a mention', () => {
  const reply = (authorId: string | undefined, mentions: string[] = []) => ({ author: 'x', authorId, body: '', createdAt: '', mentions });
  it('waits until the person mentioned has answered, and again after the next one', () => {
    const asked = { authorId: 'maren', replies: [reply('idris', ['judit'])] };
    expect(waitsOn(c(asked), 'judit', true)).toBe(true);
    expect(waitsOn(c({ ...asked, replies: [...asked.replies, reply('maren'), reply(undefined)] }), 'judit', true)).toBe(true);
    const answered = { ...asked, replies: [...asked.replies, reply('judit')] };
    expect(waitsOn(c(answered), 'judit', true)).toBe(false);
    expect(isFor(c(answered), 'judit', true)).toBe(true);
    expect(waitsOn(c({ ...answered, replies: [...answered.replies, reply('maren', ['judit'])] }), 'judit', true)).toBe(true);
    expect(waitsOn(c({ authorId: 'judit', mentions: ['judit'] }), 'judit', true)).toBe(false);
    expect(waitsOn(c({ ...answered, assignee: { id: 'judit', name: 'Judit', at: '' } }), 'judit', true)).toBe(true);
  });
});

describe('recordNote', () => {
  it('says what became of the row, and gives up on one a restart cut off', () => {
    const at = Date.parse(answer.at);
    expect(recordNote(answer, at)).toBeNull();
    expect(recordNote({ ...answer, record: 'added' }, at)).toBe('Added to DECISIONS.md.');
    expect(recordNote({ ...answer, record: 'added' }, at, 'draft')).toBe('Added to DECISIONS.md on draft.');
    expect(recordNote({ ...answer, record: 'pending' }, at + 1000)).toMatch(/^Being added/);
    expect(recordNote({ ...answer, record: 'pending' }, at + 120_000)).toMatch(/by hand/);
    expect(recordNote({ ...answer, record: 'failed' }, at)).toMatch(/by hand/);
  });
});
