import { defineConfig } from '@playwright/test';
import { tourSeen } from './fixtures';

/** Auth-enabled stack on :3200, isolated from the main (no-auth) suite. A
 *  stub of orcid.org on :4929 backs the ORCID sign-in tests and a mock
 *  OpenID Connect provider on :4930 (Authentik-shaped issuer with a path) the
 *  OIDC ones, restricted to the `aldine-users` group; Google and GitHub stay
 *  unconfigured on purpose. A second server on :3210 runs with
 *  ALDINE_SIGNUP=approval for approval.spec.ts and
 *  ALDINE_OAUTH_REGISTRATION=closed for oauth-closed.spec.ts (its
 *  ALDINE_PUBLIC_URL lets it build the welcome mail), and a third on
 *  :3211 with OIDC_LOGOUT=idp for the sign-out tests in oidc.spec.ts and
 *  ALDINE_STORAGE_QUOTA_MB=1 for storage.spec.ts; both
 *  serve the web build the first one made, so they must stay after that one
 *  in the list. Ports:
 *  E2E_AUTH_PORT, E2E_AUTH_MOCK_PORT, E2E_AUTH_OIDC_PORT,
 *  E2E_AUTH_APPROVAL_PORT and E2E_AUTH_LOGOUT_PORT; a second checkout must
 *  override all five, or it reuses this one's servers. */
const PORT = Number(process.env.E2E_AUTH_PORT || 3200);
const MOCK = Number(process.env.E2E_AUTH_MOCK_PORT || 4929);
const OIDC = Number(process.env.E2E_AUTH_OIDC_PORT || 4930);
const APPROVAL = Number(process.env.E2E_AUTH_APPROVAL_PORT || 3210);
const LOGOUT = Number(process.env.E2E_AUTH_LOGOUT_PORT || 3211);
const BASE = process.env.ALDINE_AUTH_URL || `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './auth-tests',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  retries: 1,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: BASE, storageState: tourSeen(BASE, `http://localhost:${APPROVAL}`, `http://localhost:${LOGOUT}`), colorScheme: 'dark', trace: 'retain-on-failure', viewport: { width: 1440, height: 900 } },
  webServer: process.env.ALDINE_AUTH_URL ? undefined : [
    {
      command: `E2E_AUTH_MOCK_PORT=${MOCK} node auth-tests/mock-orcid.mjs`,
      port: MOCK,
      reuseExistingServer: true,
      timeout: 10_000,
    },
    {
      command: `E2E_AUTH_OIDC_PORT=${OIDC} node auth-tests/mock-oidc.mjs`,
      port: OIDC,
      reuseExistingServer: true,
      timeout: 10_000,
    },
    {
      command: `npm run build -w apps/web && mkdir -p .data-auth-runner/work && (RUNNER_INSECURE_DEV=1 RUNNER_SOCKET=$(pwd)/.data-auth-runner/r.sock RUNNER_WORK=$(pwd)/.data-auth-runner/work node apps/runner/server.js &) && PORT=${PORT} AUTH_ENABLED=1 ALDINE_RUNNER_TIMEOUT_S=8 ALDINE_RUNNER_SOCKET=$(pwd)/.data-auth-runner/r.sock ALDINE_RUNNER_USERS=runner-e2e@test.com ALDINE_RUNNER_ALLOW_INSECURE=1 ALDINE_MCP=1 ALDINE_ADMIN_EMAILS=admin@test.com ALDINE_RESET_ECHO=1 ALDINE_TEST_HOOKS=1 TRUST_PROXY=1 RL_REGISTER_BURST=200 RL_MCP_BURST=1000 DATA_DIR=$(pwd)/.data-auth META_DIR=$(pwd)/.secrets-auth ORCID_CLIENT_ID=test-orcid ORCID_CLIENT_SECRET=test-orcid-secret ORCID_API_BASE=http://localhost:${MOCK} ORCID_PUB_API_BASE=http://localhost:${MOCK} OIDC_ISSUER=http://localhost:${OIDC}/application/o/aldine/ OIDC_CLIENT_ID=aldine-e2e OIDC_CLIENT_SECRET=aldine-e2e-secret OIDC_ALLOWED_GROUPS=aldine-users npx tsx apps/server/src/index.ts`,
      cwd: '../..',
      port: PORT,
      reuseExistingServer: true,
      timeout: 600_000,
    },
    {
      command: `PORT=${APPROVAL} ALDINE_PUBLIC_URL=http://localhost:${APPROVAL} AUTH_ENABLED=1 ALDINE_SIGNUP=approval ALDINE_OAUTH_REGISTRATION=closed ALDINE_ADMIN_EMAILS=admin@test.com ALDINE_TEST_HOOKS=1 TRUST_PROXY=1 RL_REGISTER_BURST=200 DATA_DIR=$(pwd)/.data-auth-approval META_DIR=$(pwd)/.secrets-auth-approval CACHE_DIR=$(pwd)/.data-auth-approval/cache OIDC_ISSUER=http://localhost:${OIDC}/application/o/aldine/ OIDC_CLIENT_ID=aldine-e2e OIDC_CLIENT_SECRET=aldine-e2e-secret npx tsx apps/server/src/index.ts`,
      cwd: '../..',
      port: APPROVAL,
      reuseExistingServer: true,
      timeout: 300_000,
    },
    {
      command: `PORT=${LOGOUT} AUTH_ENABLED=1 OIDC_LOGOUT=idp PLUGINS_DIR=$(pwd)/apps/e2e/fixtures/own-plugins ALDINE_STORAGE_QUOTA_MB=1 TRUST_PROXY=1 RL_REGISTER_BURST=200 DATA_DIR=$(pwd)/.data-auth-logout META_DIR=$(pwd)/.secrets-auth-logout CACHE_DIR=$(pwd)/.data-auth-logout/cache OIDC_ISSUER=http://localhost:${OIDC}/application/o/aldine/ OIDC_CLIENT_ID=aldine-e2e OIDC_CLIENT_SECRET=aldine-e2e-secret npx tsx apps/server/src/index.ts`,
      cwd: '../..',
      port: LOGOUT,
      reuseExistingServer: true,
      timeout: 300_000,
    },
  ],
});
