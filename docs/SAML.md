# Sign in with SAML 2.0 (Shibboleth, DFN-AAI, Keycloak, ADFS)

Aldine can be a SAML 2.0 service provider. People press a button, sign in at
your university's identity provider and come back signed in. Aldine never sees
their password.

It needs multi-user mode (`AUTH_ENABLED=1`) and `ALDINE_PUBLIC_URL`, and stays
off until it is configured. There is one SAML identity provider per instance.
It can run beside [LDAP](LDAP.md), [OpenID Connect](OIDC.md), Google, GitHub,
ORCID and Aldine passwords; `ALDINE_SSO_ONLY=1` turns Aldine passwords off.

## Set it up

1. Make a key pair for Aldine. The identity provider encrypts with it, and
   Aldine signs its requests with it. It is not the certificate of your website.

   ```bash
   openssl req -x509 -newkey rsa:3072 -nodes -days 3650 -subj "/CN=aldine.example.org" \
     -keyout saml.key -out saml.crt
   ```

2. Configure Aldine:

   ```bash
   ALDINE_PUBLIC_URL=https://aldine.example.org
   SAML_IDP_METADATA=https://idp.example.org/idp/shibboleth
   SAML_ID_FIELD=urn:oasis:names:tc:SAML:attribute:pairwise-id
   SAML_LABEL=Example University
   SAML_DECRYPTION_PVK=/etc/aldine/saml.key
   SAML_DECRYPTION_CERT=/etc/aldine/saml.crt
   SAML_PRIVATE_CERT=/etc/aldine/saml.key
   SAML_SIGNING_CERT=/etc/aldine/saml.crt
   ```

   Put these lines into `.env`, pass the variables to the `app` service under
   `environment:` (`deploy/docker-compose.full.yml` already does) and mount the
   two files. The container's user must be able to read the key.

3. Give the identity provider Aldine's metadata,
   `<ALDINE_PUBLIC_URL>/saml/meta`. It answers before the identity provider's
   part is configured, so either side can go first. Whoever wants the values
   by hand:

   | | |
   |---|---|
   | Entity ID | `<ALDINE_PUBLIC_URL>/saml/meta`, or `SAML_ISSUER` |
   | Assertion consumer service (HTTP-POST) | `<ALDINE_PUBLIC_URL>/saml/callback` |
   | Single logout service (HTTP-Redirect) | `<ALDINE_PUBLIC_URL>/saml/logout/callback` |

4. Have it release the address (`mail`), a name (`displayName`, or `givenName`
   and `sn`) and an ID that stays (`pairwise-id`).

Restart, then read the log. It says `[aldine] SAML sign-in: identity provider …`,
or which setting keeps the sign-in off.

## Coming from Overleaf Server Pro

Most settings keep their name without the `OVERLEAF_` in front. This turns the
lines of the Toolkit's `config/variables.env` into Aldine's:

```bash
sed -n 's/^OVERLEAF_\(SAML_[A-Z_]*=\)/\1/p' config/variables.env
```

If Aldine takes over Overleaf's web address, keep `SAML_ISSUER` as it was: the
callback address is the same, so the identity provider needs no change. With
an address of its own, add Aldine there as a new service; both can then run
side by side.

