/**
 * Compares two PDFs (compare.js) in a process of its own. The pages of a
 * book as pictures are gigabytes, and each lot of them has V8 look for
 * garbage: in the writer's process it went through every letter of the book
 * each time, which took three times as long as the comparison. The writer
 * starts it, so it has the writer's confinement and limits. Reads
 * { original, tagged, standIns } from its input, as JSON, and prints { pages }
 * or { tooLarge: true }. Any other end is an error.
 */
const fs = require('fs');
const { compare, TooLarge } = require('./compare.js');

const { original, tagged, standIns } = JSON.parse(fs.readFileSync(0, 'utf8'));
compare(original, tagged, standIns).then((pages) => ({ pages }), (err) => {
  if (err instanceof TooLarge) return { tooLarge: true };
  throw err;
}).then((answer) => fs.writeSync(1, JSON.stringify(answer)), (err) => { console.error(err); process.exitCode = 1; });
