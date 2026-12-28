# Sign in with LDAP or Active Directory

People sign in to Aldine with the username and password of your directory.
Aldine asks the directory whether the password is right and never stores it.
OpenLDAP and Active Directory work, and so should any other LDAP v3 directory
that has a stable ID on its entries.

It needs multi-user mode (`AUTH_ENABLED=1`) and stays off until `LDAP_URL` is
set. There is one directory per instance. It can run beside
[SAML](SAML.md), [OpenID Connect](OIDC.md), Google, GitHub, ORCID and Aldine
passwords; `ALDINE_SSO_ONLY=1` turns Aldine passwords off and leaves the
directory on. If your university has SAML or OpenID Connect too, prefer those:
the password then never passes through Aldine.

## Set it up

With a service account that may search the directory:

```bash
LDAP_URL=ldaps://ldap.example.org
LDAP_TLS_OPTS_CA_PATH=/etc/aldine/ldap-ca.pem
LDAP_BIND_DN=cn=aldine,ou=services,dc=example,dc=org
LDAP_BIND_CREDENTIALS=...
LDAP_SEARCH_BASE=ou=people,dc=example,dc=org
LDAP_SEARCH_FILTER=(uid={{username}})
LDAP_LABEL=Example University
```

With Active Directory:

```bash
LDAP_URL=ldaps://dc1.ad.example.org,ldaps://dc2.ad.example.org
LDAP_TLS_OPTS_CA_PATH=/etc/aldine/ad-ca.pem
LDAP_BIND_DN=aldine@ad.example.org
LDAP_BIND_CREDENTIALS=...
LDAP_SEARCH_BASE=OU=People,DC=ad,DC=example,DC=org
LDAP_SEARCH_FILTER=(sAMAccountName={{username}})
```

Without a service account, Aldine signs in to the directory as the person and
reads the person's own entry:

```bash
LDAP_URL=ldaps://ldap.example.org
LDAP_USER_DN=uid={{username}},ou=people,dc=example,dc=org
```

or, in Active Directory, with `LDAP_USER_DN={{username}}@ad.example.org`,
`LDAP_SEARCH_BASE` and `LDAP_SEARCH_FILTER=(sAMAccountName={{username}})`.

Put these lines into `.env`, pass the variables to the `app` service under
`environment:` (`deploy/docker-compose.full.yml` already does) and mount the
certificate authority:

```yaml
services:
  app:
    environment:
      LDAP_URL: ${LDAP_URL:-}
      # one line for each variable you set
    volumes:
      - ./ldap-ca.pem:/etc/aldine/ldap-ca.pem:ro
```

Restart, then read the log. It says `[aldine] LDAP sign-in: ldaps://… base=…`,
or which setting keeps the sign-in off.

## Coming from Overleaf Server Pro

Most settings keep their name without the `OVERLEAF_` in front. This turns the
lines of the Toolkit's `config/variables.env` into Aldine's:

```bash
sed -n 's/^OVERLEAF_\(LDAP_[A-Z_]*=\)/\1/p' config/variables.env
```

