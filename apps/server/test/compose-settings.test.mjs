/**
 * A setting written into .env does nothing unless the compose file names it,
 * and nothing says so: compose hands a container only what `environment:`
 * lists. So deploy/docker-compose.full.yml has to pass on every setting the
 * docs tell an administrator to set, to the container that reads it, and what
 * the code reads has to be in the docs in the first place. A new setting that
 * misses one of the two fails here.
 */
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { check } from './assert.mjs';
import { compilerCode, repo, serverCode, settingsTables, stableSettings } from './settings-docs.mjs';

const FULL = 'deploy/docker-compose.full.yml';
const compose = (file) => YAML.parse(fs.readFileSync(path.join(repo, file), 'utf8'));
const full = compose(FULL).services;
const prod = compose('deploy/docker-compose.prod.yml').services;

/** Documented for an administrator, and why .env is not where they are set. */
const NOT_FROM_ENV = {
  DATA_DIR: 'fixed: the volume the stack mounts',
  META_DIR: 'fixed: the volume the stack mounts',
  COMPILER_URL: 'fixed: the name of the compiler service',
  PORT: 'fixed: the port the stack publishes',
  CACHE_DIR: 'a path inside the container, set together with the volume for it',
  PLUGINS_DIR: 'a path inside the container, set together with the volume for it',
  THEMES_DIR: 'a path inside the container, set together with the volume for it',
  ALDINE_INSTANCE_LOGO: 'a path inside the container, set together with the volume for it',
  ALDINE_INSTANCE_LOGO_DARK: 'a path inside the container, set together with the volume for it',
  ALDINE_VERSION: 'names the released images; built from source, the package version counts',
  ALDINE_MCP_CLIENT_TOKEN: 'read by the stdio entry point, which people start on their own machine',
};

/** Read by the code and deliberately not in the docs: hooks and tuning for the tests, and what the image or the system sets. */
const UNDOCUMENTED = new Set([
  'NODE_ENV', 'HOME', 'PATH', 'TMPDIR', 'USERPROFILE', 'SOURCE_DATE_EPOCH', 'FORCE_SOURCE_DATE', 'TEXMFHOME', 'TEXINPUTS',
  'GIT_CEILING_DIRECTORIES', 'PAR_GLOBAL_TEMP', 'ALDINE_PROJECT_DIR', 'LATEXINDENT_CONFIG', 'COMPILER_BIND', 'PDFJS_DIR', 'LIVE_PAGES_LIB', 'TEMPLATE_PREVIEWS_DIR',
  'ALDINE_TEST_ALLOW_LOOPBACK_GIT_HOSTS', 'ALDINE_RUNNER_ALLOW_INSECURE', 'AWS_DEFAULT_REGION', 'ZOTERO_OAUTH_BASE',
  'ALDINE_WAITING_TTL_MS', 'ALDINE_SUBMISSION_WAIT_MS', 'ALDINE_SUBMISSION_TIMEOUT_MS', 'ALDINE_SUBMISSION_JOB_TTL_MS',
  'ACCESSIBLE_ALIVE_MS', 'ACCESSIBLE_FONTS', 'ACCESSIBLE_HEAP_MB', 'ACCESSIBLE_WAIT_MS', 'ALDINE_ACCESSIBLE_JOB_TTL_MS',
  'ALDINE_LIVE_RETRY_MS', 'ALDINE_LIVE_GRACE_MS', 'ALDINE_CLEAN_MS',
  'ALDINE_CHANGES_TIMEOUT_MS', 'ALDINE_CHANGES_JOB_TTL_MS', 'ALDINE_CHANGES_COMPARE_MS',
  'TEMPLATE_PREVIEW_WAIT_MS', 'TEMPLATE_PREVIEW_RETRY_MS', 'TEMPLATE_PREVIEW_COMPILE_TIMEOUT_MS',
  'FORMAT_TIMEOUT_MS', 'FORMAT_MAX_BYTES', 'MAX_CONCURRENT_FORMATS', 'LATEXDIFF_TIMEOUT_MS', 'LATEXDIFF_MAX_BYTES', 'MAX_CONCURRENT_LATEXDIFFS',
  'PDF_CHECK_MEM_MB', 'PDF_CHECK_MAX_PIXELS', 'PDF_CHECK_HEAP_MB', 'PDF_CHECK_GS_MEM_MB', 'PDF_CHECK_ALLOW_UNCAPPED',
]);

