# Security Policy

## Supported versions

Aldine is pre-1.0. Only the latest release (and `main`) receives security fixes.

## Reporting a vulnerability

Please **do not open a public issue** for security problems.

Use [GitHub private vulnerability reporting](../../../security/advisories/new)
("Report a vulnerability" on the repo's Security tab). You'll get an initial
response within 72 hours. Coordinated disclosure is appreciated; we'll credit
you in the fix's release notes unless you prefer otherwise.

## Scope notes for self-hosters

- Aldine's compiler container is sandboxed (no network egress, dropped
  capabilities, memory and PID limits, restricted shell-escape), but LaTeX is a
  Turing-complete language processing untrusted input. Treat the compiler
  container as semi-trusted and keep the isolation that ships in both
  `docker-compose.yml` and `deploy/docker-compose.full.yml`: the `internal: true`
  backend network, `cap_drop: [ALL]`, `no-new-privileges`, and the memory/PID
  bounds (the full file adds a CPU cap). If you write your own compose file,
  carry them over. Both the compiler and the app serve as the unprivileged
  user `aldine`; the `cap_add` lines in the compose files exist only so their
  entrypoint can hand the volumes to that user (deploy/README.md,
  "Unprivileged containers"). The AWS Fargate stack in `deploy/aws` runs the
  compiler in the app's task, with the task's network and role: it does not
  have this isolation (deploy/aws/README.md).
- The runner (experimental, off by default) executes code people type. It
  is only as safe as its container settings: use
  `deploy/docker-compose.runner.yml` unchanged (no network, a separate
  unprivileged job user, read-only root, dropped capabilities, Docker's
  default seccomp profile, limits). The runner checks most of these at start
  and refuses jobs when one is missing. Hosts that cannot accept the risk of
  a kernel exploit from inside a container keep it off. See
  [docs/RUNNER.md](../docs/RUNNER.md).
- Auth is **off by default** (single-tenant). Before exposing an instance to
  the internet, set `AUTH_ENABLED=1` and serve over HTTPS (the `tls` profile in
  `deploy/docker-compose.full.yml` ships a Caddy config that gets certificates for you).
- A state-changing request or collab socket that a browser sends from
  another origin is refused (403): the origin must be the host of
  `ALDINE_PUBLIC_URL` (or, when that is unset, the host the request was sent
  to), an IP address or `localhost` the request was sent to, or one listed in
  `ALDINE_ALLOWED_ORIGINS`. Set `ALDINE_PUBLIC_URL` to also refuse pages that
  rebind their DNS name to your server. Clients that send no `Origin` (curl,
  agents) and bearer-token requests are not affected. The API takes JSON
  bodies only (415 otherwise), except the ZIP import's upload.
- Session cookies are HTTP-only and revocable server-side; passwords are
  scrypt-hashed. They carry the Secure flag when `ALDINE_PUBLIC_URL` starts
  with `https`; behind HTTPS without it, set `COOKIE_SECURE=1` (the prod
  overlay does).
- Password sign-up is open to anyone who can reach the instance (unless
  `ALDINE_SIGNUP=approval` keeps every new account, password or single
  sign-on, out until an administrator approves it: deploy/README.md,
  "Approving new accounts"), and the typed address starts unconfirmed:
  projects shared with that address and
  `ALDINE_ADMIN_EMAILS` ignore the account until it follows the one-time link
  sent to the address (logged for the operator when no email transport is
  set) or completes a password reset. Accounts from before this check and
  single sign-on accounts count as confirmed (deploy/README.md, "Sign-up and
  invites").
- Password sign-in is limited per client address and, with exponential
  backoff, per account across all addresses (unknown addresses alike). A
  browser that signed in to the account before carries a signed device
  cookie that exempts it from the per-account wait, so knowing an address is
  not enough to lock its owner out. The cookie is bound to the account's
  current password, so a password change or reset ends every exemption
  issued before it, and signing up issues none.
- Every page of the app carries a Content-Security-Policy: it runs scripts from
  the instance only (and the one that stands in `index.html`, by its hash), no
  `eval`, no script put into the page as text, and connects to the instance
  alone. Styles may stand inline, because the editor, formulas and the PDF
  view write them while they work. The PDF viewer inside an assistant carries
  a policy of its own, whatever `ALDINE_CSP` says, that lets it ask the instance
  for the PDF and nothing else. JSON answers allow nothing. On an instance with plugins of its own the
  policy of the app's pages is only reported until `ALDINE_CSP=on` is set, so
  that no plugin stops working with an update. `report` or `off` relaxes it, and
  `ALDINE_CSP_ALLOW` adds origins for a plugin (deploy/README.md). The
  end-to-end suites fail when a page breaks its policy.
- Single sign-on never signs into an existing account that merely shares an
  email address: not a password account, not another provider's, not another
  OIDC identity. With OpenID Connect the address is used only when the IdP
  marks it verified; `OIDC_EMAIL_VERIFIED=trust` drops that check and is safe
  only where users cannot edit their address at the IdP (docs/OIDC.md).
  LDAP and SAML addresses are trusted unless `LDAP_EMAIL_VERIFIED` or
  `SAML_EMAIL_VERIFIED` is `ignore`: the protocols have no word for it. The
  one account a first sign-in takes by its address is one the Overleaf
  importer made for that sign-in.
- With LDAP, Aldine passes the password to the directory over a checked TLS
  connection and does not store or log it. Empty passwords are refused before the
  directory is asked, names are escaped in filters and DNs, and wrong
  passwords are held back before the directory locks the person
  (`LDAP_MAX_FAILURES`, docs/LDAP.md).
- With SAML, only signed bytes are read, one assertion in one place, for this
  server, in time, once, and in answer to a request of the same browser.
  Signatures are checked by node-saml; docs/SAML.md lists the checks and
  `apps/server/test/saml-attacks.test.mjs` the attacks they are tested with.
- A directory or SAML identity provider can name administrators, if a setting
  says so. The right lapses seven days after the person's last sign-in.
- Single-sign-on accounts have no password and cannot be given one, so a
  person the IdP or directory disables (or an allowed-groups setting stops admitting) cannot
  sign in again. Existing sessions end at their expiry (30 days after their
  last use, 90 days after the sign-in at most, or less with
  `ALDINE_SESSION_IDLE_DAYS` and `ALDINE_SESSION_MAX_DAYS`) unless an
  administrator ends them or disables the account on `/admin`. Access tokens
  end with a missing sign-in only where `ALDINE_TOKENS_NEED_SIGNIN_DAYS` is set.
- An administrator (`ALDINE_ADMIN_EMAILS`) can disable or delete an account
  on `/admin`. A disabled account is refused on every path: its sessions end
  at once, password and single sign-on are refused, its access tokens,
  OAuth refresh tokens and MCP calls are rejected, and its collab sockets are
  closed on every app node. The page cannot disable or delete its own
  account or another one on `ALDINE_ADMIN_EMAILS`, nor confirm an address on
  that list by hand or show its reset link. Every account action is logged
  with who did what to whom (deploy/README.md, "Managing accounts").
  An administrator is trusted with the accounts: on a server without email
  the reset link they are shown lets them set any other password account's
  password, and deleting an account can give its projects to them.
- The datastore keeps no live credential: session ids, password-reset
  tokens and access tokens are stored as SHA-256 digests, so a copy of the
  datastore or a backup signs nobody in. Rows an earlier release stored are
  rewritten when the server starts, and their sessions stay signed in. A new
  password ends every reset link of the account.

## Hall of fame

Reporters of validated vulnerabilities are listed here. Nothing yet — be the
first.
