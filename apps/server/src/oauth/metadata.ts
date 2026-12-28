/**
 * Discovery documents (RFC 9728 protected-resource metadata, RFC 8414
 * authorization-server metadata) and the /mcp bearer challenge. Aldine is both
 * the resource server and its own authorization server, so every URL hangs
 * off one issuer = publicBase(req).
 */
import { outsideOff } from '../outside.js';

export const SCOPE = 'projects';

/** Canonical resource identifier of the MCP server (RFC 8707): `<issuer>/mcp`. */
export function resourceUri(issuer: string): string {
  return `${issuer.replace(/\/$/, '')}/mcp`;
}

/**
 * Is `presented` the same resource as `<issuer>/mcp`? Scheme and host compare
 * case-insensitively, a trailing slash is tolerated, nothing else is
 * (no query, no fragment, no default-port aliasing games).
 */
export function isOurResource(issuer: string, presented: string): boolean {
  let a: URL, b: URL;
  try { a = new URL(resourceUri(issuer)); b = new URL(presented); } catch { return false; }
  if (b.search || b.hash || b.username || b.password) return false;
  return a.origin.toLowerCase() === b.origin.toLowerCase() && a.pathname === b.pathname.replace(/\/$/, '');
}

export function protectedResourceMetadata(issuer: string) {
  return {
    resource: resourceUri(issuer),
    authorization_servers: [issuer],
    bearer_methods_supported: ['header'],
    scopes_supported: [SCOPE],
    resource_name: 'Aldine',
  };
}

/** With registration closed the document names neither way in for an
 *  unknown client: no `registration_endpoint`, and CIMD reported unsupported. */
export function authorizationServerMetadata(issuer: string, opts: { registrationOpen?: boolean } = {}) {
  const open = opts.registrationOpen ?? true;
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    ...(open ? { registration_endpoint: `${issuer}/oauth/register` } : {}),
    revocation_endpoint: `${issuer}/oauth/revoke`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    client_id_metadata_document_supported: open && !outsideOff(),
    authorization_response_iss_parameter_supported: true,
    scopes_supported: [SCOPE],
  };
}

/** Where a client finds the protected-resource document for `/mcp`: the
 *  RFC 9728 §3.1 location — well-known segment first, then the issuer's path
 *  (the base path, when Aldine is served under one), then `/mcp`. A client
 *  with a prefixed issuer probes exactly this form and the MCP SDK follows
 *  the challenge's URL verbatim. An issuer that is not a URL keeps the plain
 *  suffixed shape. */
export function resourceMetadataUrl(issuer: string): string {
  const base = issuer.replace(/\/$/, '');
  try {
    const u = new URL(base);
    return `${u.origin}/.well-known/oauth-protected-resource${u.pathname.replace(/\/$/, '')}/mcp`;
  } catch {
    return `${base}/.well-known/oauth-protected-resource/mcp`;
  }
}

/** `WWW-Authenticate` value for a /mcp 401 (RFC 6750 §3 + RFC 9728 §5.1). */
export function wwwAuthenticate(issuer: string, opts: { invalidToken: boolean }): string {
  const params = [
    ...(opts.invalidToken ? ['error="invalid_token"', 'error_description="The access token is missing, expired, or revoked"'] : []),
    `resource_metadata="${resourceMetadataUrl(issuer)}"`,
    `scope="${SCOPE}"`,
  ];
  return `Bearer ${params.join(', ')}`;
}
