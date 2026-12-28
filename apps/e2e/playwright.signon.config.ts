import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { defineConfig } from '@playwright/test';
import { tourSeen } from './fixtures';

/** Sign-in with LDAP and SAML 2.0 against real servers in containers:
 *  OpenLDAP (the test image Overleaf documents its LDAP settings with) and
 *  Keycloak as SAML identity provider. Needs Docker and openssl. Two Aldine
 *  servers cover both ways each can be set up:
 *  - the first: StartTLS, a service account, administrators by group; the
 *    identity provider's metadata from its address, signed requests,
 *    encrypted assertions, sign-out at the identity provider; passwords on;
 *  - the second: LDAPS, binding as the person, an allowed group; the
 *    identity provider's address and certificate as Overleaf has them, a
 *    signed response, an attribute that names the person; no passwords.
 *  Keycloak is on 127.0.0.1 and Aldine on localhost: two sites, so its
 *  answer arrives without Aldine's SameSite cookies, as in production.
 *  Ports: E2E_SIGNON_PORT, E2E_SIGNON_SECOND_PORT, E2E_SIGNON_LDAP_PORT,
 *  E2E_SIGNON_LDAPS_PORT and E2E_SIGNON_SAML_PORT; a second checkout must
 *  override all five. */
const PORT = Number(process.env.E2E_SIGNON_PORT || 3220);
const SECOND = Number(process.env.E2E_SIGNON_SECOND_PORT || 3221);
const LDAP = Number(process.env.E2E_SIGNON_LDAP_PORT || 10389);
const LDAPS = Number(process.env.E2E_SIGNON_LDAPS_PORT || 10636);
const SAML = Number(process.env.E2E_SIGNON_SAML_PORT || 8180);
const BASE = `http://localhost:${PORT}`;
const root = path.resolve(__dirname, '../..');
const idp = path.join(root, '.data-signon-idp');
// Every worker loads this file; only the first process makes the keys.
if (!process.env.TEST_WORKER_INDEX && !process.env.E2E_SIGNON_PREPARED) {
  execFileSync(process.execPath, [path.join(__dirname, 'signon-tests/prepare.mjs'), String(PORT), String(SECOND)], { stdio: 'inherit' });
  process.env.E2E_SIGNON_PREPARED = '1';
}
const container = (name: string) => `aldine-signon-${name}-${PORT}`;
const people = 'ou=people,dc=planetexpress,dc=com';
const env = (vars: Record<string, string | number>) => Object.entries(vars).map(([k, v]) => `${k}='${v}'`).join(' ');
const server = (port: number, name: string, vars: Record<string, string | number>) => env({
  PORT: port, ALDINE_PUBLIC_URL: `http://localhost:${port}`, AUTH_ENABLED: 1, RL_LOGIN_BURST: 500,
  DATA_DIR: path.join(root, `.data-signon-${name}`), META_DIR: path.join(root, `.secrets-signon-${name}`), CACHE_DIR: path.join(root, `.data-signon-${name}/cache`), ...vars,
}) + ' npx tsx apps/server/src/index.ts';

export default defineConfig({
  testDir: './signon-tests',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 1,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: BASE, storageState: tourSeen(BASE, `http://localhost:${SECOND}`), colorScheme: 'dark', trace: 'retain-on-failure', viewport: { width: 1440, height: 900 } },
  webServer: [
    {
      command: `docker rm -f ${container('ldap')} >/dev/null 2>&1; exec docker run --rm --name ${container('ldap')} --cpus 1 --memory 1g -p 127.0.0.1:${LDAP}:10389 -p 127.0.0.1:${LDAPS}:10636 -v ${idp}/tls:/etc/ldap/ssl -v ${idp}/40_people_odd.ldif:/opt/openldap/bootstrap/data/40_people_odd.ldif:ro ghcr.io/rroemhild/docker-test-openldap@sha256:8b0f0547dd880808f9c558d52a084947ba0e00e8f97cde5ea7d3f5a72bc85a0f`,
      port: LDAPS,
      stderr: 'ignore',
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 300_000,
    },
    {
      command: `docker rm -f ${container('keycloak')} >/dev/null 2>&1; exec docker run --rm --name ${container('keycloak')} --cpus 2 --memory 2g -p 127.0.0.1:${SAML}:8080 -e KC_HOSTNAME=http://127.0.0.1:${SAML} -v ${idp}/aldine-realm.json:/opt/keycloak/data/import/aldine-realm.json:ro quay.io/keycloak/keycloak:26.4 start-dev --import-realm`,
      url: `http://127.0.0.1:${SAML}/realms/aldine/protocol/saml/descriptor`,
      reuseExistingServer: false,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 15_000 },
      timeout: 600_000,
    },
    {
      command: `npm run build -w apps/web && ${server(PORT, 'first', {
        ALDINE_ADMIN_EMAILS: 'admin@test.com', RL_REGISTER_BURST: 200,
        LDAP_URL: `ldap://localhost:${LDAP}`, LDAP_STARTTLS: 1, LDAP_TLS_OPTS_CA_PATH: `${idp}/ca.crt`, LDAP_BIND_DN: 'cn=admin,dc=planetexpress,dc=com', LDAP_BIND_CREDENTIALS: 'GoodNewsEveryone',
        LDAP_SEARCH_BASE: people, LDAP_SEARCH_FILTER: '(uid={{username}})', LDAP_LABEL: 'Planet Express', LDAP_PLACEHOLDER: 'Crew name', LDAP_ADMIN_GROUPS: `cn=admin_staff,${people}`,
        SAML_IDP_METADATA: `http://127.0.0.1:${SAML}/realms/aldine/protocol/saml/descriptor`, SAML_LABEL: 'Example University', SAML_LOGOUT: 'idp', SAML_ADMIN_GROUPS: 'it',
        SAML_PRIVATE_CERT: `${idp}/sp.key`, SAML_SIGNING_CERT: `${idp}/sp.crt`, SAML_DECRYPTION_PVK: `${idp}/sp.key`, SAML_DECRYPTION_CERT: `${idp}/sp.crt`,
      })}`,
      cwd: '../..',
      port: PORT,
      reuseExistingServer: false,
      timeout: 900_000,
    },
    {
      command: `SAML_CERT="$(cat ${idp}/idp-cert.txt)" ${server(SECOND, 'second', {
        ALDINE_SSO_ONLY: 1,
        LDAP_URL: `ldaps://localhost:${LDAPS}`, LDAP_TLS_OPTS_CA_PATH: `["${idp}/ca.crt"]`, LDAP_USER_DN: `cn={{username}},${people}`, LDAP_ALLOWED_GROUPS: `ship_crew;cn=odd (group)*,${people}`,
        SAML_ENTRYPOINT: `http://127.0.0.1:${SAML}/realms/aldine/protocol/saml`, SAML_IDENTITY_SERVICE_NAME: 'Log in with Example ID',
        SAML_ID_FIELD: 'urn:oid:0.9.2342.19200300.100.1.1', SAML_GROUPS_FIELD: 'groups', SAML_ALLOWED_GROUPS: 'staff;it',
      })}`,
      cwd: '../..',
      port: SECOND,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
