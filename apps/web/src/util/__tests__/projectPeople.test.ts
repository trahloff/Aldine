import { describe, expect, it } from 'vitest';
import type { Comment } from '../../api';
import { unknownPeople } from '../projectPeople';

const c = (over: Partial<Comment>): Comment => ({ id: 'x', branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: '', body: '', resolved: false, createdAt: '', replies: [], ...over });
const people = [{ id: 'ada', name: 'Ada' }];

describe('unknownPeople', () => {
  it('names everyone the comments, replies and the page show and the list lacks', () => {
    expect(unknownPeople(people, [
      c({ authorId: 'ada', mentions: ['bea'], assignee: { id: 'cem', name: 'Cem', at: '' } }),
      c({ authorId: 'dag', replies: [{ author: 'Eva', authorId: 'eva', body: '', createdAt: '', mentions: ['ada', 'bea'] }] }),
    ], [{ name: 'Ada' }, { name: 'Finn' }, { name: 'Claude', isAgent: true }])).toEqual(['id:cem', 'id:bea', 'id:dag', 'id:eva', 'name:Finn']);
  });
  it('is empty when all are known, and for comments without an account', () => {
    expect(unknownPeople(people, [c({ authorId: 'ada' }), c({ author: 'Guest' })], [{ name: 'Ada' }])).toEqual([]);
  });
});
