import { describe, expect, it } from 'vitest';
import type { Comment } from '../../api';
import { answersInOrder, unknownPeople } from '../projectPeople';

const c = (over: Partial<Comment>): Comment => ({ id: 'x', branch: 'main', file: 'main.tex', anchor: { from: 0, to: 0, quote: '' }, author: '', body: '', resolved: false, createdAt: '', replies: [], ...over });
const people = [{ id: 'ada', name: 'Ada' }];

it('an older answer does not take the place of a later one', () => {
  const begin = answersInOrder(), first = begin(), second = begin(), third = begin();
  expect([second(), first(), third()]).toEqual([true, false, true]);
});

describe('unknownPeople', () => {
  it('names everyone the comments, replies and the page show and the list lacks', () => {
    expect(unknownPeople(people, [
      c({ authorId: 'ada', mentions: ['bea'], assignee: { id: 'cem', name: 'Cem', at: '' } }),
      c({ authorId: 'dag', replies: [{ author: 'Eva', authorId: 'eva', body: '', createdAt: '', mentions: ['ada', 'bea'] }] }),
    ], [[{ name: 'Ada' }, { name: 'Finn' }, { name: 'Claude', isAgent: true }], [{ name: 'Finn' }]])).toEqual(['id:cem', 'id:bea', 'id:dag', 'id:eva', 'name:1:Finn']);
  });
  it('is empty when all are known, and for comments without an account', () => {
    expect(unknownPeople(people, [c({ authorId: 'ada' }), c({ author: 'Guest' })], [[{ name: 'Ada' }], [{ name: 'Ada' }]])).toEqual([]);
  });
  it('names a second person of a known name, until both are known', () => {
    const two = [[{ name: 'Ada' }, { name: 'Ada' }]];
    expect(unknownPeople(people, [], two)).toEqual(['name:2:Ada']);
    expect(unknownPeople([...people, { id: 'ada2', name: 'Ada' }], [], two)).toEqual([]);
  });
});
