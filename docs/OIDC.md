# Sign in with your own identity provider (OIDC)

Aldine can use any OpenID Connect provider for sign-in: Keycloak, Authentik,
Authelia, Pocket ID, Dex, or a hosted one. It shows up on the sign-in page as one
more button next to Google, GitHub and ORCID. One OIDC provider per instance.
For a provider that speaks SAML, see [SAML.md](SAML.md); for a directory
without one, [LDAP.md](LDAP.md).

It needs multi-user mode (`AUTH_ENABLED=1`), and `ALDINE_PUBLIC_URL` should be
set (see below). `ALDINE_SSO_ONLY=1` turns password sign-in off, so the OIDC
button and any Google, GitHub or ORCID button you configured are the only
ways in.

## The redirect URI

Register exactly this redirect (callback) URI at your identity provider:

```
<ALDINE_PUBLIC_URL>/api/auth/oauth/oidc/callback
```

For example `https://aldine.example.com/api/auth/oauth/oidc/callback`, or
`https://server.example.com/internal/aldine/api/auth/oauth/oidc/callback` when
Aldine is served under a path prefix (`ALDINE_PUBLIC_URL` then carries the
prefix). Without `ALDINE_PUBLIC_URL` Aldine derives the URI from the request's
host, which behind a proxy is often not what the IdP has on file. Set it.

## Settings

All configuration is environment variables. `OIDC_ISSUER` and
`OIDC_CLIENT_ID` turn the feature on.

