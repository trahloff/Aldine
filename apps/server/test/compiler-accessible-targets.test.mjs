/**
 * A document's name tree of destinations is walked by calls. A deep one would
 * end those calls where nobody can name the depth (a failed job); counting the
 * depth refuses it cleanly instead. A cycle or shared node is already held off
 * by the seen-set, so this guards only the honest-looking deep chain.
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { check } from './assert.mjs';

const require = createRequire(import.meta.url);
const access = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../compiler/access');
const { Targets } = require(path.join(access, 'targets.js'));
const { Str } = require(path.join(access, 'pdf.js'));
const { TooDeep } = require(path.join(access, 'depth.js'));

const fakePdf = (dests) => ({ get: (v) => v, root: () => new Map([['Names', new Map([['Dests', dests]])]]) });

// a name tree 1500 deep, each node its own: no cycle, few names, just depth
let deep = new Map();
for (let k = 0; k < 1500; k++) deep = new Map([['Kids', [deep]]]);
let threw = null;
try { new Targets(fakePdf(deep), [], []).destinations(); } catch (err) { threw = err; }
check(threw instanceof TooDeep, 'a name tree nested too deeply is refused cleanly, not left to overflow the stack');

// a shallow tree is read as before
const child = new Map([['Names', [new Str(Buffer.from('a'), false), 42]]]);
const shallow = new Map([['Kids', [child]]]);
const names = new Targets(fakePdf(shallow), [], []).destinations();
check(names.get('a') === 42, 'a shallow name tree is read');

console.log('compiler-accessible-targets: ok');
