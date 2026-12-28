import { describe, expect, it } from 'vitest';
import { trackedText } from '../tracked';

describe('trackedText', () => {
  it('says what a tracked change took out, put in, and where the gone part stood', () => {
    expect(trackedText('insert', 'new words', '')).toEqual({ out: '', put: 'new words', at: 0 });
    expect(trackedText('replace', 'good', 'bad')).toEqual({ out: 'bad', put: 'good', at: 0 });
    expect(trackedText('delete', 'here', 'here and there')).toEqual({ out: ' and there', put: '', at: 4 });
    expect(trackedText('delete', 'after', 'gone after')).toEqual({ out: 'gone ', put: '', at: 0 });
    expect(trackedText('delete', 'aa', 'aaa'), 'a repeated letter is counted once').toEqual({ out: 'a', put: '', at: 2 });
    expect(trackedText('delete', '', 'all of it'), 'in an empty file').toEqual({ out: 'all of it', put: '', at: 0 });
  });
});