| Variable | Default | Meaning |
|---|---|---|
| `OIDC_ISSUER` | — | The issuer URL, as the IdP publishes it. Aldine reads `<issuer>/.well-known/openid-configuration`. An issuer with a path works (`https://auth.example.com/application/o/aldine/`); keep the trailing slash if your IdP shows one. Must be `https`, except for `localhost`. |
| `OIDC_CLIENT_ID` | — | The client ID you registered. |
| `OIDC_CLIENT_SECRET` | unset | Set it for a confidential client: Aldine then authenticates with `client_secret_basic`, or with `client_secret_post` when the IdP's discovery document offers only that. Leave it unset for a public client: PKCE only, no client authentication. PKCE (S256) is used either way. |
| `OIDC_LABEL` | `Single sign-on` | The button text (`Continue with <label>`) and the provider's name on the account page, e.g. `Keycloak` or `University login`. |
| `OIDC_SCOPES` | `openid email profile` | Scopes to request, space- or comma-separated. `openid` is always added. Add `groups` for IdPs that only send groups when asked (Authelia, Pocket ID). |
| `OIDC_ALLOWED_GROUPS` | unset | Comma-separated group names. When set, only members of at least one may sign in with OIDC; everyone else sees "your account is not in a group that may use this Aldine instance". Unset: everyone the IdP authenticates gets in. It gates OIDC sign-in only, not password accounts; see [Access control](#access-control). |
| `OIDC_GROUPS_CLAIM` | `groups` | The claim that lists the groups. Read from the ID token, or from the userinfo endpoint when the ID token has none. A single string counts as one group. |
| `OIDC_EMAIL_VERIFIED` | `require` | `require`: Aldine uses the address only when the IdP says `email_verified: true`. `trust`: it uses whatever address the IdP sends. See below before choosing `trust`. |
| `OIDC_LOGOUT` | `local` | `local`: *Sign out* ends the Aldine session only. `idp`: after ending it, Aldine sends the browser to the IdP's `end_session_endpoint` (RP-Initiated Logout). See [Signing out](#signing-out). |
| `OIDC_POST_LOGOUT_REDIRECT_URI` | `<ALDINE_PUBLIC_URL>/` | With `OIDC_LOGOUT=idp`: where the IdP sends the browser afterwards, as `post_logout_redirect_uri`. Register it at the IdP. |
| `OIDC_LOGOUT_URL` | unset | With `OIDC_LOGOUT=idp`: the sign-out URL to use instead of the discovery document's `end_session_endpoint`, for an IdP that does not advertise one or to send people to a page of your own. |

The boot log names the issuer, the client ID and whether the client is public
or confidential (`[aldine] OIDC sign-in: issuer=… client=… (confidential)`);
the secret is never printed. When some `OIDC_*` variables are set but
`OIDC_ISSUER` or `OIDC_CLIENT_ID` is missing (a typo such as `OIDC_CLIENTID`),
the boot log says which one and the feature stays off. An
`OIDC_EMAIL_VERIFIED` value other than `require` or `trust` is also logged, and
treated as `require`; so is an `OIDC_LOGOUT` value other than `local` or
`idp` (treated as `local`).

Discovery is fetched when Aldine starts and cached for an hour. When the hourly
refresh fails, Aldine keeps using the last good document and retries every 15
seconds. An IdP that is down does not stop Aldine or the other sign-in
providers, and the button still shows:

- If the IdP is unreachable when discovery is fetched and no earlier document
  is cached (the first use after a start), the attempt ends on an Aldine page
  saying "Single sign-on is unavailable: the identity provider at … could not
  be reached (ECONNREFUSED) — try again later". The reason in brackets is the
  network error, and an untrusted certificate or unknown host name is named
  as such (see [Troubleshooting](#troubleshooting)).
- While a discovery document is cached, the button sends the browser straight
  to the IdP, and the browser shows its own connection error. A person who
  comes back from the IdP while it is down sees "the identity provider did
  not answer the token request".

Every sign-in failure ends on a short Aldine page with the reason and a *Back
to sign-in* link.

### A private CA or a self-signed certificate

Aldine checks the IdP's TLS certificate against Node's built-in CA list. If
your IdP uses an internal CA, mount the CA certificate into the container and
point `NODE_EXTRA_CA_CERTS` at it:

```yaml
services:
  app:
    environment:
      NODE_EXTRA_CA_CERTS: /etc/aldine/ca.pem
    volumes:
      - ./ca.pem:/etc/aldine/ca.pem:ro
```

Without it, sign-in says the identity provider "presented a TLS certificate
that is not trusted (UNABLE_TO_GET_ISSUER_CERT_LOCALLY …)".

## What Aldine checks

- Authorization code flow with PKCE (S256), `state` and `nonce`. The PKCE
  verifier and nonce are derived from a random value kept in the same
  short-lived (10 minutes), HttpOnly state cookie as the state, so they are
  bound to that one attempt and never sent to the IdP in the clear.
- The ID token's signature against the issuer's JWKS, using only the
  asymmetric algorithms the discovery document lists (RS256 when it lists
  none). Unsigned tokens (`alg: none`) and HMAC-signed tokens (`HS256` and
  friends) are refused, so an IdP must sign with a key pair.
- `iss` exactly as the IdP spells it, `aud` containing the client ID, `azp`
  when there are several audiences, `exp`, `iat` (at most 10 minutes old,
  60 seconds of clock skew tolerated) and the `nonce`.
- The `iss` parameter on the callback, when the IdP sends one (RFC 9207). An
  IdP that advertises `authorization_response_iss_parameter_supported` must
  send it; a callback without it is refused.
- Userinfo is consulted only for claims the ID token lacks (Authelia 4.39+
  puts email and groups only there), and only when its `sub` matches.

Verification uses [jose](https://github.com/panva/jose); Aldine does not parse
or verify JWTs itself.

## Accounts and email addresses

An OIDC account is keyed by the issuer and the IdP's `sub`, not by the email
address. Signing in again finds the same account even after the address
changes at the IdP.

- With a verified address (or `OIDC_EMAIL_VERIFIED=trust`), the account gets
  that address, and collaborators can invite it by email.
- Without one, the account has no email address at all, like an ORCID account
  with a private email. It cannot be matched to an existing account by address
  and cannot be invited by email. The first later sign-in that brings a
  verified address gives the account that address, unless another account
  already has it.
- After that, the address stays as it is. Aldine does not follow a change of
  address at the IdP, because project invites and shares are matched by the
  address on the account.
- A single-sign-on login never takes over an account that already exists with
  the same address: not a password account ("sign in with your password
  instead"), not an account from another provider, and not another OIDC
  identity that happens to share the address. A password account can connect
  its identity on purpose instead; see the next section.
- Further addresses an account added in Account settings (below) never link
  a single-sign-on login either. An IdP that reports one is refused as above,
  and creates no second account. One that is still waiting for confirmation
  counts for nothing: a login with it is a new account, which then has the
  address, and the account that added it can no longer confirm it.
- An account created by single sign-on can add further addresses, but keeps
  the primary address its provider gave it.

### Further email addresses

People use more than one address, and collaborators invite whichever one they
know. In **Account settings → Profile → Email addresses** a person adds
further addresses to their account (up to 10). Each one counts only once the
link mailed to it is followed (on a server without email, the link is in the
server log for the administrator to pass on). From then on:

- sharing a project with it, or inviting it, shares with the account, and
  invitations sent to it before it was confirmed can be accepted;
- it signs in with the account's password, and "Forgot password" sends a
  reset link to it;
- it belongs to that account alone: signing up with it, adding it to another
  account, or a single-sign-on login reporting it is refused with "An account
  with that email already exists", the answer sign-up already gives.

Adding an address asks for the password, or a sign-in in the last 10
minutes, since a confirmed address can reset the password. A confirmed
address can be made primary (where Aldine sends mail, and the address
`ALDINE_ADMIN_EMAILS` and `ALDINE_RUNNER_USERS` are compared with; further
addresses never count there). Removing one ends the access it gave: open
editors reconnect and are let in only where the account still has access.
Removing an address or changing the primary one voids reset links already
sent. Failed sign-ins count against the account, whichever of its addresses
was typed. The admin page lists each account's further addresses and whether
they are confirmed.

If someone signed up with an address and never confirmed it, nobody else can
confirm it. Its owner reclaims it with "Forgot password" for that address:
the reset link proves the address and opens that account, which they then
delete. Servers with `ALDINE_SSO_ONLY` take no further addresses: an account
there keeps the address its provider gives it.

### Connecting single sign-on to a password account

Someone who has a password account can add single sign-on to it: Account
settings, Sign-in methods, Connect. The same works for ORCID, Google and
GitHub login when they are configured. After that the person can sign in
either way, and both open the same account with the same projects.

- Connect goes through the IdP's normal sign-in, and the callback links the
  identity (issuer and `sub`, as above) to the signed-in account, never the
  address. The attempt is bound to the session that started it, so finishing
  it in another session or after signing out connects nothing.
- Connecting from a session older than 10 minutes asks for the account's
  password first. Under `ALDINE_SSO_ONLY=1` it asks the person to sign in
  again instead.
- An identity that already has an account of its own, or is connected to
  another account, is refused: "This Single sign-on account already signs in
  to another account on this server, so it cannot be connected to yours." (the
  provider's label replaces "Single sign-on"). An account connects one
  identity per provider.
- `OIDC_ALLOWED_GROUPS` applies to connecting and to every later sign-in, as
  do disabled accounts and `ALDINE_SIGNUP=approval`: a connected identity
  signs in only while the account itself may.
- Disconnect removes the identity again. It is refused when it is the last
  way to sign in, which happens only under `ALDINE_SSO_ONLY=1` (the password
  does not count there) or when the other providers are no longer configured.
- Accounts created by single sign-on cannot connect another provider; they
  keep signing in with theirs alone.
- A connected ORCID iD counts as the account's own: invitations to it reach
  the account, including ones sent before it was connected, and so do
  projects shared with it. Disconnecting ORCID ends both.
- `/admin` lists every way an account signs in, in its Sign-in column.

Choose `OIDC_EMAIL_VERIFIED=trust` only when users cannot set or change their
own email address at the IdP (addresses come from a directory you control).
Otherwise anyone who can edit their IdP profile can pick any address.

The same goes for an IdP that reports `email_verified: true` for every
address, including ones users typed in themselves: that is `trust` under
another name. A verified address decides who receives project invites sent to
it, and whether the account is an instance administrator
(`ALDINE_ADMIN_EMAILS`). So before relying on either:

- Make sure users cannot change their own address at the IdP, or that a
  change goes through verification. For Authentik and Pocket ID this is a
  setting; see their recipes below.
- Create the administrator accounts (sign in once as each address in
  `ALDINE_ADMIN_EMAILS`) before you open OIDC sign-in to everyone.

### Changing `OIDC_ISSUER`

The account is keyed by the issuer URL exactly as the IdP spells it, so any
change of that URL gives everyone new identities, even when the IdP itself is
the same: a new host name, an Authentik application slug that was renamed, or
a Keycloak upgrade that dropped the `/auth` prefix (`/auth/realms/x` became
`/realms/x`). A person whose old account has a verified address is then
refused with "An account with this email already belongs to a different
single sign-on identity — ask the administrator for help."; a person without
an address gets a new, empty account.

If you can, keep the old issuer URL (Keycloak can still serve `/auth` with
`--http-relative-path=/auth`). Otherwise move each account onto its new
identity. The subject is `oidc:<16 characters>:<sub>`; compute it for the new
issuer with

```sh
node -e "const [i,s]=process.argv.slice(1);console.log('oidc:'+require('crypto').createHash('sha256').update(i).digest('base64url').slice(0,16)+':'+s)" 'https://new-issuer.example.com/realms/x' '<sub>'
```

using the issuer exactly as the new discovery document reports it. Then:

- **SQLite** (the default), while Aldine runs:
  `docker compose exec -u aldine app sqlite3 /secrets/aldine.db "UPDATE users SET subject = '<new subject>' WHERE subject = '<old subject>';"`
- **Postgres** (`DATABASE_URL`):
  `UPDATE users SET subject = '<new subject>' WHERE subject = '<old subject>';`
- **JSON files** (`ALDINE_DATASTORE=json`): stop Aldine, change the `subject` of the
  account in `users.json` in `META_DIR`, and start Aldine again. Aldine keeps
  that file in memory while running, so an edit made while it runs is lost.

For an account that has a verified address, removing its `subject` (set it to
`NULL`, or delete the field) is enough: the next sign-in with that address
binds the new identity.

An identity connected to a password account (see above) is in
`sign_in_links` (`sign_in_links.json` for JSON files) under the same subject:
change it there with `UPDATE sign_in_links SET subject = '<new subject>' WHERE
subject = '<old subject>';`, or let the person disconnect and connect it again
from Account settings.

## Profile pictures

When the IdP sends a `picture` claim (in the ID token, or from userinfo when
the ID token has none), Aldine shows that picture instead of the initials: on
the account button and to co-authors in the editor's list of people. Google
and GitHub sign-in do the same with their profile pictures.

Aldine fetches the picture itself, once per sign-in and at most once a day
while the URL stays the same, and keeps a copy in `META_DIR/meta/avatars/`.
Browsers load it from Aldine (`/api/users/<id>/avatar`, signed-in accounts
only), never from the IdP. So co-authors' addresses don't reach the IdP, and
a picture that only signed-in IdP users may load still shows.

- Accepted: PNG, JPEG, GIF and WebP up to 1 MB, from an `https` URL (plain
  `http` only when the issuer is on `localhost`) or a base64 `data:` URI.
  SVG is refused, because it can carry script. Redirects are not followed.
- A picture that cannot be fetched is logged
  (`[aldine] profile picture from oidc for account … not stored: …`) and
  sign-in goes on; the account keeps its earlier picture or its initials.
- When the IdP stops sending `picture`, the next sign-in removes the copy.
  Deleting the account removes it too.
- `ALDINE_AVATARS=0` turns all of this off: Aldine fetches nothing and shows
  initials.

## Signing out

By default *Sign out* ends the Aldine session and nothing else. The person
stays signed in at the IdP, so the next click on the single sign-on button
signs them straight back in without a prompt. With `ALDINE_SSO_ONLY=1` on a
shared or lab machine, that looks as if signing out did not work.

`OIDC_LOGOUT=idp` adds the IdP's sign-out (OpenID Connect RP-Initiated
Logout 1.0). Aldine first ends its own session and clears the cookie, then
sends the browser to the IdP's `end_session_endpoint` with:

- `id_token_hint`: the ID token of the sign-in, which Aldine keeps with the
  session and deletes with it
- `client_id`: `OIDC_CLIENT_ID`
- `post_logout_redirect_uri`: `OIDC_POST_LOGOUT_REDIRECT_URI`, by default
  `<ALDINE_PUBLIC_URL>/`
- `state`: a random value

What happens next is up to the IdP: it may end its own session, ask whether
to sign out of every application, or sign out of Aldine alone, and then
returns the browser to `post_logout_redirect_uri` if that URI is registered
for the client. Register it, or most IdPs stop on their own page.

- Only sessions that began with an OIDC sign-in go to the IdP. Password,
  GitHub, Google and ORCID sessions sign out as before. Sessions signed in
  before the upgrade carry no ID token and sign out locally once.
- The endpoint comes from the discovery document, checked like the other
  endpoints (`https`, or `http` to `localhost` for a local IdP).
  `OIDC_LOGOUT_URL` replaces it; Aldine appends the same parameters.
- When the IdP advertises no `end_session_endpoint` and `OIDC_LOGOUT_URL` is
  not set, the boot log says so and sign-out stays local.
- Signing out at the IdP does not end Aldine sessions on other browsers or
  devices (no back-channel logout); see [Access control](#access-control) for
  ending them.

## Access control

- Accounts created by single sign-on never have a password. Aldine refuses to
  set one, sends no reset link for them, and refuses password sign-in, so
  every sign-in goes through the IdP and `OIDC_ALLOWED_GROUPS`.
- `OIDC_ALLOWED_GROUPS` gates OIDC sign-in only. Anyone can still register a
  password account unless `ALDINE_SSO_ONLY=1` is set. If the group is meant to
  decide who uses the instance, set `ALDINE_SSO_ONLY=1` as well.
- Without a group to gate on, `ALDINE_SIGNUP=approval` lets you decide
  instead: a first OIDC sign-in, like a password sign-up, creates an account
  that waits until an administrator approves it on `/admin`
  ([deploy/README.md](../deploy/README.md#approving-new-accounts)).
- Group membership and the IdP account are checked at sign-in. Removing
  someone from the group, or disabling them at the IdP, takes effect at their
  next sign-in. Until then their Aldine session (30 days from its last use,
  90 days from the sign-in at most) and any access tokens they created keep
  working. To cut access at once, disable the
  account on `/admin` (Manage, then Disable account): that ends its sessions
  and refuses its tokens, here and on every app node (deploy/README.md,
  "Managing accounts"). Without an administrator account, remove the
  person's sessions and tokens by hand:
  - **SQLite**, while Aldine runs, in
    `docker compose exec -u aldine app sqlite3 /secrets/aldine.db`:
    `DELETE FROM sessions WHERE user_id = '<id>'; UPDATE tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ') WHERE user_id = '<id>' AND revoked_at IS NULL; UPDATE refresh_tokens SET revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ') WHERE user_id = '<id>' AND revoked_at IS NULL;`
  - **Postgres**:
    `DELETE FROM sessions WHERE user_id = '<id>'; UPDATE tokens SET revoked_at = now()::text WHERE user_id = '<id>' AND revoked_at IS NULL; UPDATE refresh_tokens SET revoked_at = now()::text WHERE user_id = '<id>' AND revoked_at IS NULL;`
  - **JSON files**: stop Aldine, remove that user's entries from
    `sessions.json`, `tokens.json` and `refresh_tokens.json` in `META_DIR`,
    and start Aldine again.

  The user id is in `users.json` or the `users` table, and in the
  `/api/admin/users` response for an instance administrator.

## Setup recipes

Replace `aldine.example.com` with your `ALDINE_PUBLIC_URL`. A recipe that
was checked against a running copy of that IdP says so; the others follow the
IdP's documentation.

### Keycloak

Verified against Keycloak 26.0 on 2026-09-23 (confidential client, groups in
the ID token and in userinfo only).

1. In your realm: **Clients → Create client**. Client type *OpenID Connect*,
   Client ID `aldine`.
2. **Capability config**: *Client authentication* on (confidential) and
   *Standard flow* on; everything else off.
3. **Login settings**: *Valid redirect URIs*
   `https://aldine.example.com/api/auth/oauth/oidc/callback`, *Web origins*
   `https://aldine.example.com`.
4. **Credentials** tab: copy the client secret.
5. Optional, for `OIDC_ALLOWED_GROUPS`: **Clients → aldine → Client scopes
   tab → aldine-dedicated → Add mapper → By configuration → Group
   Membership**. Token claim name `groups`, *Full group path* off (otherwise
   the claim holds `/aldine-users` and nobody matches), *Add to ID token* on.
   With *Add to ID token* off and *Add to userinfo* on, Aldine reads the
   groups from userinfo instead.

```
OIDC_ISSUER=https://keycloak.example.com/realms/<realm>
OIDC_CLIENT_ID=aldine
OIDC_CLIENT_SECRET=<client secret>
OIDC_LABEL=Keycloak
```

Keycloak sends `email_verified` from the user's *Email verified* switch; users
created by an admin start unverified. Turn the switch on before they first
sign in to Aldine, or give them the *Verify Email* required action so Keycloak
verifies the address during that first sign-in. An account created without a
verified address gets it at the first later sign-in that brings one.

### Authentik

Verified against Authentik 2026.8.3 on 2026-09-23 (confidential and public
client, groups in the ID token and in userinfo only, `email_verified` false
by default).

1. **Applications → Providers → New Provider → OAuth2/OpenID Provider → Next**.
   Name *Aldine*, *Authorization flow* one of the
   `default-provider-authorization-…-consent` flows. Client type
   *Confidential* (or *Public* if you will not use a secret). Under *Redirect
   URIs/Origins*, **Add entry**: *Strict*,
   `https://aldine.example.com/api/auth/oauth/oidc/callback`.
2. **Signing Key**: *authentik Self-signed Certificate* is preselected when it
   is the only key pair; keep it (or pick another RSA/EC certificate). Without
   one, Authentik signs ID tokens with HS256 and the client secret, which
   Aldine refuses.
3. **Grant types**: Aldine needs only *Authorization Code*; you can untick the
   others. The form ticks all but *Token exchange*, but a provider created
   through a blueprint or the API has none unless you list them
   (`grant_types: [authorization_code]`), and Authentik then answers every
   sign-in with `invalid_request` ("The request is otherwise malformed"). A
   blueprint or API call must also list the scope mappings
   (`goauthentik.io/providers/oauth2/scope-openid`, `-email`, `-profile`) and
   the signing key; the form fills in both.
4. **Applications → Applications → Create**: name *Aldine*, slug `aldine`,
   provider from step 1.
5. Copy the client ID and secret from the provider.

```
OIDC_ISSUER=https://auth.example.com/application/o/aldine/
OIDC_CLIENT_ID=<client id>
OIDC_CLIENT_SECRET=<client secret>   # omit for a public client
OIDC_LABEL=Authentik
```

The issuer ends in the application slug and a slash; the provider page shows
it as *OpenID Configuration Issuer*. Renaming the application slug changes the
issuer (see [Changing `OIDC_ISSUER`](#changing-oidc_issuer)).

The default *profile* scope mapping sends a `groups` claim with the group
names, so `OIDC_ALLOWED_GROUPS` works without extra setup. It is in the ID
token while *Include claims in id_token* (under *Advanced protocol settings*)
is on, the default; with it off, Aldine reads groups, email and name from
userinfo.

The default email mapping sends `email_verified: false` for everyone
(Authentik does not verify addresses), so with the default
`OIDC_EMAIL_VERIFIED=require` people sign in to accounts without an email
address. The provider's *Preview* tab shows the claims your version sends. To
give accounts their addresses, either set `OIDC_EMAIL_VERIFIED=trust`, or
create a scope mapping for scope `email` that returns
`{"email": request.user.email, "email_verified": True}` and select it on the
provider instead of the default *email* mapping; both amount to trusting
Authentik's addresses. That is safe only while users cannot change their own
address: keep *Allow users to change email* off under **System → Settings**
(off by default) and do not grant `goauthentik.io/user/can-change-email` in a
group's attributes.

To sign out of Authentik too when people sign out of Aldine
([Signing out](#signing-out)):

1. On the provider, add `https://aldine.example.com/` to the post logout
   redirect URIs (newer versions list them separately; older ones take them
   under *Redirect URIs/Origins*).
2. Set the provider's *Invalidation flow* to
   `default-provider-invalidation-flow`, which asks whether to sign out of
   Authentik as well or of Aldine only.
3. Discovery already advertises the endpoint
   (`https://auth.example.com/application/o/aldine/end-session/`), so one more
   line is enough:

```
OIDC_LOGOUT=idp
```

### Authelia

Verified against Authelia 4.39.28 on 2026-09-23 (confidential client; email,
name and groups came from userinfo).

In `configuration.yml` (Authelia 4.38 or later), with the secret stored as a
digest (`authelia crypto hash generate pbkdf2 --variant sha512`):

```yaml
identity_providers:
  oidc:
    clients:
      - client_id: 'aldine'
        client_name: 'Aldine'
        client_secret: '$pbkdf2-sha512$310000$...'
        public: false
        authorization_policy: 'two_factor'
        require_pkce: true
        pkce_challenge_method: 'S256'
        redirect_uris:
          - 'https://aldine.example.com/api/auth/oauth/oidc/callback'
        scopes: ['openid', 'email', 'profile', 'groups']
        response_types: ['code']
        grant_types: ['authorization_code']
        token_endpoint_auth_method: 'client_secret_basic'
```

```
OIDC_ISSUER=https://auth.example.com
OIDC_CLIENT_ID=aldine
OIDC_CLIENT_SECRET=<the secret, not the digest>
OIDC_SCOPES=openid email profile groups
OIDC_LABEL=Authelia
```

Authelia 4.39 and later keep email, name and groups out of the ID token and
serve them from the userinfo endpoint; Aldine reads them from there.

`two_factor` stops everyone who has not registered a second factor at
Authelia; use `one_factor` to try the setup first. Authelia only serves
https, so an Authelia with a self-signed or internal certificate also needs
[`NODE_EXTRA_CA_CERTS`](#a-private-ca-or-a-self-signed-certificate) on
Aldine.

### Pocket ID

1. **Administration → OIDC Clients → Add OIDC client**. Name *Aldine*,
   callback URL `https://aldine.example.com/api/auth/oauth/oidc/callback`.
   Turn on *PKCE*. Turn on *Public client* only if you will not use a secret.
2. Copy the client ID and, for a confidential client, the secret (shown once).
3. Optional: restrict the client to user groups in Pocket ID itself, or list
   them in `OIDC_ALLOWED_GROUPS`.

```
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=<client id>
OIDC_CLIENT_SECRET=<client secret>   # omit for a public client
OIDC_SCOPES=openid email profile groups
OIDC_LABEL=Pocket ID
```

The issuer is Pocket ID's public URL (`APP_URL`) with no path.

Pocket ID reports addresses as verified, including ones users set on their
own account page. Before relying on the address for invites or
`ALDINE_ADMIN_EMAILS`, turn off self-service account editing in Pocket ID's
**Application Configuration**, so only an administrator can change an
address.

### Dex

Verified against Dex v2.41.1 on 2026-09-23 (public and confidential client,
static password connector).

In Dex's `config.yaml`:

```yaml
staticClients:
  - id: aldine
    name: Aldine
    secret: <client secret>          # leave out and set `public: true` for a public client
    redirectURIs:
      - 'https://aldine.example.com/api/auth/oauth/oidc/callback'
```

```
OIDC_ISSUER=https://dex.example.com/dex
OIDC_CLIENT_ID=aldine
OIDC_CLIENT_SECRET=<client secret>   # omit for a public client
OIDC_LABEL=Dex
```

The issuer is Dex's `issuer` setting, usually with no trailing slash. Groups
come only from connectors that provide them (LDAP, GitHub, …) and only with
the `groups` scope (`OIDC_SCOPES=openid email profile groups`). The static
password connector sends none, so `OIDC_ALLOWED_GROUPS` turns everyone away
with it.

## Troubleshooting

| Message | Cause |
|---|---|
| `… is unavailable: the identity provider at … could not be reached (…)` | Aldine cannot fetch `<issuer>/.well-known/openid-configuration`: a firewall between Aldine and the IdP, a wrong port, or the IdP is down. The bracket holds the network error (`ECONNREFUSED`, `ETIMEDOUT`, …). Failed lookups are retried after 15 seconds. |
| `… presented a TLS certificate that is not trusted (…)` | The IdP's certificate is self-signed or from an internal CA. Set [`NODE_EXTRA_CA_CERTS`](#a-private-ca-or-a-self-signed-certificate). `ERR_TLS_CERT_ALTNAME_INVALID` means the certificate is for another host name. |
| `… could not be found (ENOTFOUND): its host name does not resolve` | The host in `OIDC_ISSUER` does not resolve from the Aldine server or container (an internal name, or a typo). |
| `… answered with a redirect — use the final URL` | `OIDC_ISSUER` redirects (often `http` to `https`, or a missing path). Use the URL it redirects to. |
| `… the discovery document names issuer "…", not … — check OIDC_ISSUER` | `OIDC_ISSUER` differs from the issuer the IdP publishes (often `http` vs `https`, or a missing path). Copy it from the IdP. |
| `… must use https` | The issuer or an endpoint in the discovery document is plain `http` on a host other than `localhost`. |
| `… signs ID tokens only with algorithms Aldine does not accept` | The IdP signs with HS256 (Authentik without a signing key). Give it an RSA or EC key. |
| `… the ID token signature could not be verified` | The token is signed with a key or algorithm not in the IdP's JWKS or discovery document. |
| `… the identity provider's signing keys could not be fetched from … (…)` | Discovery worked, but the JWKS URL did not answer, answered with an error or a redirect, or timed out. Check that Aldine can reach that URL. |
| `… the ID token is dated in the future (iat claim) — check that the clocks …` | The IdP's clock is more than a minute ahead of Aldine's. Sync both with NTP. |
| `… the ID token has expired (… claim) — check that the clocks …` | The token is past its `exp`, or more than 10 minutes old by Aldine's clock: Aldine's clock runs ahead of the IdP's, or the sign-in took very long. |
| `… the response did not name its identity provider (iss parameter missing)` | The IdP advertises RFC 9207 `iss` but the callback had none; something between the IdP and Aldine rewrote the redirect. |
| `… the ID token was rejected (aud claim)` | `OIDC_CLIENT_ID` is not the client the token was issued to. |
| `… the identity provider refused the sign-in (invalid_client …)` | Wrong `OIDC_CLIENT_SECRET`, or a secret set for a public client (or the other way round). Some IdPs say it in their own words, for example Dex's "Invalid client credentials." |
| `… your account is not in a group that may use this Aldine instance` | `OIDC_ALLOWED_GROUPS` is set and the person's groups claim (checked in the ID token, then userinfo) names none of them. Check `OIDC_GROUPS_CLAIM`, and that the IdP sends groups (Keycloak needs a mapper; Authelia and Pocket ID need the `groups` scope). |
| `OAuth state mismatch — please try again` | The sign-in took more than 10 minutes, cookies are blocked, or the callback was opened in another browser. |
| `An account with this email already exists — sign in with your password instead.` | The address belongs to a password account; single sign-on never takes it over. |
| `An account with this email already belongs to a different single sign-on identity — ask the administrator for help.` (with `OIDC_LABEL` set, the label replaces "single sign-on") | Usually `OIDC_ISSUER` changed. See [Changing `OIDC_ISSUER`](#changing-oidc_issuer) for how to move the account. |
| `This Single sign-on account already signs in to another account on this server, so it cannot be connected to yours.` | Connect from Sign-in methods found an identity that has its own account, or is connected to another one. Sign in with it to find that account. |
| `You were signed out, or signed in to another account, while connecting …` | The Connect callback arrived in a different session than the one that started it. Sign in again and connect from Account settings. |
| `This account signs in with single sign-on, which manages its password.` | Someone tried to set a password on an OIDC account through the API. Single sign-on accounts have no password. |
| `[aldine] OIDC sign-in is off: OIDC_CLIENT_ID is not set` in the boot log | Some `OIDC_*` variables are set but not both required ones. Check the spelling. |
| The IdP reports `redirect_uri` mismatch | The redirect URI at the IdP differs from `<ALDINE_PUBLIC_URL>/api/auth/oauth/oidc/callback` (check the path prefix and trailing slashes). |

Not supported yet: several OIDC providers at once, making someone an
administrator through a group, and signing out of the IdP when signing out of
Aldine.
