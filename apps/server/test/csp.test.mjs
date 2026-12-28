/**
 * The Content-Security-Policy (src/csp.ts) as it goes on the wire: every page
 * of the app, its scripts (a worker obeys the policy of its own file), data
 * answers, the PDF viewer an assistant embeds, and the pages of aldine.dev.
 * That nothing the app does is blocked is watched by every end-to-end spec
 * (apps/e2e/fixtures.ts).
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-csp-'));
const dist = path.join(tmp, 'dist');
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
fs.copyFileSync(path.join(repo, 'apps/web/index.html'), path.join(dist, 'index.html'));
fs.writeFileSync(path.join(dist, 'assets', 'pdf.worker-abc.mjs'), 'postMessage(1)');
fs.writeFileSync(path.join(dist, 'assets', 'app-abc.css'), 'body{}');
process.env.WEB_DIST = dist;
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.ALDINE_PUBLIC_URL = 'https://aldine.example/tex';
process.env.LOG_LEVEL = 'silent';
process.env.ALDINE_INSTANCE_NAME = 'Example "University"';
process.env.PLUGINS_DIR = path.join(tmp, 'plugins');
fs.cpSync(path.join(repo, 'library/plugins'), process.env.PLUGINS_DIR, { recursive: true });
for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED', 'ALDINE_CSP', 'ALDINE_CSP_ALLOW', 'ALDINE_MCP', 'ALDINE_BASE_PATH']) delete process.env[k];

const { initDb } = await import('../src/db/index.ts');
await initDb();
const { appPolicy, cspAllow, cspBootLine, cspMode, cspWarnings, inlineScriptHashes, pageHeaders, DATA_POLICY } = await import('../src/csp.ts');
const { BUNDLED, ownPlugins, ownPluginsNow, pluginDigest } = await import('../src/bundledplugins.ts');
const { withViewerPolicy } = await import('../src/viewercsp.ts');
const { buildApp } = await import('../src/app.ts');
const directives = (p) => Object.fromEntries(p.split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
const sha = (s) => `'sha256-${crypto.createHash('sha256').update(s).digest('base64')}'`;

// first: with an old digest a bundled plugin counts as an operator's own, and all below would fail for that
const shipped = fs.readdirSync(path.join(repo, 'library/plugins'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
eq(BUNDLED, Object.fromEntries(shipped.map((n) => [n, pluginDigest(path.join(repo, 'library/plugins', n))])), 'BUNDLED in src/bundledplugins.ts holds the plugins as they are in library/plugins; after changing one: npm run plugins:digests');

// ---- on the wire ----
const app = await buildApp();
const get = (url) => app.inject({ url });
for (const url of ['/tex/', '/tex/p/abcd1234', '/tex/oauth/authorize?x=1', '/tex/admin']) {
  const r = await get(url);
  const p = directives(r.headers['content-security-policy']);
  const inline = [...r.body.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  eq(inline.length, 1, `${url}: one script stands in the page`);
  eq(p['script-src'], ["'self'", "'wasm-unsafe-eval'", sha(inline[0])], `${url}: scripts from here, and that one`);
  eq([p['default-src'], p['object-src'], p['frame-src'], p['base-uri'], p['form-action'], p['frame-ancestors']], [["'self'"], ["'none'"], ["'none'"], ["'self'"], ["'self'"], ["'none'"]], `${url}: nothing from elsewhere, in no frame`);
  eq(p['connect-src'], ["'self'", 'wss://aldine.example'], `${url}: it talks to this instance only`);
  check(!r.headers['content-security-policy-report-only'], `${url}: and that is enforced`);
  eq(r.headers['x-frame-options'], 'DENY', `${url}: older browsers do not frame it either`);
}
const worker = await get('/tex/assets/pdf.worker-abc.mjs');
check(directives(worker.headers['content-security-policy'])['script-src'].includes("'self'"), 'a worker script has the policy it runs under');
check(!(await get('/tex/assets/app-abc.css')).headers['content-security-policy'], 'a stylesheet needs none');
const json = await get('/tex/api/health');
eq(json.headers['content-security-policy'], DATA_POLICY, 'a data answer allows nothing');

// ---- a plugin of the operator's own ----
const plugins = process.env.PLUGINS_DIR;
eq([ownPlugins(), ownPlugins(path.join(tmp, 'none'))], [[], []], 'the bundled ones are nobody\'s own');
const manifest = (id, more) => JSON.stringify({ id, name: id, version: '1', entry: 'index.js', ...more });
const put = (dir, files) => { fs.mkdirSync(path.join(plugins, dir), { recursive: true }); for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(plugins, dir, f), text); };
put('off', { 'manifest.json': manifest('off', { enabled: false }), 'index.js': 'x' });
put('no-plugin', { 'index.js': 'x' });
put('zotero', { 'manifest.json': fs.readFileSync(path.join(plugins, 'zotero/manifest.json'), 'utf8').replace('{', '{ "enabled": true,') });
eq(ownPlugins(), [], 'nor is one that is not loaded, or a bundled one switched on or off in its manifest');
put('hello', { 'manifest.json': manifest('hello'), 'index.js': 'x' });
eq(ownPlugins(), ['hello'], 'an added folder is');
fs.rmSync(path.join(plugins, 'hello'), { recursive: true });
fs.appendFileSync(path.join(plugins, 'aifix/index.js'), '\n// changed');
eq(ownPlugins(), ['aifix'], 'and so is a bundled one with a change of the operator in it');
eq(ownPluginsNow(), [], 'the server looks again after some seconds,');
eq(ownPluginsNow(Date.now() + 6000), ['aifix'], 'so that a plugin added while it runs is not stopped for long');
{
  const page = await get('/tex/p/abcd1234');
  eq(page.headers['content-security-policy'], "frame-ancestors 'none'", 'with a plugin of its own, an instance blocks framing only');
  eq(directives(page.headers['content-security-policy-report-only'])['default-src'], ["'self'"], 'and reports the rest');
  check(!(await get('/tex/api/health')).headers['content-security-policy'], 'data answers are as they were');
  process.env.ALDINE_CSP = 'on';
  const on = await get('/tex/p/abcd1234');
  check(directives(on.headers['content-security-policy'])['script-src'] && !on.headers['content-security-policy-report-only'], 'ALDINE_CSP=on enforces all the same');
  delete process.env.ALDINE_CSP;
}
await app.close();

// ---- the setting ----
const html = '<head><script data-x>\nlet a = 1;\n</script><script type="module" src="/a.js"></script><script type="application/ld+json">{}</script></head>';
eq(inlineScriptHashes(html), [sha('\nlet a = 1;\n')], 'the hash is of the script as it stands; files and data blocks have none');
const modes = (own) => [undefined, '', 'on', 'Report', 'off', '0', 'maybe'].map((v) => cspMode({ ALDINE_CSP: v }, () => own));
eq(modes([]), ['on', 'on', 'on', 'report', 'off', 'off', 'on'], 'on unless said otherwise');
eq(modes(['hello']), ['report', 'report', 'on', 'report', 'off', 'off', 'report'], 'with a plugin of the operator\'s own, only a set one enforces');
const h = (v) => pageHeaders(html, { ALDINE_CSP: v });
eq([Object.keys(h('report')).sort(), h('report')['content-security-policy']], [['content-security-policy', 'content-security-policy-report-only'], "frame-ancestors 'none'"], 'report blocks nothing but framing');
eq(h('off'), { 'content-security-policy': "frame-ancestors 'none'" }, 'off leaves the framing rule');
eq(cspAllow({ ALDINE_CSP_ALLOW: 'https://cdn.example, wss://live.example:8443/ ,cdn.example,https://x.example/path,*,javascript:alert(1),https://a.example;script-src *' }), { origins: ['https://cdn.example', 'wss://live.example:8443'], bad: ['cdn.example', 'https://x.example/path', '*', 'javascript:alert(1)', 'https://a.example;script-src *'] }, 'only whole origins are added, so no entry can write a rule of its own');
const more = directives(appPolicy(html, { ALDINE_CSP_ALLOW: 'https://cdn.example' }, ''));
eq([more['script-src'].at(-1), more['connect-src'], more['img-src'].at(-1)], ['https://cdn.example', ["'self'", 'https://cdn.example'], 'https://cdn.example'], 'they may load and be asked');
eq([cspWarnings({}).length, cspWarnings({ ALDINE_CSP: 'maybe', ALDINE_CSP_ALLOW: 'x' }).length], [0, 2], 'and mistakes are named at start');
const told = (v, own = []) => cspBootLine({ ALDINE_CSP: v }, () => own);
check(/: enforced \(only bundled plugins/.test(told('')) && /: enforced \(ALDINE_CSP\)/.test(told('on', ['hello'])), 'the start says that it blocks, and why');
check(/only reported.*plugins of its own \("hello"\).*ALDINE_CSP=on/.test(told('', ['hello'])), `or that it only reports, for which plugin, and how to switch it on (${told('', ['hello'])})`);
check(/only reported.*\(ALDINE_CSP\)/.test(told('report', ['hello'])) && /: off \(ALDINE_CSP\)/.test(told('off')), 'or what the setting says');

// ---- the PDF viewer ----
// the page as it is built, not its source: what the build puts out is what an assistant gets
const built = path.join(tmp, 'pdf-viewer.html');
execFileSync(process.execPath, [path.join(repo, 'apps/server/viewer/build.mjs'), built], { stdio: 'pipe' });
const viewer = withViewerPolicy(fs.readFileSync(built, 'utf8'), 'https://aldine.example');
const own = /^<!doctype html>\s*<html[^>]*>\s*<head>\s*<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(viewer);
check(own, `the viewer carries its policy first in its head (${viewer.slice(0, 200)})`);
check(viewer.slice(0, 1024).includes('<meta charset="utf-8">'), 'and its encoding is still where browsers look for it');
const v = directives(own[1]);
eq([v['default-src'], v['connect-src'], v['img-src'], v['base-uri'], v['form-action']], [["'none'"], ['https://aldine.example'], ['data:', 'blob:'], ["'none'"], ["'none'"]], 'it asks the instance and nobody else');
const POLICY = /<meta http-equiv="Content-Security-Policy"/;
for (const [what, page] of Object.entries({
  'another charset tag': '<!DOCTYPE html><html><HEAD lang="en"><meta charset=UTF-8><script>1</script></HEAD></html>',
  'no head': '<!doctype html><script>1</script>',
  'a head named in a script before it': '<!doctype html><script>"<head>"</script>',
  'a head in a comment': '<!doctype html><!-- <head> --><html><head><script>1</script></head></html>',
  'no doctype': '<script>1</script>',
  'a header and no head': '<!doctype html><header>x</header><script>1</script>',
})) {
  const out = withViewerPolicy(page, 'https://aldine.example');
  const seen = out.replace(/<!--[\s\S]*?-->/g, '');
  check(POLICY.test(seen) && seen.search(POLICY) < seen.search(/<script/), `a page with ${what} gets the policy before its code all the same (${out})`);
}
eq(directives(/content="([^"]+)"/.exec(withViewerPolicy('<head>', null))[1])['connect-src'], ["'none'"], 'without a known address of the instance it asks nobody');

// ---- aldine.dev ----
const site = path.join(repo, 'apps/site');
const pages = fs.readdirSync(site, { recursive: true }).map(String).filter((f) => f.endsWith('.html') && !/^google[0-9a-f]+\.html$/.test(f));
check(pages.length > 20, 'the pages of the website are found');
for (const f of pages) {
  const page = fs.readFileSync(path.join(site, f), 'utf8');
  const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(page);
  check(meta && page.indexOf(meta[0]) < page.search(/<link|<script|<style/), `apps/site/${f} has a policy before it loads anything`);
  const d = directives(meta[1]);
  eq(d['default-src'], ["'none'"], `apps/site/${f}: nothing that is not named`);
  eq(d['script-src'] ?? [], inlineScriptHashes(page), `apps/site/${f}: the policy names the scripts in it; after changing one, put its new hash into the page's policy`);
  check(!/<(?:script|img|video|source|iframe|link rel="stylesheet")[^>]*\s(?:src|href)="https?:/.test(page), `apps/site/${f} loads nothing from elsewhere`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`csp: app, worker, data, viewer and ${pages.length} pages of the website; ALL PASSED`);
process.exit(0);
