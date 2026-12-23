import { describe, expect, it } from 'vitest';
import { matchPeople, mentionParts, mentionQuery, mentionsIn } from '../../components/MentionTextarea';

const people = [{ id: 'a', name: 'Ada Lovelace' }, { id: 'b', name: 'Bea Reviewer' }, { id: 'c', name: 'Al' }];

describe('mentionQuery', () => {
  it('is the text after an @ at the start or after a space, up to the caret', () => {
    expect(mentionQuery('@ad', 3)).toEqual({ start: 0, query: 'ad' });
    expect(mentionQuery('hi @Ada Lo', 10)).toEqual({ start: 3, query: 'Ada Lo' });
    expect(mentionQuery('hi @', 4)).toEqual({ start: 3, query: '' });
  });
  it('is nothing inside an address, across a line break, or past three words', () => {
    expect(mentionQuery('mail ada@example', 16)).toBeNull();
    expect(mentionQuery('@Ada\nnext', 9)).toBeNull();
    expect(mentionQuery('@one two three four', 19)).toBeNull();
  });
});

describe('matchPeople', () => {
  it('matches the name or any word of it from its start, ignoring case', () => {
    expect(matchPeople(people, 'lov').map((p) => p.id)).toEqual(['a']);
    expect(matchPeople(people, 'a').map((p) => p.id)).toEqual(['a', 'c']);
    expect(matchPeople(people, '').length).toBe(3);
    expect(matchPeople(people, 'view')).toEqual([]);
  });
});

describe('mentionsIn', () => {
  it('names the people whose @Name the text carries', () => {
    expect(mentionsIn('ping @Bea Reviewer and @Ada Lovelace', people)).toEqual(['a', 'b']);
    expect(mentionsIn('Ada Lovelace without the at', people)).toEqual([]);
    expect(mentionsIn('@Alice is someone else', people)).toEqual([]);
    expect(mentionsIn('thanks @Al.', people)).toEqual(['c']);
  });
  it('takes the longest name at each place', () => {
    const alike = [{ id: 's', name: 'Zoë' }, { id: 'l', name: 'Zoë Lovelace' }, { id: 'd', name: 'Zoë L.' }];
    expect(mentionsIn('@Zoë Lovelace please', alike)).toEqual(['l']);
    expect(mentionsIn('@Zoë Lovelace and @Zoë', alike)).toEqual(['s', 'l']);
    expect(mentionsIn('@Zoë L. please', alike)).toEqual(['d']);
    expect(mentionsIn('Thanks, @Zoë.', alike)).toEqual(['s']);
    expect(mentionsIn('@Zoëlle', alike)).toEqual([]);
    expect(mentionsIn('@Zoë Lovelace'.normalize('NFD'), alike)).toEqual(['l']);
  });
});

describe('mentionParts', () => {
  const alike = [{ id: 's', name: 'Zoë' }, { id: 'l', name: 'Zoë Lovelace' }];
  const marked = (text: string, ids: string[]) => mentionParts(text, ids, alike).filter((p) => p.marked).map((p) => p.text);
  it('marks whole names of the people mentioned, and keeps the text', () => {
    expect(marked('@Zoë Lovelace and @Zoë', ['s', 'l'])).toEqual(['@Zoë Lovelace', '@Zoë']);
    expect(marked('@Zoë Lovelace and @Zoë', ['s'])).toEqual(['@Zoë']);
    expect(marked('@Zoëlle', ['s'])).toEqual([]);
    expect(mentionParts('Hi @Zoë Lovelace!', ['l'], alike).map((p) => p.text).join('')).toBe('Hi @Zoë Lovelace!');
  });
});
