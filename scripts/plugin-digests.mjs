#!/usr/bin/env node
// Writes the digests of the bundled plugins (library/plugins) into
// apps/server/src/bundledplugins.ts, after a change to one of them:
// npm run plugins:digests
// The build must not do it. An image built from a checkout in which an
// operator changed a plugin would then take the change for ours, and the
// Content-Security-Policy would stop what it loads from elsewhere.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLED, pluginDigest } from '../apps/server/src/bundledplugins.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'apps/server/src/bundledplugins.ts');
let text = fs.readFileSync(file, 'utf8');
for (const [name, before] of Object.entries(BUNDLED)) {
  const now = pluginDigest(path.join(root, 'library/plugins', name));
  if (now === before) continue;
  text = text.replace(`  ${name}: '${before}',`, `  ${name}: '${now}',`);
  console.log(`${name}: ${now}`);
}
fs.writeFileSync(file, text);