| Overleaf | Aldine | What to know |
|---|---|---|
| `EXTERNAL_AUTH=ldap` | — | Setting `LDAP_URL` is enough. LDAP and SAML can both be on. |
| `OVERLEAF_LDAP_URL` | `LDAP_URL` | Takes several servers, tried in order. A plain `ldap://` address keeps the sign-in off unless `LDAP_STARTTLS=1` is set too. |
| `OVERLEAF_LDAP_BIND_DN`, `_BIND_CREDENTIALS` | `LDAP_BIND_DN`, `LDAP_BIND_CREDENTIALS` | Same. |
| `OVERLEAF_LDAP_BIND_PROPERTY` | `LDAP_BIND_PROPERTY` | Same; default `dn`. |
| `OVERLEAF_LDAP_SEARCH_BASE`, `_SEARCH_FILTER`, `_SEARCH_SCOPE` | `LDAP_SEARCH_BASE`, `LDAP_SEARCH_FILTER`, `LDAP_SEARCH_SCOPE` | Same, with `{{username}}`. Defaults: `(uid={{username}})` and `sub`. |
| `OVERLEAF_LDAP_EMAIL_ATT`, `_NAME_ATT`, `_LAST_NAME_ATT` | `LDAP_EMAIL_ATT`, `LDAP_NAME_ATT`, `LDAP_LAST_NAME_ATT` | Same. |
| `OVERLEAF_LDAP_UPDATE_USER_DETAILS_ON_LOGIN` | `LDAP_UPDATE_USER_DETAILS_ON_LOGIN` | Updates the name. The address stays (see [Accounts](#accounts)). |
| `OVERLEAF_LDAP_PLACEHOLDER` | `LDAP_PLACEHOLDER` | The label over the username field. |
| `OVERLEAF_LDAP_TLS_OPTS_CA_PATH` | `LDAP_TLS_OPTS_CA_PATH` | Same: one path or a JSON list. The file must be mounted into Aldine's container. |
| `OVERLEAF_LDAP_TLS_OPTS_REJECT_UNAUTH` | — | `false` is ignored with a warning. Aldine always checks the certificate; name the authority in `LDAP_TLS_OPTS_CA_PATH`. |
| `OVERLEAF_LDAP_IS_ADMIN_ATT`, `_IS_ADMIN_ATT_VALUE` | `LDAP_IS_ADMIN_ATT`, `LDAP_IS_ADMIN_ATT_VALUE` | Same. `LDAP_ADMIN_GROUPS` does it by group. |
| `OVERLEAF_LDAP_GROUP_SEARCH_BASE`, `_GROUP_SEARCH_FILTER`, `_GROUP_SEARCH_SCOPE`, `_GROUP_DN_PROPERTY` | `LDAP_GROUP_SEARCH_BASE`, `LDAP_GROUP_SEARCH_FILTER`, `LDAP_GROUP_SEARCH_SCOPE`, `LDAP_GROUP_DN_PROPERTY` | Same, with `{{dn}}`. They find groups; `LDAP_ALLOWED_GROUPS` says which may use Aldine. |
| `OVERLEAF_LDAP_TIMEOUT`, `_CONNECT_TIMEOUT` | `LDAP_TIMEOUT`, `LDAP_CONNECT_TIMEOUT` | Same, in milliseconds. |
| `OVERLEAF_LDAP_SEARCH_ATTRIBUTES`, `_GROUP_SEARCH_ATTRIBUTES` | — | Leave out: Aldine asks for the attributes it uses. |
| `OVERLEAF_LDAP_CACHE` | — | Leave out: Aldine asks the directory at every sign-in, so a changed password counts at once. |

Releases of Overleaf before 5.0 spell the prefix `SHARELATEX_`.

A search filter that also names a group, such as
`(&(uid={{username}})(memberOf=cn=overleaf,ou=groups,dc=example,dc=org))`,
works unchanged.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `LDAP_URL` | — | `ldaps://host[:636]`, or `ldap://host[:389]` with `LDAP_STARTTLS=1`. Several addresses, separated by commas or spaces, are tried in order until one can be reached. |
| `LDAP_STARTTLS` | off | `1`: encrypt an `ldap://` connection before anything is sent. If the directory refuses, the sign-in fails; it never goes on unencrypted. |
| `LDAP_PLAINTEXT` | off | `1` allows `ldap://` without encryption. Every password then crosses the network readable. For a tunnel that is encrypted already. |
| `LDAP_TLS_OPTS_CA_PATH` | system list | PEM file of the certificate authority, or a JSON list of files. |
| `LDAP_TLS_OPTS_REJECT_UNAUTH` | — | Overleaf's; `false` is not followed, and the log says so at start. |
| `LDAP_BIND_DN`, `LDAP_BIND_CREDENTIALS` | unset | The service account that searches. Unset: anonymous search, where the directory allows it. |
| `LDAP_USER_DN` | unset | Signs in as the person without a search first: a DN or an Active Directory login name with `{{username}}`. |
| `LDAP_SEARCH_BASE` | — | Where people are. |
| `LDAP_SEARCH_FILTER` | `(uid={{username}})` | Must find exactly one entry for a name. |
| `LDAP_SEARCH_SCOPE` | `sub` | `base`, `one` or `sub`. |
| `LDAP_BIND_PROPERTY` | `dn` | The attribute of the found entry that the password is checked with. |
| `LDAP_ID_ATT` | automatic | The attribute that names a person for good. See [Accounts](#accounts). |
| `LDAP_EMAIL_ATT` | `mail` | The address. |
| `LDAP_NAME_ATT`, `LDAP_LAST_NAME_ATT` | automatic | The name, or first and last name. Unset: `displayName`, then `givenName` and `sn`, then `cn`. |
| `LDAP_EMAIL_VERIFIED` | `trust` | `ignore` if people can write their own address in the directory. |
| `LDAP_UPDATE_USER_DETAILS_ON_LOGIN` | off | `true`: take the name from the directory at every sign-in. |
| `LDAP_ALLOWED_GROUPS` | everyone | Groups that may use Aldine, separated by `;`. A full DN, or the group's common name. |
| `LDAP_ADMIN_GROUPS` | nobody | Groups whose members are administrators, separated by `;`. Full DNs only: a name alone could exist twice. |
| `LDAP_IS_ADMIN_ATT`, `LDAP_IS_ADMIN_ATT_VALUE` | unset | Administrators by the value of an attribute. |
| `LDAP_GROUPS_ATT` | `memberOf` | The attribute that lists a person's groups. |
| `LDAP_GROUP_SEARCH_BASE`, `LDAP_GROUP_SEARCH_FILTER` | unset | For a directory without `memberOf`: where groups are, and a filter with `{{dn}}`, such as `(member={{dn}})`. |
| `LDAP_GROUP_DN_PROPERTY` | `dn` | What `{{dn}}` stands for. `uid` with `(memberUid={{dn}})` for POSIX groups. |
| `LDAP_GROUP_SEARCH_SCOPE` | `sub` | As above. |
| `LDAP_LABEL` | `Directory account` | What the sign-in page and the account settings call it, such as `Example University`. |
| `LDAP_PLACEHOLDER` | `Username` | The label over the username field. |
| `LDAP_TIMEOUT`, `LDAP_CONNECT_TIMEOUT` | `10000`, `5000` | Milliseconds. |
| `LDAP_MAX_FAILURES`, `LDAP_FAILURE_WINDOW_MIN` | `6`, `15` | See [Lock-outs](#lock-outs). |

Nested groups are not resolved. In Active Directory, search for them:
`LDAP_GROUP_SEARCH_FILTER=(member:1.2.840.113556.1.4.1941:={{dn}})`.

## Accounts

The rules are those of [OpenID Connect sign-in](OIDC.md#accounts-and-email-addresses):

- The first sign-in creates the account. It is bound to the entry's stable ID
  (`entryUUID` in OpenLDAP, `objectGUID` in Active Directory, `ipaUniqueID` in
  FreeIPA, `nsUniqueId` in 389 Directory Server), so a person who changes
  name, address or username keeps it, and somebody who is given an old
  username later does not get it. For another directory, name such an
  attribute in `LDAP_ID_ATT`. Do not use one that is handed out again, such as
  `uid`.
- An account that already exists with the same address is never taken over.
  The person signs in the old way and connects the directory in **Account
  settings** under **Sign-in methods**.
- Accounts made by the Overleaf importer are the exception. They wait for
  their person: the first directory sign-in with their address gets them.
- The address stays as it was at the first sign-in, because projects are
  shared with addresses.
- `ALDINE_SIGNUP=approval` applies: a new person waits for an administrator.
- An account disabled on `/admin` stays out, whatever the directory says.

Somebody you lock or delete in the directory cannot sign in again. A session
that is already open goes on for up to 30 days without use; disable the
account on `/admin` to end it at once.

Administrators by group or attribute keep the right for seven days after
their last sign-in, or until the next sign-in finds them outside the group.
Those in `ALDINE_ADMIN_EMAILS` keep it always.

## Lock-outs

Many directories lock a person after some wrong passwords. Without a limit,
anybody could lock out anybody by guessing at Aldine's sign-in page. So Aldine
stops passing passwords on before that: six wrong ones for a person within 15
minutes, from all addresses together. The last two of the six are kept for
browsers in which the person has signed in before, so a stranger's guesses do
not hold them up at once.

Set `LDAP_MAX_FAILURES` below the threshold of your directory, and
`LDAP_FAILURE_WINDOW_MIN` to at least the time after which it forgets failures.
The count is per app server, or shared when Redis is set up
([SCALING.md](SCALING.md)). It does not know about guesses made elsewhere.

## What Aldine checks

- An empty password is refused before the directory is asked. Many directories
  answer it with success, as an anonymous sign-in.
- The username is escaped in filters and in DNs, so it can only ever be a
  name. A name that finds two entries is refused.
- The directory's certificate and host name, always.
- After StartTLS nothing said before the encryption counts, and a lost
  connection is never replaced by an unencrypted one.
- A wrong password and an unknown name give the same answer. The time they
  take can differ, because an unknown name has no password to check.

Aldine uses [ldapts](https://github.com/ldapts/ldapts) for the protocol. It is
loaded only when `LDAP_URL` is set.

## Troubleshooting

The sign-in page tells people little; the log says the rest.

| Log | What to do |
|---|---|
| `LDAP sign-in is off: …` | The setting named there is missing or wrong. |
| `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, `SELF_SIGNED_CERT_IN_CHAIN` | Mount the certificate authority and name it in `LDAP_TLS_OPTS_CA_PATH`. |
| `ERR_TLS_CERT_ALTNAME_INVALID` | `LDAP_URL` must use a name from the directory's certificate, not an IP address or an alias. |
| `the directory refused LDAP_BIND_DN …` | The service account's name or password is wrong or has expired. |
| `more than one entry …` | Make `LDAP_SEARCH_FILTER` or `LDAP_SEARCH_BASE` narrower. |
| `… LDAP_ID_ATT …` | The service account cannot read a stable ID. Let it read `entryUUID` or `objectGUID`, or set `LDAP_ID_ATT`. |
