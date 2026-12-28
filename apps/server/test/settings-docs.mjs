/**
 * What deploy/README.md says about settings, and the sources that read them.
 * Shared by stable-settings.test.mjs and compose-settings.test.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from './assert.mjs';

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

/** The names in one row's first cell: `A`, `A=1`, `SMTP_HOST/PORT/USER`, `SES_FROM` + `AWS_REGION`. */
const namesIn = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/=\w+$/, '')).filter((s) => /^[A-Z][A-Z0-9_]*(\/[A-Z0-9_]+)*$/.test(s))
  .flatMap((s) => {
    const [head, ...tails] = s.split('/');
    const prefix = head.slice(0, head.lastIndexOf('_') + 1);
    return [head, ...tails.map((t) => prefix + t)];
  });

/** Every table of a document whose first column is headed "Variable", with the heading it stands under. */
export function settingsTables(file) {
  const tables = [];
  let heading = '', table = null, fenced = false;
  for (const line of fs.readFileSync(path.join(repo, file), 'utf8').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) continue;
    if (/^#/.test(line)) heading = line.replace(/^#+\s*/, '').trim();
    if (!line.startsWith('|')) { table = null; continue; }
    const first = line.split(/(?<!\\)\|/)[1].trim();
    if (!table) {
      table = { file, heading, names: [], variables: first === 'Variable' };
      if (table.variables) tables.push(table);
      continue;
    }
    if (!table.variables || /^:?-+:?$/.test(first)) continue;
    const found = namesIn(first);
    // An italic note in place of a name, like the per-repository token row.
    if (found.length === 0 && first.startsWith('*')) continue;
    check(found.length > 0, `cannot read a variable name from this row of ${file}, "${heading}": ${line.slice(0, 120)}`);
    table.names.push(...found);
  }
  return tables;
}

/** The main table of deploy/README.md, the one docs/STABILITY.md makes its promise about. */
export function stableSettings() {
  const table = settingsTables('deploy/README.md').find((t) => t.heading === 'All configuration');
  check(table, 'deploy/README.md has a table of variables under "## All configuration"');
  return table.names;
}

export function sources(dir, ext) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...sources(abs, ext));
    else if (ext.test(e.name)) out.push(abs);
  }
  return out;
}

/** Comment lines dropped: a variable named only in a comment is not read. */
export const codeOf = (file, comment) => fs.readFileSync(file, 'utf8').split('\n').filter((l) => !comment.test(l)).join('\n');
const joined = (files) => files.map((f) => codeOf(f, /^\s*(\/\/|\/\*|\*)/)).join('\n');
export const serverCode = joined(sources(path.join(repo, 'apps/server/src'), /\.ts$/));
export const compilerCode = joined(sources(path.join(repo, 'apps/compiler'), /\.m?js$/));
