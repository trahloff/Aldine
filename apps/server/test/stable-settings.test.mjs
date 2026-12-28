/**
 * docs/STABILITY.md, "Settings": every variable in the main table of
 * deploy/README.md ("All configuration", not "Tests and internals") keeps its
 * name within 1.x. Each one must still be read: by the server or the compiler,
 * or, for the few that only the deployment uses, by the compose files, the
 * Caddyfile or the backup scripts. Passing a variable through in
 * deploy/docker-compose.full.yml does not count as reading it: the compose file
 * would go on passing a name the app no longer reads.
 */
import path from 'node:path';
import { check } from './assert.mjs';
import { codeOf, compilerCode, repo, serverCode, stableSettings } from './settings-docs.mjs';

/** Read outside the app, so the code never names them. */
const DEPLOY_ONLY = ['ALDINE_DOMAIN', 'ALDINE_APP_BIND', 'ALDINE_PORT', 'ALDINE_PROJECT', 'ALDINE_TEXLIVE_SCHEME', 'ALDINE_VERSION', 'ALDINE_TEXLIVE', 'ALDINE_BACKUP_DB'];
const DEPLOY_FILES = ['deploy/docker-compose.yml', 'deploy/docker-compose.full.yml', 'deploy/docker-compose.prod.yml', 'deploy/Caddyfile', 'deploy/backup.sh', 'deploy/restore.sh'];

const code = `${serverCode}
${compilerCode}`;
const deploy = DEPLOY_FILES.map((f) => codeOf(path.join(repo, f), /^\s*#/)).join('\n');

// env.NAME, env['NAME'], or either side of a rename: envWithFallback('NAME', ['OLD'])
const readInCode = (name) => new RegExp(`\\benv(\\.${name}\\b|\\[['"\`]${name}['"\`]\\])|\\benvWithFallback\\([^)]*['"]${name}['"]`).test(code);
// ${NAME}, ${NAME:-x}, ${NAME-x}, ${NAME:?x} in compose and sh; {$NAME} in the Caddyfile
const readInDeploy = (name) => new RegExp(`\\$\\{${name}[}:?-]|\\{\\$${name}\\}`).test(deploy);

const names = stableSettings();
check(names.length >= 50, `the stable table yields at least 50 variables (got ${names.length}: ${names.join(', ')})`);
check(!names.includes('ALDINE_TEST_HOOKS') && !names.includes('TEMPLATES_DIR'), 'the parser stops before "Tests and internals"');
for (const n of ['GOOGLE_OAUTH_CLIENT_SECRET', 'SMTP_FROM', 'AWS_REGION', 'OPENAI_API_KEY', 'TEMPLATE_REPOS_FILE', 'RL_OAUTH_CLIENT_BURST']) {
  check(names.includes(n), `the parser expands the table's shorthand to ${n}`);
}
for (const n of DEPLOY_ONLY) check(names.includes(n), `${n} is listed as read by the deployment but is not in the stable table any more; drop it from DEPLOY_ONLY`);

const unread = [];
for (const name of new Set(names)) {
  if (DEPLOY_ONLY.includes(name)) { if (!readInDeploy(name)) unread.push(`${name}: not read in ${DEPLOY_FILES.join(', ')}`); }
  else if (!readInCode(name)) unread.push(`${name}: not read in apps/server/src or apps/compiler`);
}
check(unread.length === 0, `deploy/README.md lists these as stable settings (docs/STABILITY.md, "Settings"), but nothing reads them any more:\n  - ${unread.join('\n  - ')}\nWithin 1.x a stable setting keeps its name`);

console.log(`stable settings: ${new Set(names).size} variables, all read; ALL PASSED`);
