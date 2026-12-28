/**
 * The mail to a co-author who owns a deleted account's projects now: one per
 * person, none to an address nobody confirmed, and a sentence about their
 * storage only when the projects put them at their limit. Real SMTP backend
 * against a local listener.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { check, eq } from './assert.mjs';
import { startSmtp, decoded } from './smtp-mock.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-handed-on-mail-')));
const smtp = await startSmtp();
process.env.AUTH_ENABLED = '1';
process.env.ALDINE_PUBLIC_URL = 'https://aldine.test';
process.env.ALDINE_STORAGE_QUOTA_MB = '1';
process.env.SMTP_HOST = '127.0.0.1';
process.env.SMTP_PORT = String(smtp.port);
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
for (const k of ['DATABASE_URL', 'REDIS_URL', 'SES_FROM', 'SMTP_USER', 'SMTP_SECURE', 'ALDINE_BASE_PATH']) delete process.env[k];

const { initDb, closeDb, db } = await import('../src/db/index.ts');
await initDb();
const store = await import('../src/store.ts');
const { removeAccount } = await import('../src/account.ts');

const account = async (name, extra = {}) => {
  const u = { id: name.toLowerCase(), email: `${name.toLowerCase()}@example.org`, name, salt: '', hash: 'x', createdAt: '2026-01-01T00:00:00.000Z', ...extra };
  await db().createUser(u);
  return u;
};
const joint = async (owner, name, share) => {
  const { id } = await store.createProject(name, {}, owner.id);
  await store.updateMeta(id, (m) => ({ ...m, share: { collaborators: [], links: [], ...share } }));
  return id;
};
const mailsAfter = async (owner, n) => {
  smtp.mails.length = 0;
  await removeAccount(owner, 'delete', true);
  for (let i = 0; i < 100 && smtp.mails.length < n; i++) await new Promise((r) => setTimeout(r, 50));
  eq(smtp.mails.length, n, 'one mail per new owner');
  return smtp.mails.map((m) => ({ to: m.match(/^To: (.*)$/m)[1].trim(), text: decoded(m).replace(/\s+/g, ' ') }));
};

try {
  const [ada, amy, ben, cat] = [await account('Ada'), await account('Amy'), await account('Ben'), await account('Cat')];
  const pen = await account('Pen', { emailPending: { hash: 'x', expiresAt: '2099-01-01T00:00:00.000Z' } });

  await joint(ada, 'Small', { collaborators: [ben.email] });
  await joint(ada, 'Small too', { collaborators: [ben.email] });
  const unconfirmed = await joint(ada, 'Through a link', { links: [{ id: '0123456789abcdef', token: 'x'.repeat(43), role: 'edit', createdAt: '2026-01-01T00:00:00.000Z', members: [{ id: pen.id, at: '2026-01-01T00:00:00.000Z' }] }] });
  const [small] = await mailsAfter(ada, 1);
  check(small.to === ben.email && small.text.includes('Small too') && !small.text.includes('storage'), 'both projects in one mail, and nothing about storage below the limit');
  check(!small.text.includes(ada.email), 'the address of the deleted account is not in it');
  eq((await store.readMeta(unconfirmed)).ownerId, pen.id, 'an unconfirmed address is not mailed');

  fs.writeFileSync(path.join(store.repoDir(await joint(amy, 'Large', { collaborators: [cat.email] })), 'scan.bin'), Buffer.alloc(1.5e6));
  const [large] = await mailsAfter(amy, 1);
  check(large.to === cat.email && /you now use 1\.\d MB of your 1 MB: you can go on writing, but you cannot upload files/.test(large.text), `over the limit it says so (${large.text.slice(0, 900)})`);

  console.log('✓ mail to the new owner: one each, confirmed addresses only, storage at the limit');
} finally {
  smtp.close();
  await closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(0);
