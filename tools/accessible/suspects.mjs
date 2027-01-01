// One notation told in two ways in one paper: the rarer way is a suspect.
//
//   node tools/accessible/suspects.mjs APPS LIST [KIND]
//
// APPS is the folder `apps` of the writer to try. LIST is a file with a paper on
// each line: NAME DIR ROOT [BUILT], where DIR holds the source, ROOT names its
// main file, and BUILT, or else DIR, holds the PDF and its record as P.pdf and
// P.record, main.pdf and main.record, or pdf and record. KIND keeps one kind of
// finds: sign, power, letter, accent or formula, a whole formula told in two ways.
//
// What a sign, a letter or a script is told as goes by its neighbours and by
// the words around it, so one paper may well say both; but where a paper has a
// notation forty times as one thing and twice as another, the two are worth
// reading. No other text is needed for it. Each find is told with the formulas it
// stands in; read those, and not the counts.
import fs from 'node:fs';
import { createRequire } from 'node:module';

const [, , apps, list, kind = ''] = process.argv;
if (!list) { console.error('usage: suspects.mjs APPS LIST [sign|power|letter|accent|formula]'); process.exit(2); }
const require = createRequire(`${fs.realpathSync(apps)}/compiler/x.js`);
const { tag } = require('./access/tag.js');
const { each } = require('./access/elements.js');
const { speech } = require('./access/speech.js');

/** Signs that have one word in all papers, or whose words depend on nothing. */
const PLAIN = /^[-=+−,.;<>≤≥()[\]{}…⋯′∈∉∞∀∃]$/;
/** At most so many of the common way for one of the rare one; both ways equally often are two uses. */
const RARE = 0.34;
const SHOWN = 3;

const highOf = (x) => (x.type === 'msup' ? x.script : x.type === 'msubsup' ? x.high : null);
const isLeaf = (x) => /^m[ino]$/.test(x?.type || '');
const partsOf = (x) => [...(x.kids || []), ...['base', 'script', 'low', 'high', 'top', 'bottom', 'before', 'to'].map((k) => x[k]), ...(x.rows || []).flat()].filter((y) => y && typeof y === 'object');

/** A formula as it is written, without what it is told as. */
const written = (x) => (!x ? '' : `${/^m(sub|sup|subsup|over|under|underover|frac)$/.test(x.type) ? x.type.slice(1) : ''}${x.text ?? ''}${x.face && x.face !== 'it' ? `:${x.face}` : ''}${x.kids ? `(${x.kids.filter((k) => k.type !== 'mspace').map(written).join(' ')})` : ''}${x.rows ? `[${x.rows.map((r) => r.map(written).join('&')).join(';')}]` : ''}${['base', 'script', 'low', 'high', 'top', 'bottom', 'before', 'to'].map((k) => (x[k] && typeof x[k] === 'object' ? `<${k[0]}${written(x[k])}>` : '')).join('')}`);
/** [kind, what is written, how it is told, its own words] of all in a formula that has more than one way. */
function* readings(x) {
  if (x.type === 'mo' && !PLAIN.test(x.text || '')) yield ['sign', x.text, x.said || speech({ type: 'mo', text: x.text })];
  if (x.type === 'mi' && x.text) yield ['letter', `${x.text}${x.upright ? ' upright' : ''}${x.face ? ` ${x.face}` : ''}`, x.said || speech({ ...x })];
  if (/^m(over|under)$/.test(x.type) && isLeaf(x.base) && x.script?.text) { const words = speech(x); const own = speech(x.base); yield ['accent', `${x.type === 'mover' ? 'over' : 'under'} ${x.script.text}`, words.replace(own, '…'), words]; }
  const high = highOf(x);
  if (high && isLeaf(high) && isLeaf(x.base) && !high.mark) {
    const words = speech(x);
    const how = /\b(?:squared|cubed)\b| to the /.test(words) ? 'a power' : / superscript /.test(words) ? 'superscript' : null;
    const index = x.type === 'msubsup' ? ' with an index' : '';
    if (how) yield ['power', `${x.base.text}^${high.text}${index}`, how, words];
    // x^k and y^k, and x^k and x^m, are often one notation
    if (how && high.type === 'mi') yield ['power', `…^${high.text}`, how, words];
    if (how && !/^[)\]}⟩|‖]$/.test(x.base.text)) yield ['power', `${x.base.text}^${high.type === 'mn' ? '(number)' : '(letter)'}${index}`, how, words];
  }
  for (const y of partsOf(x)) yield* readings(y);
}

for (const line of fs.readFileSync(list, 'utf8').split('\n').filter(Boolean)) {
  const [name, dir, rootFile, built = dir] = line.split(/\s+/);
  const [pdf, record] = [['P.pdf', 'P.record'], ['main.pdf', 'main.record'], ['pdf', 'record']].find((files) => files.every((file) => fs.existsSync(`${built}/${file}`))) || [];
  if (!pdf) { console.log(`${name}: not built`); continue; }
  const ways = new Map(); // what is written → how it is told → the formulas
  try {
    const { web } = tag({ pdf: fs.readFileSync(`${built}/${pdf}`), record: fs.readFileSync(`${built}/${record}`), dir, rootFile, fonts: process.env.FONTS || '/nonexistent', glyphs: process.env.GLYPHS || null });
    each(web.doc, (x) => {
      if (!x.tree) return;
      const whole = written(x.tree);
      for (const [of, text, told, part] of [...readings(x.tree), ...(whole.length > 3 && whole.length < 400 ? [['formula', whole, x.alt]] : [])]) {
        if (kind && of !== kind) continue;
        const key = `${of} ${text}`;
        if (!ways.has(key)) ways.set(key, new Map());
        if (!ways.get(key).has(told)) ways.get(key).set(told, []);
        ways.get(key).get(told).push(part ? `${part}   in: ${x.alt}` : x.alt);
      }
    });
  } catch (error) { console.log(`${name}: no words, ${error.message.slice(0, 100)}`); continue; }
  for (const [key, told] of ways) {
    const [common, ...rest] = [...told].sort((a, b) => b[1].length - a[1].length);
    // "superscript" is true of a power too, so only a power among names is a suspect
    const rare = rest.filter(([how, all]) => key.startsWith('formula ') || (all.length <= RARE * common[1].length && how !== 'superscript'));
    if (!rare.length) continue;
    console.log(`${name}  ${key}  "${common[0]}" ${common[1].length}`);
    for (const [how, all] of rare) {
      console.log(`    "${how}" ${all.length}`);
      for (const alt of [...new Set(all)].slice(0, SHOWN)) console.log(`        ${alt.length > 260 ? `${alt.slice(0, 260)} …` : alt}`);
    }
  }
}
