/**
 * AUTH_ENABLED: the common spellings of on and off are read as such, any
 * other value stops the server with a message naming the setting, and the
 * boot lines say whether accounts are on, with a warning when they are off on
 * a server others can reach.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, eq, throws } from './assert.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-auth-setting-')));
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
delete process.env.AUTH_ENABLED;

const { parseAuthEnabled, authBootLines, signupConfigWarnings } = await import('../src/auth.ts');

try {
  for (const v of ['1', 'true', 'TRUE', 'True', 'yes', 'YES', 'on', 'On', ' 1 ']) eq(parseAuthEnabled(v), true, `"${v}" turns accounts on`);
  for (const v of [undefined, '', ' ', '0', 'false', 'FALSE', 'no', 'off', 'Off']) eq(parseAuthEnabled(v), false, `"${v}" leaves accounts off`);
  for (const v of ['ture', '2', 'enabled', '1 # accounts', 'y']) await throws(() => parseAuthEnabled(v), 'AUTH_ENABLED=', `"${v}" is refused`);

  // The server refuses to start on an unknown value, before anything else.
  const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
  const auth = fileURLToPath(new URL('../src/auth.ts', import.meta.url));
  const boot = path.join(tmp, 'boot.mjs');
  fs.writeFileSync(boot, `await import(${JSON.stringify(auth)}); console.log('started');\n`);
  const r = spawnSync(process.execPath, [tsx, boot], {
    env: { ...process.env, AUTH_ENABLED: 'ture' }, encoding: 'utf8',
  });
  eq(r.status, 1, 'an unknown AUTH_ENABLED exits with status 1');
  check(r.stderr.includes('AUTH_ENABLED="ture" is not a value Aldine knows'), `the exit names the value (${r.stderr.slice(0, 300)})`);
  check(!r.stdout.includes('started'), 'nothing runs after the refusal');

  // Boot lines.
  eq(authBootLines({ AUTH_ENABLED: 'yes' }), { info: '[aldine] accounts: on (AUTH_ENABLED)', warning: null }, 'on: one line, no warning');
  const local = authBootLines({ ALDINE_PUBLIC_URL: 'http://localhost:8080' });
  check(local.info.startsWith('[aldine] accounts: off'), 'off: the line says so');
  eq(local.warning, null, 'off on localhost: no warning');
  eq(authBootLines({}).warning, null, 'off without a public URL: no warning');
  check(/ALDINE_PUBLIC_URL is aldine\.example\.org/.test(authBootLines({ ALDINE_PUBLIC_URL: 'https://aldine.example.org' }).warning || ''), 'off on a public host: a warning naming it');
  check(/TRUST_PROXY/.test(authBootLines({ TRUST_PROXY: '1' }).warning || ''), 'off behind a reverse proxy: a warning');
  eq(authBootLines({ TRUST_PROXY: '0' }).warning, null, 'TRUST_PROXY=0 is no proxy');

  // ALDINE_SIGNUP=approval reads the same spellings.
  const approvalOff = (v) => signupConfigWarnings({ ALDINE_SIGNUP: 'approval', AUTH_ENABLED: v, ALDINE_ADMIN_EMAILS: 'a@example.org' }).some((w) => w.includes('AUTH_ENABLED is off'));
  check(!approvalOff('YES'), 'approval sees AUTH_ENABLED=YES as on');
  check(approvalOff('off'), 'approval sees AUTH_ENABLED=off as off');

  console.log('auth-enabled setting: ALL PASSED');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
