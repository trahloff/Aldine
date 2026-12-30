// Runs every test/*.test.mjs, each in its own process, in name order.
//
// The list is discovered rather than written into package.json: when two
// branches each added a test file, the single "test:unit" line conflicted and
// whoever resolved it kept one side's files. CI stayed green with fewer tests
// and nothing reported the loss. Integration and conformance suites use other
// suffixes on purpose (they need a network or a database) and are not run here.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort();
if (files.length === 0) {
  console.error('run-unit: no *.test.mjs files found in', dir);
  process.exit(1);
}
// --shard=2/4 runs every fourth file from the second on, as CI does on four
// runners: neighbours in name order test the same thing and take as long.
const shard = /^--shard=(\d+)\/(\d+)$/.exec(process.argv[2] ?? '');
if (process.argv[2] && !(shard && +shard[1] >= 1 && +shard[1] <= +shard[2])) {
  console.error('run-unit: takes --shard=<part>/<parts> and nothing else');
  process.exit(1);
}
const mine = shard ? files.filter((_, i) => i % shard[2] === shard[1] - 1) : files;
const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));

// Tests put recording stand-ins for latexmk, gs and the rest on PATH, which
// write their notes outside any project; compiler-confinement.test.mjs
// switches the confinement on for itself.
const env = { COMPILE_SANDBOX: 'off', ...process.env };

const failed = [];
for (const file of mine) {
  console.log(`\n=== ${file}`);
  const r = spawnSync(process.execPath, [tsx, path.join(dir, file)], { stdio: 'inherit', env });
  if (r.status !== 0) failed.push(file);
}
console.log(`\nrun-unit: ${mine.length - failed.length}/${mine.length} files passed${shard ? `, part ${shard[1]} of ${shard[2]}` : ''}`);
if (failed.length) {
  console.error('run-unit: failed:', failed.join(', '));
  process.exit(1);
}
