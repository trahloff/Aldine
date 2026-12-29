/**
 * Takes the drawings of the letters out of the main.pdf of the folders named
 * (or of all): five sixths of their bytes, which no test here looks at. Run it
 * after build.sh. A Type 1 font keeps the part in plain text, with its names.
 *   node apps/server/test/fixtures/accessible/lighten.mjs [FOLDER…]
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const { Pdf, Stream } = createRequire(import.meta.url)(path.join(here, '../../../../compiler/access/pdf.js'));

/** Papers whose tests need the letters: their widths, or the picture of a page. */
const WHOLE = new Set(['boxes', 'book', 'broken', 'figures', 'german', 'headings']);

for (const paper of process.argv.length > 2 ? process.argv.slice(2) : fs.readdirSync(here)) {
  const file = path.join(here, paper, 'main.pdf');
  if (WHOLE.has(paper) || !fs.existsSync(file)) continue;
  const bytes = fs.readFileSync(file);
  const pdf = new Pdf(bytes);
  let changed = false;
  for (let n = 1; n <= pdf.last; n++) {
    let descriptor;
    try { descriptor = pdf.object(n); } catch { continue; }
    if (!(descriptor instanceof Map)) continue;
    const font = pdf.get(descriptor.get('FontFile'));
    if (!(font instanceof Stream) || !pdf.get(font.dict.get('Length2'))) continue;
    const length = pdf.get(font.dict.get('Length1'));
    pdf.setData(font, Buffer.from(pdf.data(font).subarray(0, length)));
    font.dict.set('Length2', 0);
    font.dict.set('Length3', 0);
    changed = true;
  }
  if (changed) fs.writeFileSync(file, pdf.save(/^%PDF-(\d\.\d)/.exec(bytes.latin1Slice(0, 8))[1]));
}
