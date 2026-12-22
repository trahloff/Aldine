import { describe, expect, it } from 'vitest';
import { foldedReplies } from '../replyFold';

const NOW = Date.parse('2026-06-30T12:00:00Z');
const reply = (days: number, mentions?: string[]) => ({ author: 'Bob', body: 'x', createdAt: new Date(NOW - days * 86_400_000).toISOString(), mentions });
const old = (n: number) => Array.from({ length: n }, () => reply(30));

describe('foldedReplies', () => {
  it('leaves a thread of up to eight replies whole, and the newest four of a longer one', () => {
    for (const n of [0, 1, 4, 8]) expect(foldedReplies(old(n), 'me', NOW)).toBe(0);
    expect(foldedReplies(old(9), 'me', NOW)).toBe(5);
    expect(foldedReplies(old(40), undefined, NOW)).toBe(36);
  });

  it('folds only replies older than 14 days', () => {
    expect(foldedReplies([...old(3), ...Array.from({ length: 20 }, () => reply(13.9))], 'me', NOW)).toBe(3);
    expect(foldedReplies(Array.from({ length: 20 }, () => reply(14)), 'me', NOW)).toBe(0);
    expect(foldedReplies(Array.from({ length: 20 }, () => reply(14.1)), 'me', NOW)).toBe(16);
    expect(foldedReplies(Array.from({ length: 20 }, () => ({ ...reply(0), createdAt: '' })), 'me', NOW)).toBe(0);
  });

  it('stops at a reply that mentions the reader, not at one that mentions someone else', () => {
    const thread = [...old(6), reply(30, ['you']), ...old(3), reply(30, ['you', 'me']), ...old(20)];
    expect(foldedReplies(thread, 'me', NOW)).toBe(10);
    expect(foldedReplies(thread, 'you', NOW)).toBe(6);
    expect(foldedReplies(thread, undefined, NOW)).toBe(27);
  });
});