| Overleaf | Aldine | What to know |
|---|---|---|
| `EXTERNAL_AUTH=saml` | — | Setting the variables is enough. LDAP and SAML can both be on. |
| `OVERLEAF_SAML_ENTRYPOINT`, `_CERT` | `SAML_ENTRYPOINT`, `SAML_CERT` | Same. `SAML_IDP_METADATA` replaces both and follows a change of the certificate by itself. |
| `OVERLEAF_SAML_CALLBACK_URL` | — | Fixed: `<ALDINE_PUBLIC_URL>/saml/callback`. |
| `OVERLEAF_SAML_ISSUER` | `SAML_ISSUER` | Same. Unset: the address of the metadata. |
| `OVERLEAF_SAML_AUDIENCE` | `SAML_AUDIENCE` | Same. Unset: the entity ID, and it is always checked. |
| `OVERLEAF_SAML_IDENTITY_SERVICE_NAME` | `SAML_IDENTITY_SERVICE_NAME` or `SAML_LABEL` | The button says "Continue with …". |
| the NameID | `SAML_ID_FIELD` | Aldine's default too, but see [Which ID](#which-id). |
| `OVERLEAF_SAML_EMAIL_FIELD`, `_FIRST_NAME_FIELD`, `_LAST_NAME_FIELD` | `SAML_EMAIL_FIELD`, `SAML_FIRST_NAME_FIELD`, `SAML_LAST_NAME_FIELD` | Same. Unset, Aldine knows the usual names, `urn:oid:` ones included. |
| `OVERLEAF_SAML_UPDATE_USER_DETAILS_ON_LOGIN` | `SAML_UPDATE_USER_DETAILS_ON_LOGIN` | Updates the name. The address stays. |
| `OVERLEAF_SAML_IDENTIFIER_FORMAT` | `SAML_IDENTIFIER_FORMAT` | Same default (`emailAddress`). With `SAML_ID_FIELD` set, no format is asked for. |
| `OVERLEAF_SAML_PRIVATE_CERT`, `_SIGNING_CERT` | `SAML_PRIVATE_CERT`, `SAML_SIGNING_CERT` | Same, or the path of a mounted file. |
| `OVERLEAF_SAML_DECRYPTION_PVK`, `_DECRYPTION_CERT` | `SAML_DECRYPTION_PVK`, `SAML_DECRYPTION_CERT` | Same, or the path of a mounted file. |
| `OVERLEAF_SAML_SIGNATURE_ALGORITHM` | `SAML_SIGNATURE_ALGORITHM` | `sha256` (default) or `sha512`. `sha1` is ignored. |
| `OVERLEAF_SAML_ACCEPTED_CLOCK_SKEW_MS` | `SAML_ACCEPTED_CLOCK_SKEW_MS` | Default 60000, at most 300000. `-1` is ignored: it would accept expired answers for ever. |
| `OVERLEAF_SAML_AUTHN_CONTEXT`, `_DISABLE_REQUESTED_AUTHN_CONTEXT` | `SAML_AUTHN_CONTEXT` | Aldine asks for no particular way of signing in unless you set it, so the second one is not needed. |
| `OVERLEAF_SAML_FORCE_AUTHN` | `SAML_FORCE_AUTHN` | Same. |
| `OVERLEAF_SAML_ADDITIONAL_AUTHORIZE_PARAMS` | `SAML_ADDITIONAL_AUTHORIZE_PARAMS` | Same, a JSON object. |
| `OVERLEAF_SAML_IS_ADMIN_FIELD`, `_IS_ADMIN_FIELD_VALUE` | `SAML_IS_ADMIN_FIELD`, `SAML_IS_ADMIN_FIELD_VALUE` | Same. `SAML_ADMIN_GROUPS` does it by group. |
| `OVERLEAF_SAML_LOGOUT_URL` | `SAML_LOGOUT_URL` with `SAML_LOGOUT=idp` | See [Signing out](#signing-out). |
| `OVERLEAF_SAML_LOGOUT_CALLBACK_URL` | — | Fixed: `<ALDINE_PUBLIC_URL>/saml/logout/callback`. |
| `OVERLEAF_SAML_VALIDATE_IN_RESPONSE_TO`, `_REQUEST_ID_EXPIRATION_PERIOD_MS`, `_CACHE_PROVIDER` | — | Always on, for 10 minutes, bound to the browser. |
| `OVERLEAF_SAML_AUTHN_REQUEST_BINDING`, `_SKIP_REQUEST_COMPRESSION` | — | Aldine sends its request with HTTP-Redirect. |
| `OVERLEAF_SAML_ADDITIONAL_PARAMS`, `_ADDITIONAL_LOGOUT_PARAMS`, `_ATTRIBUTE_CONSUMING_SERVICE_INDEX` | — | Not supported. |

Releases of Overleaf before 5.0 spell the prefix `SHARELATEX_`.

## Which ID

An account is bound to one value from the identity provider. It should stay
for as long as the person is there and never go to somebody else.

- **`pairwise-id`** (`urn:oasis:names:tc:SAML:attribute:pairwise-id`) is made
  for this and is what Shibboleth and DFN-AAI recommend.
- `subject-id`, or `eduPersonUniqueId`, work as well.
- The address is what you get without `SAML_ID_FIELD`, as with Overleaf. It
  breaks when somebody's address changes and is dangerous when addresses are
  given out again.
- A *transient* NameID is new at every sign-in. Aldine refuses it and the log
  says what to set.

Decide before people sign in. Changing it later makes everybody a stranger.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `SAML_IDP_METADATA` | — | The identity provider's metadata: an `https` address (read again every hour; the last good copy is kept if it fails, but never past the `validUntil` it names) or the absolute path of a mounted file. |
| `SAML_IDP_ENTITY_ID` | unset | Which entity, when the metadata holds several. Without metadata: the issuer that answers must name. |
| `SAML_ENTRYPOINT`, `SAML_CERT` | — | Instead of metadata: the sign-on address (HTTP-Redirect) and the signing certificate as one line of base64. Two certificates, separated by a comma, during a change of keys. |
| `SAML_ISSUER` | `<ALDINE_PUBLIC_URL>/saml/meta` | Aldine's entity ID. |
| `SAML_AUDIENCE` | the entity ID | The audience an answer must be for. |
| `SAML_LABEL`, `SAML_IDENTITY_SERVICE_NAME` | `Single sign-on` | The button's text ("Continue with …"). The second is Overleaf's name for it. |
| `SAML_ID_FIELD` | `nameID` | The attribute that names a person for good. |
| `SAML_IDENTIFIER_FORMAT` | `emailAddress` | The NameID format to ask for. `none`: do not ask. |
| `SAML_EMAIL_FIELD`, `SAML_FIRST_NAME_FIELD`, `SAML_LAST_NAME_FIELD` | the usual names | Attributes for address and name. |
| `SAML_EMAIL_VERIFIED` | `trust` | `ignore` if people can write their own address at the identity provider. |
| `SAML_UPDATE_USER_DETAILS_ON_LOGIN` | off | `true`: take the name over at every sign-in. |
| `SAML_GROUPS_FIELD` | the usual names | The attribute with groups, such as `urn:oid:1.3.6.1.4.1.5923.1.1.1.9` for `eduPersonScopedAffiliation` or `urn:oid:1.3.6.1.4.1.5923.1.1.1.7` for `eduPersonEntitlement`. |
| `SAML_ALLOWED_GROUPS` | everyone | Values that may use Aldine, separated by `;`, compared exactly. For example `member@example.org`. |
| `SAML_ADMIN_GROUPS` | nobody | Values that make an administrator, separated by `;`. |
| `SAML_IS_ADMIN_FIELD`, `SAML_IS_ADMIN_FIELD_VALUE` | unset | Administrators by the value of another attribute. |
| `SAML_DECRYPTION_PVK`, `SAML_DECRYPTION_CERT` | unset | Key and certificate for encrypted assertions, as PEM or as a path. |
| `SAML_PRIVATE_CERT`, `SAML_SIGNING_CERT` | unset | Key and certificate to sign requests with, as PEM or as a path. |
| `SAML_SIGNATURE_ALGORITHM` | `sha256` | Or `sha512`. |
| `SAML_AUTHN_CONTEXT` | none | Ways of signing in to demand, for example `https://refeds.org/profile/mfa` for a second factor. An answer that names another one is refused, also a stronger one. |
| `SAML_FORCE_AUTHN` | off | `true`: ask for the password at every sign-in. Only the request says so and Aldine does not check the answer for it. Without `SAML_PRIVATE_CERT` the request is not signed, so somebody at an open session can take it out. Have the identity provider insist on signed requests, or set it there. |
| `SAML_ADDITIONAL_AUTHORIZE_PARAMS` | unset | JSON object of parameters to add to the sign-on address. |
| `SAML_ACCEPTED_CLOCK_SKEW_MS` | `60000` | How far the two clocks may differ. |
| `SAML_LOGOUT`, `SAML_LOGOUT_URL` | `local` | See [Signing out](#signing-out). |
| `SAML_EMAIL_FIELD_NAME` | unset | An older name for `SAML_EMAIL_FIELD`. |
| `SAML_CALLBACK_URL`, `SAML_AUTHN_REQUEST_BINDING`, `SAML_VALIDATE_IN_RESPONSE_TO` | — | Overleaf's; not followed. The log says so at start if one asks for something Aldine does not do. |
| `RL_SAML_BURST`, `RL_SAML_TOTAL_BURST` | `60`, `300` | Answers taken at once from one address (then one per second) and from everybody together (then five per second). Raise the second if more people than that sign in within a minute. |

## Identity providers

### Shibboleth and DFN-AAI

Use the settings above. Shibboleth encrypts by default and needs Aldine's
certificate for it, which the metadata brings. Release `mail`, `displayName`
(or `givenName` and `sn`) to Aldine's entity ID in `attribute-filter.xml`.
`samlPairwiseID` must be defined in `attribute-resolver.xml`; the filter
Shibboleth ships releases it by itself, because Aldine's metadata asks for it.

For a service of one university, exchange the metadata directly with your
identity provider; the federation is not needed. The metadata of a whole
federation cannot be used, and there is no page to choose a home organisation:
one Aldine, one identity provider. If the service has to be registered in
DFN-AAI, enter the entity ID, the addresses and the certificate from step 3
there.

### Keycloak

Under **Clients**, **Import client**, paste Aldine's metadata. Then check in
the client:

- **Sign assertions** on, or **Sign documents**, with `RSA_SHA256`.
- If assertions are encrypted, check that **Encryption key algorithm** is
  **RSA-OAEP-MGF1P** with the digest **SHA-1**. Keycloak's own choice
  (`xmlenc11#rsa-oaep`) is one Aldine's library cannot read; the log names it.
  SHA-1 is not a weakness there.
- Mappers for `email`, `firstName`, `lastName`, and for groups if you use them
  (with **Full group path** off).

`SAML_IDP_METADATA` is `https://<host>/realms/<realm>/protocol/saml/descriptor`.
Keycloak also speaks [OpenID Connect](OIDC.md#keycloak), which is less work.

### ADFS

Add a relying party trust from Aldine's metadata address, and claim rules for
the address, the names and a NameID that stays. Set the secure hash algorithm
to SHA-256. `SAML_IDP_METADATA` is
`https://<host>/FederationMetadata/2007-06/FederationMetadata.xml`. This is not
tested against a real ADFS.

## Accounts

The rules are those of [OpenID Connect sign-in](OIDC.md#accounts-and-email-addresses):

- The first sign-in creates the account, bound to the identity provider's
  entity ID and the person's ID.
- An account that already exists with the same address is never taken over.
  The person signs in the old way and connects SAML in **Account settings**
  under **Sign-in methods**.
- Accounts made by the Overleaf importer are the exception. They wait for
  their person: the first SAML sign-in with their address gets them.
- The address stays as it was at the first sign-in, because projects are
  shared with addresses.
- `ALDINE_SIGNUP=approval` applies, and an account disabled on `/admin` stays
  out.

Administrators by group or attribute keep the right for seven days after
their last sign-in, or until the next sign-in finds them outside the group.
Those in `ALDINE_ADMIN_EMAILS` keep it always.

## Signing out

*Sign out* ends the session in Aldine. With `SAML_LOGOUT=idp` it then goes on
to the identity provider and ends the session there too, at the address from
the metadata or `SAML_LOGOUT_URL`. A sign-out that begins at the identity
provider or at another service does not reach Aldine. Shibboleth shows its own
page after signing out before it sends people back.

## What Aldine checks

- The signature, with the certificate from your settings or the metadata,
  never with one the message brings. Every signature in the message must hold,
  and Aldine reads only the bytes that were signed.
- The shape: one response with one assertion in its place. A second assertion,
  a signature elsewhere, an ID that occurs twice, a DOCTYPE or a comment inside
  a value ends the sign-in, so nothing can be wrapped around a real signature.
- Issuer, audience, recipient, destination and times, and the way of signing in
  if `SAML_AUTHN_CONTEXT` demands one.
- That the answer is for a request which this browser made, and is used once.
  So a sign-in that begins at the identity provider (a link in a portal) is
  refused. Link to `<ALDINE_PUBLIC_URL>/api/auth/oauth/saml` instead.
- Not accepted: SHA-1 signatures, RSA keys below 2048 bits, triple DES, and
  keys encrypted with RSA PKCS #1 v1.5.

Signatures and decryption are done by
[node-saml](https://github.com/node-saml/node-saml), the library Overleaf uses
as well. It is loaded only when SAML is configured.

## Troubleshooting

People see that the answer was not accepted. The reason is in the log, after
`[aldine] SAML sign-in refused:`.

| Log | What to do |
|---|---|
| `the signature … does not match the identity provider's certificate` | `SAML_CERT` is old or another one, or `SAML_IDP_METADATA` is a file that needs replacing. |
| `the assertion is for …`, `the response was sent to …` | The identity provider has another entity ID or address for Aldine than Aldine has. Compare with `/saml/meta`; `ALDINE_PUBLIC_URL` is usually the cause. |
| `the identity provider's metadata … expired on …` | Its `validUntil` has passed and no newer copy could be read. Fetch the file again, or have the address served anew. |
| `the assertion has expired`, `the assertion is not valid yet` | One of the two clocks is wrong. |
| `the key encryption algorithm … is not accepted` | See [Keycloak](#keycloak). |
| `a transient NameID`, `no value for … (SAML_ID_FIELD)` | See [Which ID](#which-id). The log lists the attributes that arrived. |
| `the identity provider refused the sign-in (InvalidNameIDPolicy)` | `SAML_IDENTIFIER_FORMAT=none` and name an attribute in `SAML_ID_FIELD`. |
| `… another browser` | The person came back in another browser, or pressed the button twice and used the older page. Signing in again helps. |
