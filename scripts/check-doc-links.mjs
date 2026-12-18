#!/usr/bin/env node
// Relative links in the README and the docs must point at files that exist,
// and a #fragment into a Markdown file must name one of its headings. GitHub
// renders a broken relative link as a 404 with no warning, and moving a file
// or renaming a heading breaks links in files nobody opened in the same PR.
// External links (http, mailto) are not fetched: that needs the network and
// fails on other people's outages.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mdIn = (dir) => readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.md')).map((f) => path.join(dir, f));
const files = [
  'README.md', 'CHANGELOG.md',
  ...['CONTRIBUTING.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'CLA.md', 'TRADEMARK.md'],
  ...['.github', 'docs', 'deploy', 'plugins', 'templates'].flatMap((d) => existsSync(path.join(root, d)) ? mdIn(d) : []),
].filter((f) => existsSync(path.join(root, f)));

/** GitHub's heading id: lower case, punctuation other than - and _ dropped,
 *  spaces to hyphens; a repeated heading gets -1, -2, … */
function anchorsOf(text) {
  const seen = new Map();
  const out = new Set();
  let fence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence) continue;
    const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const plain = m[1].replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/[`*_~]/g, (c) => (c === '_' ? '_' : ''));
    const base = plain.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  for (const m of text.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) out.add(m[1]);
  return out;
}

/** Link targets outside code: Markdown links and images, and src/srcset/href
 *  attributes of inline HTML. */
function targetsOf(text) {
  const out = [];
  let fence = false;
  text.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return; }
    if (fence || /^( {4}|\t)/.test(line)) return;
    const code = line.replace(/`[^`]*`/g, '');
    for (const m of code.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) out.push([m[1], i + 1]);
    for (const m of code.matchAll(/^\s*\[[^\]]+\]:\s*(\S+)/g)) out.push([m[1], i + 1]);
    for (const m of code.matchAll(/\b(?:src|srcset|href)="([^"]+)"/g)) out.push([m[1], i + 1]);
  });
  return out;
}

const anchorCache = new Map();
const anchorsFor = (abs) => {
  if (!anchorCache.has(abs)) anchorCache.set(abs, anchorsOf(readFileSync(abs, 'utf8')));
  return anchorCache.get(abs);
};

const problems = [];
let checked = 0;
for (const file of files) {
  const abs = path.join(root, file);
  for (const [target, line] of targetsOf(readFileSync(abs, 'utf8'))) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('//')) continue;
    checked++;
    const [rawPath, frag] = target.split('#');
    const rel = decodeURIComponent(rawPath);
    const dest = rel ? (rel.startsWith('/') ? path.join(root, rel) : path.resolve(path.dirname(abs), rel)) : abs;
    // Above the repository root is github.com itself (SECURITY.md's
    // ../../security/advisories/new), which only the web UI resolves.
    if (path.relative(root, dest).startsWith('..')) continue;
    if (!existsSync(dest)) { problems.push(`${file}:${line}: ${target}: no such file`); continue; }
    if (frag && dest.endsWith('.md') && statSync(dest).isFile() && !anchorsFor(dest).has(frag.toLowerCase())) {
      problems.push(`${file}:${line}: ${target}: no heading with id "${frag}"`);
    }
  }
}

if (problems.length) {
  console.error(`check-doc-links: ${problems.length} broken relative link(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`check-doc-links: ${checked} relative links in ${files.length} files resolve`);
