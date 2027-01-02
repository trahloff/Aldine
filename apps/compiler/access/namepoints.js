'use strict';
/**
 * The points for and against letters side by side being one name, by the kinds of evidence of
 * nameevidence.js. Fitted on places in real papers that two readers judged, half of the papers
 * left out for the check (tools/accessible/findings/12.md): change none of them by hand.
 */
const START = 0;
const POINTS = {
  // the letters themselves
  'a capital first 3, line': 1,
  'can be spoken': 1,
  'capitals 3, line': 1,
  'small 3, line': 1,
  'a capital first 4, line': 0.5,
  'a capital first 5+, line': 0.5,
  'capitals 2, line': 0.5,
  'capitals 3, index': 0.5,
  'small 3, index': 0.5,
  'small 5+, index': 0.5,
  'small 5+, line': 0.5,
  'i behind e raised': -0.5,
  'small 2, index': -0.5,
  'small 2, line': -0.5,
  'small 4, line': -0.5,
  'mixed 3, line': -1,
  'small before capitals 2, index': -1,
  'D, T or B before a letter': -1.5,
  'in the order of the alphabet': -1.5,
  'small before capitals 2, line': -1.5,
  // what is known of them
  'a function, line': 1.5,
  'a group': 1.5,
  'a function, call': 1,
  'a function, index': 1,
  'a known short form, capitals': 1,
  'a unit behind a number': 1,
  'a unit, no number before it': 1,
  'a word of indices': 1,
  'a known short form, other': 0.5,
  'the ending of an ordinal': 0.5,
  // the same letters in the text
  'in the text, long': 1.5,
  'often in the text, long': 1.5,
  'a small word of the text': 1,
  'in the text, short': 1,
  'often in the text, short': 1,
  'in a heading or caption': 0.5,
  'in a title that is cited': 0.5,
  'in brackets in the text': 0.5,
  // words that begin with them, or whose first letters they are
  'begins a word close by, short': 2,
  'first letters of words close by': 1.5,
  'begins a word close by, long': 1,
  'begins a word of the sentence, short': 1,
  'begins words of the paper, long': 1,
  'begins a word of the sentence, long': 0.5,
  'begins words of the paper, short': 0.5,
  'first letters of words of the sentence': 0.5,
  'letters of a word close by, in order': 0.5,
  // each letter by itself
  'no letter alone, index': 0.5,
  'no letter alone, line': 0.5,
  'no letter by itself in the text, line': 0.5,
  'no letter in other rows, index': 0.5,
  'no letter in other rows, line': 0.5,
  'some letters alone, line': 0.5,
  'some letters as an index, index': 0.5,
  'some letters in other rows, index': 0.5,
  'some letters in other rows, line': 0.5,
  'a letter of it alone at the same base': -0.5,
  'all letters alone, index': -0.5,
  'all letters as an index, index': -0.5,
  'each letter by itself in the text, line': -0.5,
  'each letter often alone, index': -0.5,
  'each letter often alone, line': -0.5,
  'each letter with an index of its own elsewhere': -0.5,
  'its letters with a sign or a gap between elsewhere': -0.5,
  'letters of places, line': -0.5,
  'more often than any of its letters alone': -0.5,
  'other letters alone at the same base': -0.5,
  'all letters alone, line': -1,
  'all letters in other rows, index': -1,
  'all letters in other rows, line': -1,
  'letters of places, index': -1,
  'the last letter with an index elsewhere too': -1,
  // other letters side by side
  'names at the same base': 1.5,
  'at the other kind of place too, line': 0.5,
  'at the other kind of place too, index': -0.5,
  'turned round too': -0.5,
  'more with another letter': -1,
  'one with another letter': -1,
  'other letters side by side at the same base': -1,
  // how they stand
  'five times or more': 0.5,
  'a number before it': -0.5,
  'an article before it': -0.5,
  'once': -0.5,
  'the text goes on to explain it': -0.5,
};

/** From here on letters are told as one name: a product so in fewer than one of a hundred papers. */
const NAME = 3;
/** From here on an author is asked. */
const DOUBT = -1.5;

const pointsOf = (kinds) => kinds.reduce((sum, kind) => sum + (POINTS[kind] || 0), START);

module.exports = { DOUBT, NAME, pointsOf };
