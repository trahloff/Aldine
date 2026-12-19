/**
 * Settings that make an instance unsafe or unfair without breaking it are
 * named in the log (deploywarnings.ts), and the shipped compose files keep
 * the compiler apart from the datastore and pass TRUST_PROXY through.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const { dangerousFlagWarnings, defaultCredentialWarnings, untrustedProxyWarning } = await import('../src/deploywarnings.ts');

// ---- flags for the test suite ----
eq(dangerousFlagWarnings({}).length, 0, 'no flag, no warning');
check(/ALDINE_TEST_HOOKS/.test(dangerousFlagWarnings({ ALDINE_TEST_HOOKS: '1' })[0]), 'test hooks are named');
check(/ALDINE_RESET_ECHO/.test(dangerousFlagWarnings({ ALDINE_RESET_ECHO: '1' })[0]), 'reset echo is named');
eq(dangerousFlagWarnings({ ALDINE_TEST_HOOKS: '0', ALDINE_RESET_ECHO: '' }).length, 0, 'off values stay quiet');

// ---- the public default Postgres password ----
eq(defaultCredentialWarnings({}).length, 0, 'no DATABASE_URL');
eq(defaultCredentialWarnings({ DATABASE_URL: 'postgres://aldine:aldine@db:5432/aldine' }).length, 1, 'the compose fallback password is named');
eq(defaultCredentialWarnings({ DATABASE_URL: 'postgres://aldine:s3cret@db:5432/aldine' }).length, 0, 'a real password');
eq(defaultCredentialWarnings({ DATABASE_URL: 'not a url' }).length, 0, 'an unreadable URL is left to the datastore to report');

// ---- one rate-limit bucket behind an untrusted proxy ----
const nearby = (a) => /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/.test(a);
check(untrustedProxyWarning(undefined, '172.18.0.4', '203.0.113.9', nearby), 'a forwarded request from a nearby proxy without TRUST_PROXY warns');
check(untrustedProxyWarning('0', '127.0.0.1', '203.0.113.9', nearby), 'TRUST_PROXY=0 counts as off');
eq(untrustedProxyWarning('1', '172.18.0.4', '203.0.113.9', nearby), null, 'TRUST_PROXY set: nothing to say');
eq(untrustedProxyWarning(undefined, '172.18.0.4', undefined, nearby), null, 'no X-Forwarded-For: a direct client');
eq(untrustedProxyWarning(undefined, '198.51.100.7', '203.0.113.9', nearby), null, 'a public peer writing the header is a client, not the bundled proxy');

// ---- the shipped compose files ----
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const full = fs.readFileSync(path.join(root, 'deploy', 'docker-compose.full.yml'), 'utf8');
check(/^\s+TRUST_PROXY: \$\{TRUST_PROXY:-\}$/m.test(full), 'deploy/docker-compose.full.yml passes TRUST_PROXY from .env to the app');
/** The networks one service of a compose file joins (block-list form). */
function networksOf(text, service) {
  const block = text.split(/\n(?=  [a-z][\w-]*:\n)/).find((b) => b.startsWith(`  ${service}:\n`) || b.includes(`\n  ${service}:\n`));
  check(block, `${service} is defined`);
  const m = block.slice(block.indexOf(`  ${service}:\n`)).match(/\n    networks:\n((?:      - .+\n)+)/);
  return m ? m[1].trim().split('\n').map((l) => l.replace(/^\s*-\s*/, '').trim()) : [];
}
eq(networksOf(full, 'compiler').join(','), 'backend', 'the compiler joins only the app network');
eq(networksOf(full, 'db').join(','), 'store', 'Postgres is only on the store network');
eq(networksOf(full, 'redis').join(','), 'store', 'Redis is only on the store network');
check(networksOf(full, 'app').includes('store') && networksOf(full, 'app').includes('backend'), 'the app reaches both');
check(/\n  backend:\n    internal: true\n  store:\n    internal: true\n/.test(full), 'both internal networks have no route out');
console.log('deploy-warnings: ok');
