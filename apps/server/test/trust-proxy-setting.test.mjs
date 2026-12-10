/**
 * Every reader of TRUST_PROXY agrees on what "off" is: unset, empty, 0,
 * false, no and off, in any case. Request IPs (Fastify's trustProxy), the
 * origin check's X-Forwarded-Host and the start-up warning all use it.
 */
import { check, eq } from './assert.mjs';

delete process.env.SENTRY_DSN;
const { trustProxyOff } = await import('../src/util.ts');
const { trustProxySetting } = await import('../src/app.ts');
const { originPolicy, originAllowed } = await import('../src/requestguard.ts');
const { authBootLines } = await import('../src/auth.ts');

const warnings = [];
const warn = console.warn;
console.warn = (...a) => warnings.push(a.join(' '));
try {
  for (const off of [undefined, '', ' ', '0', 'false', 'FALSE', 'no', 'No', 'off', ' off ']) {
    check(trustProxyOff(off), `${JSON.stringify(off)} is off`);
    eq(trustProxySetting(off), false, `request IPs: ${JSON.stringify(off)} trusts no proxy`);
    check(!originPolicy({ TRUST_PROXY: off }).trustForwarded, `origin check: ${JSON.stringify(off)} ignores X-Forwarded-Host`);
    check(!originAllowed('https://aldine.lan', [undefined, 'aldine.lan'], originPolicy({ TRUST_PROXY: off })), `and refuses an origin only X-Forwarded-Host names (${JSON.stringify(off)})`);
    check(!authBootLines({ TRUST_PROXY: off, ALDINE_PUBLIC_URL: 'http://localhost:3000' }, false).warning, `start-up: ${JSON.stringify(off)} is not a proxy`);
  }
  eq(warnings, [], 'no off value is reported as unreadable');
  for (const on of ['1', '2', '10.0.0.1', 'loopback']) {
    check(!trustProxyOff(on), `${on} is on`);
    check(trustProxySetting(on) !== false, `request IPs: ${on} trusts a proxy`);
    check(originPolicy({ TRUST_PROXY: on }).trustForwarded, `origin check: ${on} reads X-Forwarded-Host`);
  }
} finally {
  console.warn = warn;
}
console.log('TRUST_PROXY setting: ALL PASSED');
