import { describe, it, expect } from 'vitest';
import { ApiError, type LeftPlace } from '../../api';
import { findLeft, isWholeFile, leftOf, revertLeft, whyLeft } from '../revertLeft';

const place = (p: Partial<LeftPlace>): LeftPlace => ({ file: 'main.tex', line: 1, text: '', back: '', why: 'edited', ...p });

describe('findLeft', () => {
  const doc = 'one\ntwo high\nthree\nfour high\n';
  it('finds the words nearest to the line they were on', () => {
    expect(findLeft(doc, place({ line: 2, text: 'high' }))).toEqual({ line: 2, at: 8 });
    expect(findLeft(doc, place({ line: 3, text: 'high' }))).toEqual({ line: 2, at: 8 });
    expect(findLeft(`new\n${doc}`, place({ line: 4, text: 'four high' }))).toEqual({ line: 5, at: 23 });
  });
  it('goes to the line when the words are gone or there are none', () => {
    expect(findLeft(doc, place({ line: 3, text: 'nowhere' }))).toEqual({ line: 3 });
    expect(findLeft(doc, place({ line: 4 }))).toEqual({ line: 4 });
    expect(findLeft('x', place({ line: 9 }))).toEqual({ line: 1 });
  });
});

describe('what a revert left', () => {
  it('counts the places and says whether anything was taken back', () => {
    expect(revertLeft([place({})], { did: 'The edits are reverted', failed: 'No' }).title).toBe('The edits are reverted, except in 1 place');
    expect(revertLeft([place({}), place({})], { failed: 'Could not undo it' })).toMatchObject({ title: 'Could not undo it', body: expect.stringContaining('nothing was changed') });
  });
  it('reads the places from a refusal only', () => {
    const left = [place({})];
    expect(leftOf(new ApiError('Could not revert', 409, undefined, undefined, { left }))).toEqual(left);
    expect(leftOf(new ApiError('Could not revert', 409))).toBeNull();
    expect(leftOf(new Error('x'))).toBeNull();
  });
  it('quotes what stood there before', () => {
    expect(whyLeft(place({ text: 'higher', back: 'low' }))).toBe('This passage was edited since. Before the change: “low”');
    expect(whyLeft(place({ why: 'near', text: 'higher', back: 'low' }))).toBe('Text in or beside this paragraph was edited, moved or taken out since. Before the change: “low”');
    expect(whyLeft(place({ why: 'edited', text: '', back: 'low' }))).toBe('Text in or beside this paragraph was edited, moved or taken out since. Before the change: “low”');
    expect(whyLeft(place({ why: 'not-back', back: 'low' }))).toBe('This, or something very like it, was moved, taken out or written since, so not put back: “low”');
    expect(whyLeft(place({ why: 'needed' }))).toBe('Text that stays uses it, or may need it');
    expect(isWholeFile(place({ why: 'file-changed' }))).toBe(true);
    expect(isWholeFile(place({ text: 'higher' }))).toBe(false);
  });
});
