import { describe, expect, it } from 'vitest';
import { restAfter } from './replyDrafts';

describe('restAfter', () => {
  it.each([
    ['sent', 'sent', ''],
    ['sent', 'sent and more ', 'and more '],
    ['sent', 'first sent', 'first'],
    ['sent', 'first sent then', null],
    ['sent', ' sent ', ''],
    ['ok', 'Look again at this', null],
    ['ok', 'ok then ok', null],
    ['ok', 'Not a good book', null],
    ['Yes', 'Yesterday I did', null],
    ['Yes', 'Yes, and more', ', and more'],
    ['Schl', 'Schlüssel', null],
    ['Cafe', 'Cafe\u0301 first', null],
    ['1', '10 of them', null],
    ['好', '好的', null],
    ['Done.', 'Done. Next', 'Next'],
    ['sent', '', ''],
    ['sent', 'semt', null],
    ['sent', 'a sent sent b', null],
  ])('%j sent, %j in the box', (sent, now, rest) => expect(restAfter(sent, now)).toBe(rest));
});
