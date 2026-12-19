/**
 * Editor colour themes (docs/THEMES.md): one YAML file per theme in THEMES_DIR.
 *  - every theme shipped in themes/ loads, with its source and license noted
 *  - values are colours only: hex, rgb() or hsl(); anything a stylesheet could
 *    act on (url(), var(), expressions, a second declaration) is refused
 *  - unknown keys, a missing kind or background, aliases, oversize files and
 *    bad file names are refused, and one bad file never hides the others
 *  - GET /api/themes serves THEMES_DIR's themes
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, eq } from './assert.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'aldine-themes-')));
const themesDir = path.join(tmp, 'themes');
fs.mkdirSync(themesDir);
process.env.DATA_DIR = path.join(tmp, 'data');
process.env.META_DIR = path.join(tmp, 'meta');
process.env.CACHE_DIR = path.join(tmp, 'cache');
process.env.THEMES_DIR = themesDir;
for (const k of ['DATABASE_URL', 'REDIS_URL', 'AUTH_ENABLED', 'ALDINE_PUBLIC_URL', 'ALDINE_BASE_PATH']) delete process.env[k];

const { isColor, parseTheme, loadThemes, MAX_THEME_BYTES } = await import('../src/themes.ts');

const GOOD = `# a comment
name: Paper
kind: light
editor:
  background: "#fffef8"
  foreground: rgb(20, 20, 20)
  selection: "rgba(0 0 255 / 20%)"
tokens:
  command: hsl(220, 60%, 40%)
  comment: "hsl(0deg 0% 50% / 0.8)"
`;

function refused(text, part, id = 'bad') {
  try { parseTheme(id, text); } catch (err) {
    check(err.message.includes(part), `expected an error naming "${part}", got "${err.message}"`);
    return;
  }
  throw new Error(`expected this theme to be refused (${part}):\n${text}`);
}

// ---- colours
for (const ok of ['#fff', '#ffff', '#a1b2c3', '#A1B2C3d0', 'rgb(1, 2, 3)', 'rgba(1,2,3,0.5)', 'rgb(10% 20% 30%)', 'rgb(1 2 3 / 50%)', 'hsl(120, 50%, 50%)', 'hsla(120deg, 50%, 50%, .3)', 'hsl(120 50% 50% / 0.3)']) {
  check(isColor(ok), `${ok} is a colour`);
}
for (const bad of ['red', 'transparent', '#ff', '#12345', '#gggggg', 'url(https://example.com/x.png)', 'var(--text)', 'rgb(1, 2, 3); background: url(x)',
  'rgb(1, 2)', 'expression(alert(1))', 'color-mix(in srgb, red, blue)', 'rgb(1,2,3) !important', '#fff;', '', 42, null, `#${'f'.repeat(80)}`]) {
  check(!isColor(bad), `${JSON.stringify(bad)} is not a colour`);
}

// ---- one theme
const paper = parseTheme('paper', GOOD);
eq(paper, {
  id: 'paper', name: 'Paper', kind: 'light',
  editor: { background: '#fffef8', foreground: 'rgb(20, 20, 20)', selection: 'rgba(0 0 255 / 20%)' },
  tokens: { command: 'hsl(220, 60%, 40%)', comment: 'hsl(0deg 0% 50% / 0.8)' },
}, 'a valid theme parses to its colours');

refused(GOOD.replace('kind: light', 'kind: sepia'), 'kind must be light or dark');
refused(GOOD.replace('kind: light\n', ''), 'kind must be light or dark');
refused(GOOD.replace('  background: "#fffef8"\n', ''), 'editor.background is required');
refused(GOOD.replace('name: Paper\n', ''), 'name must be');
refused(GOOD.replace('name: Paper', `name: ${'x'.repeat(60)}`), 'name must be');
refused(`${GOOD}author: me\n`, 'unknown key author');
refused(GOOD.replace('  command:', '  keyword:'), 'unknown key tokens.keyword');
refused(GOOD.replace('  selection:', '  scrollbar:'), 'unknown key editor.scrollbar');
refused(GOOD.replace('rgb(20, 20, 20)', 'url(https://example.com/track.png)'), 'editor.foreground is not');
refused(GOOD.replace('rgb(20, 20, 20)', '"rgb(20, 20, 20); background-image: url(x)"'), 'editor.foreground is not');
refused(GOOD.replace('hsl(220, 60%, 40%)', '[1, 2]'), 'tokens.command is not');
refused(GOOD.replace('tokens:\n  command: hsl(220, 60%, 40%)\n  comment: "hsl(0deg 0% 50% / 0.8)"', 'tokens: "#fff"'), 'tokens must be a map');
refused('- just\n- a list\n', 'must be a map');
refused('name: [unclosed\n', '');
refused(`${GOOD}name: Again\n`, '');
refused('base: &c "#fff"\nname: A\nkind: dark\neditor:\n  background: *c\n  foreground: *c\n', '');
refused(`${GOOD}#${'x'.repeat(MAX_THEME_BYTES)}\n`, 'larger than');
refused(GOOD, 'file name', 'Has Spaces');
refused(GOOD, 'file name', 'default');
refused(GOOD, 'file name', '../escape');

// ---- a directory: bad files are skipped, the rest load
fs.writeFileSync(path.join(themesDir, 'paper.yaml'), GOOD);
fs.writeFileSync(path.join(themesDir, 'broken.yaml'), 'name: [oops\n');
fs.writeFileSync(path.join(themesDir, 'injected.yml'), GOOD.replace('rgb(20, 20, 20)', '"#000; } body { display: none"'));
fs.writeFileSync(path.join(themesDir, 'paper.yml'), GOOD.replace('Paper', 'Paper twice'));
fs.writeFileSync(path.join(themesDir, 'huge.yaml'), `${GOOD}#${'x'.repeat(MAX_THEME_BYTES + 1)}\n`);
fs.writeFileSync(path.join(themesDir, 'notes.txt'), 'not a theme');
fs.mkdirSync(path.join(themesDir, 'folder.yaml'));
const loaded = loadThemes(themesDir);
eq(loaded.themes.map((t) => t.id), ['paper'], 'only the valid theme loads');
eq(loaded.errors.map((e) => e.file).sort(), ['broken.yaml', 'folder.yaml', 'huge.yaml', 'injected.yml', 'paper.yml'], 'every bad file is reported by name');
check(loaded.errors.find((e) => e.file === 'huge.yaml').error.includes('larger than'), 'an oversize file is refused before it is parsed');
eq(loadThemes(path.join(tmp, 'missing')), { themes: [], errors: [] }, 'a missing directory is no themes, not a crash');

// ---- the shipped themes
const shipped = loadThemes(path.join(repo, 'library', 'themes'));
eq(shipped.errors, [], 'every shipped theme is valid');
const ids = shipped.themes.map((t) => t.id);
for (const id of ['solarized-light', 'solarized-dark', 'monokai', 'one-dark', 'dracula', 'github-light']) check(ids.includes(id), `${id} ships`);
for (const t of shipped.themes) {
  const text = fs.readFileSync(path.join(repo, 'library', 'themes', `${t.id}.yaml`), 'utf8');
  check(/^# .*\n# Palette: /m.test(text) && /^# License: /m.test(text), `${t.id}.yaml names its palette's source and license`);
  check(Object.keys(t.tokens).length === 8, `${t.id} colours every token`);
}

// ---- over HTTP
const { registerRoutes } = await import('../src/routes.ts');
const { initDb } = await import('../src/db/index.ts');
await initDb();
const Fastify = (await import('fastify')).default;
const app = Fastify({ logger: false });
await registerRoutes(app);
await app.ready();
const warn = console.warn;
const warned = [];
console.warn = (...a) => warned.push(a.join(' '));
const res = await app.inject({ method: 'GET', url: '/api/themes' });
console.warn = warn;
eq(res.statusCode, 200, 'GET /api/themes');
eq(res.json().themes.map((t) => t.id), ['paper'], 'the route serves THEMES_DIR');
check(warned.some((w) => w.includes('broken.yaml')), 'a skipped file is logged');
await app.close();

fs.rmSync(tmp, { recursive: true, force: true });
console.log('editor themes: ok');
