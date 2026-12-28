import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import type { DataStore } from './types.js';
import { JsonStore } from './json.js';
import { PgStore } from './pg.js';
import { SqliteStore } from './sqlite.js';
import { Vault, keysAtRest, resealJsonFiles, resealStore, sealed as sealedStore } from './vault.js';

export * from './types.js';

/** The SQLite datastore's file, in META_DIR beside the JSON files it replaces. */
export const SQLITE_FILE = 'aldine.db';

export type DatastoreKind = 'sqlite' | 'json' | 'postgres';

/** DATABASE_URL selects Postgres; otherwise ALDINE_DATASTORE, `sqlite` (the
 *  default) or `json`. Both set at once is refused rather than guessed. */
export function datastoreKind(env: NodeJS.ProcessEnv = process.env): DatastoreKind {
  const want = (env.ALDINE_DATASTORE ?? '').trim().toLowerCase();
  if (want && want !== 'sqlite' && want !== 'json') {
    throw new Error(`ALDINE_DATASTORE must be sqlite or json, not "${env.ALDINE_DATASTORE}"`);
  }
  if (env.DATABASE_URL) {
    if (want) throw new Error(`ALDINE_DATASTORE=${want} and DATABASE_URL are both set. DATABASE_URL selects Postgres: unset one of them.`);
    return 'postgres';
  }
  return want === 'json' ? 'json' : 'sqlite';
}

let store: DataStore | null = null;
let vault: Vault | null = null;

export async function initDb(): Promise<DataStore> {
  if (store) return store;
  const kind = datastoreKind();
  const file = path.join(config.metaRoot, SQLITE_FILE);
  const keys = new Vault();
  // Before a store reads them; after a move to SQLite or Postgres they are only a copy, with the keys of that day.
  const files = resealJsonFiles(config.metaRoot, keys);
  const inner: DataStore = kind === 'postgres' ? new PgStore(process.env.DATABASE_URL!)
    : kind === 'json' ? new JsonStore(config.metaRoot)
    : new SqliteStore(file, config.metaRoot);
  await inner.init();
  const rows = await resealStore(inner, keys);
  vault = keys;
  store = sealedStore(inner, keys);
  console.log(`[aldine] datastore: ${kind === 'sqlite' ? `sqlite (${file})` : kind}`);
  const sealed = await store.sealLegacySecrets();
  if (sealed) console.log(`[aldine] datastore: stored ${sealed} session id(s) and reset link(s) as digests; signed-in people stay signed in`);
  if (files.changed + rows.changed) {
    console.log(`[aldine] datastore: stored keys for Zotero and git hosts are ${keys.keySet ? 'encrypted with ALDINE_SECRETS_KEY' : 'readable again'} (${rows.changed + files.changed} record(s) rewritten). Backups made before this are as they were.`);
  }
  for (const line of secretsKeyWarnings(await storedKeys())) console.warn(line);
  if (kind === 'json' && fs.existsSync(file)) {
    console.warn(`[aldine] datastore: ALDINE_DATASTORE=json, so ${file} is not used. Whatever changed while Aldine ran on it is only there, not in the JSON files.`);
  }
  return store;
}

/** The active DataStore. Throws if used before initDb() (a startup ordering bug). */
export function db(): DataStore {
  if (!store) throw new Error('datastore not initialized — call initDb() at startup');
  return store;
}

export interface StoredKeys {
  /** ALDINE_SECRETS_KEY is set. */
  keySet: boolean;
  /** Keys stored so that a copy of the datastore or a backup shows them. */
  readable: number;
  /** Keys no setting opens. */
  unreadable: number;
}
/** How keys for Zotero and git hosts are stored, for the log and /admin. */
export async function storedKeys(): Promise<StoredKeys> {
  const keySet = !!vault?.keySet;
  const n = await keysAtRest(db());
  return { keySet, readable: keySet ? 0 : n.readable, unreadable: n.unreadable };
}
const keyCount = (n: number) => `${n} stored key${n === 1 ? '' : 's'} for Zotero or a git host`;
export function secretsKeyWarnings(k: StoredKeys): string[] {
  const out: string[] = [];
  if (k.unreadable) out.push(`[aldine] WARNING: ${keyCount(k.unreadable)} cannot be read: ALDINE_SECRETS_KEY is ${k.keySet ? 'not the one they were stored with' : 'not set'}. Set the earlier value (or add it as ALDINE_SECRETS_KEY_OLD) and restart. Without it, the people concerned connect again; everything else works (deploy/README.md, "Keys of outside services").`);
  if (k.readable) out.push(`[aldine] ${keyCount(k.readable)} ${k.readable === 1 ? 'is' : 'are'} readable in the datastore and in every backup. Set ALDINE_SECRETS_KEY to encrypt ${k.readable === 1 ? 'it' : 'them'} (deploy/README.md, "Keys of outside services").`);
  return out;
}

/** Test/shutdown helper. */
export async function closeDb(): Promise<void> {
  await store?.close();
  store = null;
  vault = null;
}
