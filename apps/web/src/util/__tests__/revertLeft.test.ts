import { describe, it, expect } from 'vitest';
import { ApiError, type LeftPlace } from '../../api';
import { findLeft, isWholeFile, leftOf, opens, revertLeft, shownText, whyLeft } from '../revertLeft';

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

const why = (p: LeftPlace, others: LeftPlace[] = [], back = false) => whyLeft(p, { places: [p, ...others], back });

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
    expect(why(place({ text: 'higher', back: 'low' }))).toBe('This passage was edited since. Before the change: “low”');
    expect(why(place({ why: 'near', text: 'higher', back: 'low' }))).toBe('Text in or beside this paragraph was edited, moved or taken out since. Before the change: “low”');
    expect(why(place({ why: 'edited', text: '', back: 'low' }))).toBe('Text in or beside this paragraph was edited, moved or taken out since. Before the change: “low”');
    expect(why(place({ why: 'not-back', back: 'low' }))).toBe('This, or something very like it, was moved, taken out or written since, so not put back: “low”');
    expect(why(place({ why: 'needed' }))).toBe('Text that stays uses it, or may need it');
    expect(isWholeFile(place({ why: 'file-changed' }))).toBe(true);
    expect(isWholeFile(place({ text: 'higher' }))).toBe(false);
  });
  it('says it the other way round when a revert was taken back', () => {
    expect(revertLeft([place({})], { did: 'The edits are back', failed: 'No', back: true }).body).toContain('Everything else was brought back.');
    expect(revertLeft([place({})], { did: 'The edits are reverted', failed: 'No' }).body).toContain('Everything else was taken back.');
    expect(why(place({ text: 'lowest', back: 'high' }), [], true)).toBe('This passage was edited since. Before the revert: “high”');
    expect(why(place({ text: 'lowest' }), [], true)).toBe('This passage was edited since. The revert had put this text back');
    expect(why(place({ why: 'moved', text: 'low' }), [], true)).toBe('Moved or written here since the revert');
  });
  it('does not open a file that is not there, and says why it is not', () => {
    const gone = (why: LeftPlace['why']) => place({ file: 'intro.tex', why, missing: true });
    expect([opens(gone('not-back')), opens(place({ why: 'file-gone' })), opens(place({}))]).toEqual([false, false, true]);
    expect(why(gone('not-back'))).toBe('This file was deleted and is not put back: its text, or something very like it, was moved, taken out or written elsewhere since');
    expect(why(gone('file-taken'))).toBe('This file was deleted and is not put back: a file or folder that is there now is in its way');
    expect(why(gone('together'), [place({})])).toBe('This file was deleted and is not put back: it belongs together with another place in this list');
    expect(revertLeft([gone('not-back')], { failed: 'No' }).body).not.toContain('Choose a place');
  });
  it('names what a place belongs to, and marks text that goes on', () => {
    expect(why(place({ why: 'together', text: 'x' }), [place({})])).toBe('It belongs together with another place in this list');
    expect(why(place({ why: 'together', text: 'x' }))).toBe('It belongs together with other text that stays');
    expect(why(place({ why: 'together', back: 'Tides', cut: { back: true } }), [place({})])).toBe('It belongs together with another place in this list. Not put back: “Tides…”');
    expect([shownText(place({ text: 'Tides', cut: { text: true } })), shownText(place({ text: 'Tides' }))]).toEqual(['Tides…', 'Tides']);
  });
});