const readBy = (code) => {
  const names = new Set();
  for (const m of code.matchAll(/\benv(?:\.([A-Z][A-Z0-9_]+)\b|\[['"`]([A-Z][A-Z0-9_]+)['"`]\])/g)) names.add(m[1] || m[2]);
  // helpers that take the variable's name: envWithFallback('NAME', ['OLD']), readLogo('NAME'), env('NAME', 'default')
  for (const m of code.matchAll(/\b(?:envWithFallback|readLogo|env)\((['"`])([A-Z][A-Z0-9_]+)\1/g)) names.add(m[2]);
  return names;
};
const server = readBy(serverCode);
const compiler = readBy(compilerCode);
check(server.size > 80 && compiler.size > 15, `the settings the code reads were found (server ${server.size}, compiler ${compiler.size})`);
for (const n of ['OIDC_LOGOUT', 'ALDINE_INSTANCE_LOGO', 'CROSSREF_API_BASE', 'RL_LOGIN_BURST']) check(server.has(n), `the scan of the server finds ${n}`);

const tables = ['deploy/README.md', ...fs.readdirSync(path.join(repo, 'docs')).filter((f) => f.endsWith('.md')).sort().map((f) => `docs/${f}`)].flatMap(settingsTables);
const isInternal = (t) => t.heading === 'Tests and internals';
// The runner's settings go with its own overlay.
const isRunner = (t) => t.heading === 'Experimental: the runner' || t.file === 'docs/RUNNER.md';
const internal = new Set(tables.filter(isInternal).flatMap((t) => t.names));
const runner = new Set(tables.filter(isRunner).flatMap((t) => t.names));
const documented = new Set(tables.filter((t) => !isInternal(t) && !isRunner(t)).flatMap((t) => t.names));
check(internal.has('ALDINE_TEST_HOOKS') && runner.has('ALDINE_RUNNER_USERS'), 'the internal and the runner tables are found');
for (const n of [...stableSettings(), 'ALDINE_SUPPORT', 'ALDINE_ATTESTATION_SECRET', 'LIVE_PAGES']) check(documented.has(n), `${n} is found in the docs`);

/** `NAME: ${NAME:-default}` hands the value in .env to the container; a literal does not. */
const passedOn = (service, name) => new RegExp(`^\\$\\{${name}(:-[^}]*)?\\}$`).test(String(service.environment?.[name] ?? ''));

const missing = [];
for (const name of runner) {
  if (name !== 'ALDINE_RUNNER_SOCKET' && server.has(name) && !passedOn(compose('deploy/docker-compose.runner.yml').services.app, name)) missing.push(`${name} (app, deploy/docker-compose.runner.yml)`);
}
for (const [service, reads] of [['app', server], ['compiler', compiler]]) {
  for (const name of [...reads].filter((n) => documented.has(n)).sort()) {
    if (NOT_FROM_ENV[name] || passedOn(full[service], name)) continue;
    missing.push(`${name} (${service})`);
  }
}
check(missing.length === 0, `the docs offer these settings, but ${FULL} does not pass them on, so a value in .env is ignored without a word:\n  - ${missing.join('\n  - ')}\nAdd NAME: \${NAME:-} under environment: of that service`);

const undocumented = [...new Set([...server, ...compiler])].filter((n) => !documented.has(n) && !internal.has(n) && !runner.has(n) && !UNDOCUMENTED.has(n)).sort();
check(undocumented.length === 0, `the code reads these settings, but no table of variables in deploy/README.md or docs/ names them: ${undocumented.join(', ')}`);

for (const name of [...Object.keys(NOT_FROM_ENV), ...UNDOCUMENTED]) {
  check(server.has(name) || compiler.has(name), `${name} is an exception here but nothing reads it any more; drop it`);
}
for (const name of Object.keys(NOT_FROM_ENV)) check(documented.has(name), `${name} is an exception from the docs' settings but is not among them`);

// The other direction: a name nobody reads is a typo, and the setting it meant is still missing.
for (const [file, services] of [[FULL, full], ['deploy/docker-compose.prod.yml', prod]]) {
  for (const [service, reads] of [['app', server], ['compiler', compiler]]) {
    for (const [name, value] of Object.entries(services[service].environment ?? {})) {
      check(reads.has(name), `${file} sets ${name} for ${service}, which never reads it`);
      const ref = /^\$\{([A-Z0-9_]+)/.exec(String(value))?.[1];
      check(!ref || ref === name, `${file} fills ${name} from ${ref}`);
    }
  }
}

// The compiler runs untrusted LaTeX: only settings it reads itself may reach it, never a secret of the app.
for (const name of Object.keys(full.compiler.environment)) check(!/SECRET|TOKEN|PASS|API_KEY|DATABASE_URL|REDIS_URL|_DSN/.test(name), `${name} must not reach the compiler container`);

// The production overlay is merged over the full file: a blank default there must not undo a literal or a value here.
for (const [name, value] of Object.entries(prod.app.environment)) {
  if (/^\$\{/.test(String(value))) check(String(full.app.environment[name]) === String(value), `${name} reads the same with and without the production overlay`);
}

// Compose hands over a listed setting as an empty string when .env has none, so "unset" must include "empty".
const nullish = [...serverCode.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]+)\s*\?\?\s*([^)\s]+)/g), ...compilerCode.matchAll(/\bprocess\.env\.([A-Z][A-Z0-9_]+)\s*\?\?\s*([^)\s]+)/g)]
  .filter(([, name, fallback]) => documented.has(name) && !["''", "'on'"].includes(fallback)).map(([, name]) => name);
check(nullish.length === 0, `these fall back only when undefined, but compose passes them empty: ${nullish.join(', ')}`);

console.log(`compose settings: ${documented.size} documented, app gets ${Object.keys(full.app.environment).length}, compiler ${Object.keys(full.compiler.environment).length}; ALL PASSED`);
