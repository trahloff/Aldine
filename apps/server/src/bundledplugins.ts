import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

/**
 * The plugins this release ships, by what is in them: a folder an operator
 * added or changed is a plugin of their own, also under a bundled one's name.
 * After a change to one of them: npm run plugins:digests. csp.test.mjs fails until then.
 */
export const BUNDLED: Record<string, string> = {
  aifix: '7acd76298f6235b76c4400f06aa5d09ce9d5c97916cc3d8fe9ee9243e7097de2',
  references: 'fbf1ec46d66f36961a522abbddae4c79101da33c03bb28b99b99bc7bfe5c44cd',
  zotero: 'ebf5b7dd3c019441316911940b8771d55c84a1e3d843fc734e27e6a7f284bc67',
};

/** Digest of a plugin's files. The manifest is left out: switching a plugin off there changes nothing it runs. */
export function pluginDigest(dir: string): string {
  const h = crypto.createHash('sha256');
  const files = (fs.readdirSync(dir, { recursive: true, withFileTypes: true }))
    .filter((f) => !f.isDirectory() && !f.name.startsWith('.'))
    .map((f) => path.relative(dir, path.join(f.parentPath, f.name)).split(path.sep).join('/'))
    .filter((f) => f !== 'manifest.json').sort();
  for (const f of files) {
    const data = fs.readFileSync(path.join(dir, f));
    h.update(`${f}\0${data.length}\0`).update(data);
  }
  return h.digest('hex');
}

/** Folders in PLUGINS_DIR that are loaded and are not a bundled plugin as shipped. */
export function ownPlugins(dir = config.pluginsDir): string[] {
  const known = new Set(Object.values(BUNDLED));
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return []; }
  return names.filter((name) => {
    const at = path.join(dir, name);
    let manifest: { enabled?: unknown } | null;
    // listPlugins() offers what has a readable manifest and is not switched off there
    try { manifest = JSON.parse(fs.readFileSync(path.join(at, 'manifest.json'), 'utf8')); } catch { return false; }
    if (manifest?.enabled === false) return false;
    try { return !known.has(pluginDigest(at)); } catch { return true; }
  }).sort();
}

let seen: { at: number; own: string[] } | null = null;
/** ownPlugins(), looked up again after a few seconds: a plugin can be added while the server runs. */
export function ownPluginsNow(now = Date.now()): string[] {
  if (!seen || now - seen.at > 5000) seen = { at: now, own: ownPlugins() };
  return seen.own;
}
