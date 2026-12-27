// The built frontend carries compressed copies of its large files. The server
// falls back to the plain file without an error, so a build that stops
// writing them would only show as a slow first visit.
//   node scripts/check-web-dist.mjs [dist folder]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assets = path.join(process.argv[2] ?? 'apps/web/dist', 'assets');
const large = fs.readdirSync(assets)
  .filter((name) => /\.(js|mjs|css)$/.test(name) && fs.statSync(path.join(assets, name)).size > 10 * 1024);
const problems = [];
if (!large.some((name) => name.endsWith('.js'))) problems.push(`no scripts found in ${assets}`);
for (const name of large) {
  const source = fs.readFileSync(path.join(assets, name));
  for (const [ext, unpack] of [['br', zlib.brotliDecompressSync], ['gz', zlib.gunzipSync]]) {
    const copy = path.join(assets, `${name}.${ext}`);
    if (!fs.existsSync(copy)) problems.push(`${name}.${ext} is missing`);
    else if (!unpack(fs.readFileSync(copy)).equals(source)) problems.push(`${name}.${ext} is not a copy of ${name}`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`web build: ${large.length} files have their compressed copies`);
