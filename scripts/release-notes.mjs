#!/usr/bin/env node
// Prints the GitHub Release text for one version: its CHANGELOG.md section,
// then links to the full changelog and the pull requests since the previous
// version. Usage: node scripts/release-notes.mjs 1.28.0 [owner/repo]
import { readFileSync } from 'node:fs';
import path from 'node:path';

const [version, repo = 'trahloff/Aldine'] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: release-notes.mjs <x.y.z> [owner/repo]');
  process.exit(1);
}
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const lines = readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split('\n');
const heading = /^## \[([^\]]+)\]/;
const start = lines.findIndex((l) => heading.exec(l)?.[1] === version);
if (start < 0) {
  console.error(`CHANGELOG.md has no "## [${version}]" section`);
  process.exit(1);
}
let end = lines.findIndex((l, i) => i > start && heading.test(l));
if (end < 0) end = lines.length;
const previous = end < lines.length ? heading.exec(lines[end])[1] : null;

// GitHub renders every newline in a release as a line break, so the
// changelog's wrapped list items are joined back into one line each.
const joined = [];
let fenced = false;
for (const line of lines.slice(start + 1, end)) {
  if (/^\s*```/.test(line)) fenced = !fenced;
  const prev = joined.length - 1;
  if (!fenced && /^ {2,}\S/.test(line) && !/^\s*([-*]|\d+\.) /.test(line) && prev >= 0 && joined[prev].trim() && !/^\s*```/.test(joined[prev])) {
    joined[prev] += ' ' + line.trim();
  } else joined.push(line);
}
// The changelog's ### headings sit one level below the release title.
// A link to a file in the repository leads nowhere from a release page.
const body = joined.join('\n').trim().replace(/^### /gm, '## ')
  .replace(/\]\((?![a-z]+:|#|\/)([^)\s]+)\)/gi, `](https://github.com/${repo}/blob/v${version}/$1)`);
const out = [body || 'Maintenance release: no changes you would notice. The pull requests below list what moved.', ''];
out.push(`**Install or upgrade:** [quick start](https://github.com/${repo}#quick-start) · [upgrading](https://github.com/${repo}/blob/v${version}/docs/STABILITY.md) · [full changelog](https://github.com/${repo}/blob/v${version}/CHANGELOG.md)`);
if (previous) out.push(`**Pull requests since ${previous}:** https://github.com/${repo}/compare/v${previous}...v${version}`);
console.log(out.join('\n'));
