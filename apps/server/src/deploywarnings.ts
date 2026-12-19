/**
 * Settings that make an instance unsafe or unfair without breaking it, so
 * nothing else would tell the operator. Each is a log line, never a refusal:
 * the e2e suite and local development use some of them on purpose.
 */

/** Flags meant for the test suite or a closed setup, named at every start. */
export function dangerousFlagWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const out: string[] = [];
  if (env.ALDINE_TEST_HOOKS === '1') {
    out.push('[aldine] WARNING: ALDINE_TEST_HOOKS=1 serves unauthenticated test routes and exposes confirmation links. It is for the test suite only; unset it on any instance people use.');
  }
  if (env.ALDINE_RESET_ECHO === '1') {
    out.push('[aldine] WARNING: ALDINE_RESET_ECHO=1 returns password-reset tokens to whoever requests a reset, so anyone can take over any password account. Unset it unless only trusted people can reach this server.');
  }
  return out;
}

/** The Postgres password deploy/docker-compose.full.yml falls back to is public. */
export function defaultCredentialWarnings(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = (env.DATABASE_URL || '').trim();
  if (!raw) return [];
  let password = '';
  try { password = decodeURIComponent(new URL(raw).password); } catch { return []; }
  if (password !== 'aldine') return [];
  return ['[aldine] WARNING: DATABASE_URL uses the default Postgres password "aldine". Set POSTGRES_PASSWORD and the password in DATABASE_URL to a secret value (deploy/README.md, "Datastore").'];
}

/**
 * With TRUST_PROXY off, a request a nearby proxy forwarded carries
 * X-Forwarded-For and arrives from that proxy's address. Every visitor then
 * has the same address, so the per-address rate limits (sign-in, sign-up,
 * password reset) become one bucket that a single client can empty for all.
 * Trust is not switched on here: the app cannot tell a proxy from a client
 * that writes the header itself on a port published through Docker.
 */
export function untrustedProxyWarning(trustProxy: string | undefined, socketAddress: string | undefined, forwardedFor: unknown, isNearby: (address: string) => boolean): string | null {
  const v = (trustProxy || '').trim();
  if (v && v !== '0') return null;
  if (typeof forwardedFor !== 'string' || !forwardedFor.trim()) return null;
  if (!socketAddress || !isNearby(socketAddress)) return null;
  return `[aldine] WARNING: requests arrive through a proxy at ${socketAddress} (they carry X-Forwarded-For), but TRUST_PROXY is not set, so every visitor shares one rate-limit bucket. Behind the bundled Caddy or your own reverse proxy, set TRUST_PROXY=1 and publish the app port on 127.0.0.1 only (ALDINE_APP_BIND=127.0.0.1).`;
}
