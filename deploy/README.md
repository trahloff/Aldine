# Deploying Aldine on a single VPS

This is the recommended production setup: one dedicated-CPU box (e.g. a Hetzner
CCX, OVH, or any VPS with ≥8 GB RAM and 2+ dedicated vCPUs), Docker Compose for
the stack, and **your existing reverse proxy** (nginx, Traefik, …) — or the
bundled Caddy if you don't have one — for TLS. No managed platform required.
(On Hetzner, [`deploy/hetzner`](hetzner/) creates the box and runs this setup
with backups for about €7 a month. Prefer AWS? There's a complete Terraform
deployment — Fargate, EFS, ALB, SES — in [`deploy/aws`](aws/).)

On a NAS instead of a VPS:

- CasaOS and ZimaOS: import [`deploy/casaos/docker-compose.yml`](casaos/docker-compose.yml) under App Store → Custom Install.
- TrueNAS 24.10 and later: [docs/TRUENAS.md](../docs/TRUENAS.md) (Install via YAML).
- Unraid: [docs/UNRAID.md](../docs/UNRAID.md) (Compose Manager Plus).

## 1. Provision

- A VPS with **2+ dedicated vCPUs, ≥8 GB RAM, ≥40 GB disk**. LaTeX compiles are
  CPU/RAM bursts (~2 GB each) — size for your expected concurrent compiles.
- A domain, with an **A/AAAA record** pointing at the box.
- Install Docker Engine + the compose plugin.
- **If people who do not trust each other will share the server** (a university,
  a company), check that its kernel can keep their projects apart:

  ```bash
  cat /sys/kernel/security/lsm    # the list must contain "landlock"
  ```

  It takes Linux 5.13, better 6.7 or later. RHEL, AlmaLinux and Rocky Linux 8
  have 4.18 and cannot do it. If `landlock` is missing, see
  [docs/SANDBOX.md](../docs/SANDBOX.md) before you go on.

```bash
sudo mkdir -p /opt/aldine && cd /opt/aldine
git clone <your-repo> .
```

## 2. Configure

Create `/opt/aldine/.env` (compose reads it automatically):

Give each comment its own line: anything after a value becomes part of the
value, and `AUTH_ENABLED=1  multi-user login` is not `1`, so auth silently
stays off.

```dotenv
ALDINE_PUBLIC_URL=https://aldine.example.com
ALDINE_APP_BIND=127.0.0.1          # app on loopback only; your proxy fronts it
#ALDINE_DOMAIN=aldine.example.com  # only needed for the bundled-Caddy option (3c)

# multi-user mode
AUTH_ENABLED=1
# Typeset nothing unless each document is kept to its own project. A must when
# people who do not trust each other share this server: without it, a machine
# without Landlock typesets all the same, and any document can read every project.
COMPILE_SANDBOX=require
# Single sign-on (optional; each provider is independent). Set the callback/redirect
# URI in the provider console to  <ALDINE_PUBLIC_URL>/api/auth/oauth/<provider>/callback
# Google:  https://console.cloud.google.com/apis/credentials  (OAuth client, type "Web")
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
# GitHub login (SSO):  https://github.com/settings/developers
GITHUB_LOGIN_CLIENT_ID=...
GITHUB_LOGIN_CLIENT_SECRET=...
# ORCID login (SSO): https://orcid.org/developer-tools (Public API client; the
# callback must be HTTPS). Researchers whose ORCID email is private get an
# account without an email; invite them by ORCID iD.
ORCID_CLIENT_ID=...
ORCID_CLIENT_SECRET=...
# Your own OpenID Connect provider (Keycloak, Authentik, Authelia, Pocket ID):
# redirect URI <ALDINE_PUBLIC_URL>/api/auth/oauth/oidc/callback. Leave the
# secret out for a public client (PKCE only). Recipes: docs/OIDC.md
OIDC_ISSUER=https://auth.example.com/application/o/aldine/
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
OIDC_LABEL=Company login
#OIDC_ALLOWED_GROUPS=aldine-users
# The directory of your institution (LDAP, Active Directory): docs/LDAP.md
#LDAP_URL=ldaps://ldap.example.org
#LDAP_TLS_OPTS_CA_PATH=/etc/aldine/ldap-ca.pem
#LDAP_BIND_DN=cn=aldine,ou=services,dc=example,dc=org
#LDAP_BIND_CREDENTIALS=...
#LDAP_SEARCH_BASE=ou=people,dc=example,dc=org
#LDAP_SEARCH_FILTER=(uid={{username}})
#LDAP_LABEL=Example University
# SAML 2.0 (Shibboleth, DFN-AAI, Keycloak): docs/SAML.md
#SAML_IDP_METADATA=https://idp.example.org/idp/shibboleth
#SAML_ID_FIELD=urn:oasis:names:tc:SAML:attribute:pairwise-id
#SAML_LABEL=Example University
#SAML_DECRYPTION_PVK=/etc/aldine/saml.key
#SAML_DECRYPTION_CERT=/etc/aldine/saml.crt

# GitHub sync (import repos as projects, push/pull) — a SEPARATE OAuth app with
# repo scope. Callback: <ALDINE_PUBLIC_URL>/api/github/oauth/callback
# (users can also connect with a Personal Access Token, no app needed, on
# github.com or any GitHub Enterprise Server). GITHUB_URL moves the OAuth app
# and the default instance to a GitHub Enterprise Server.
# GITHUB_URL=https://github.com
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
# GitLab sync — an OAuth application on your instance with scope `api`.
# Callback: <ALDINE_PUBLIC_URL>/api/remotes/gitlab/oauth/callback
# (Personal Access Token connect needs none of these, on any https instance).
GITLAB_URL=https://gitlab.com
GITLAB_CLIENT_ID=...
GITLAB_CLIENT_SECRET=...
# Connect to Zotero: one button instead of pasting an API key. Register an
# application at https://www.zotero.org/oauth/apps with the callback URL
# <ALDINE_PUBLIC_URL>/api/zotero/oauth/callback. Needs ALDINE_PUBLIC_URL: the
# callback is never built from the request's Host. Unset = users paste a key.
ZOTERO_OAUTH_CLIENT_KEY=...
ZOTERO_OAUTH_CLIENT_SECRET=...
# Gitea / Forgejo sync (Codeberg included): users connect with a personal access
# token and their instance URL. GITEA_URL fills that field in for them.
# GITEA_URL=https://git.example.edu
# REMOTE_PROVIDERS=github,gitlab,gitea   # comma list; leave one out to hide it
# GitLab provisioning — every new project is also created on GitLab, in this
# group or a subgroup the user picks, and every autosave is pushed from the
# server. GITLAB_TOKEN is a service-account PAT with scope `api` and Owner on
# the group (Maintainer cannot delete projects). Off unless both are set.
GITLAB_TOKEN=glpat-...
GITLAB_DEFAULT_GROUP=research/latex
# GITLAB_DEFAULT_VISIBILITY=private   # or internal | public
# AUTOPUSH_DEBOUNCE_MS=30000          # quiet period after an autosave before the push

# AI error-fix (bring your own key; unset = feature off). If several are set,
# precedence is OPENROUTER > OPENAI > ANTHROPIC. Leave ALDINE_AI_MODEL unset to
# use the provider's default — if you do set it, use that provider's naming
# (e.g. "anthropic/claude-opus-4.8" for OpenRouter, "claude-opus-4-8" for
# direct Anthropic).
OPENROUTER_API_KEY=sk-or-...
#ANTHROPIC_API_KEY=
#OPENAI_API_KEY=
#ALDINE_AI_MODEL=
# 1 = a failed typeset someone asked for (not auto-typeset) is diagnosed on
# its own, once per new error (each one is a model call)
#ALDINE_AI_AUTOFIX=1

# email for sign-up confirmation, password-reset links and share invitations: SMTP (any provider)
# or AWS SES — set one transport (plus ALDINE_PUBLIC_URL). Without one, both
# kinds of link are logged server-side for you to pass on (reset tokens are
# echoed in the API response when ALDINE_RESET_ECHO=1 — dev only).
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
SMTP_FROM="Aldine <no-reply@aldine.example.com>"
#SMTP_SECURE=1                    # implicit TLS (port 465) instead of STARTTLS
#SES_FROM="Aldine <no-reply@aldine.example.com>"   # AWS SES instead of SMTP
#AWS_REGION=eu-west-1             # required with SES_FROM

# optional per-user compile quota, in minutes per month (blank = uncapped).
# Useful when hosting for a group; over-quota compiles return HTTP 402.
ALDINE_COMPILE_QUOTA_MIN=

# your privacy policy, legal notice (imprint) and terms of use, linked on the
# sign-in page, in the account menu and in About. https only; unset = no link.
# With TERMS set, sign-up says creating an account accepts them.
#ALDINE_PRIVACY_URL=https://aldine.example.com/privacy
#ALDINE_LEGAL_URL=https://aldine.example.com/imprint
#ALDINE_TERMS_URL=https://aldine.example.com/terms
#ALDINE_ACCESSIBILITY_URL=https://aldine.example.com/accessibility
# optional storage limit per project owner, in MB (blank = unlimited). Counts
# the files of every project the account owns: working files of all branches
# and the git history, trashed projects until the trash is emptied or purged;
# typeset output does not count. Over it, uploads, imports, new projects,
# duplicates, new branches and pulls return HTTP 402 with storageExceeded:
# true; editing keeps working and nothing is deleted.
ALDINE_STORAGE_QUOTA_MB=

# largest project ZIP the import accepts, in MB (blank = 60, at most 1024).
# The archive is held in memory while it is imported; a reverse proxy in
# front has to allow this figure times 4/3 plus 1 MB (81 MB for the default).
# A repository imported from GitHub, GitLab or Gitea may take three times
# this figure on disk, history included (at least 200 MB), and has 10
# minutes to download; past either, the import stops and leaves nothing.
ALDINE_IMPORT_MAX_MB=

# error tracking (optional). SENTRY_ENVIRONMENT separates this instance from
# your others in the issue list; without it every instance files as production.
# Events carry the stack and the error text only: no request body, headers,
# cookies, URL queries, breadcrumbs, email addresses or URL credentials.
SENTRY_DSN=
SENTRY_ENVIRONMENT=production

# Templates from your own git repositories (optional): a JSON array, inline or
# in a file via TEMPLATE_REPOS_FILE. Each entry's templates show in the gallery
# under its label. A private repository takes a read token from the env var
# named by "tokenEnv" ("user": oauth2 for GitLab, x-access-token for GitHub).
# Layout, manifest and placeholders: ../library/templates/README.md
#TEMPLATE_REPOS='[{"id":"lab","label":"Lab templates","url":"https://gitlab.example.org/latex/templates.git","tokenEnv":"TEMPLATE_REPO_LAB_TOKEN"}]'
#TEMPLATE_REPO_LAB_TOKEN=
#TEMPLATE_REPOS_REFRESH_MS=600000  # re-fetch interval; floor 60000
#TEMPLATE_REPO_MAX_BYTES=52428800  # per-checkout cap, 50 MiB
#ALDINE_PERSONAL_TEMPLATE_REPOS=5  # repositories each account may add for itself; 0 = off

# Shared rate limits and cross-node access-revocation events (the `redis`
# profile). This does NOT make multiple app nodes a supported topology: routing
# each project's /collab socket to a consistent node isn't built, and client
# cookie stickiness is not a substitute (two collaborators on one project can
# still land on different nodes and dual-seed the document). Run one app node
# and scale it vertically; ../docs/SCALING.md has the details. A single node
# needs none of this.
#REDIS_URL=redis://redis:6379
```

## 3. Launch + ingress

Start the stack. All options below use the same command: the prod overlay
rotates logs and sets `TRUST_PROXY=1` + `COOKIE_SECURE=1`, the
`ALDINE_APP_BIND=127.0.0.1` line from step 2 keeps the app port on loopback so
only your proxy can reach it, and the compiler runs on an internal-only network
with no egress and all Linux caps dropped.

```bash
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml up -d --build
```

Then pick the ingress you already run. Aldine is one upstream (`127.0.0.1:8080`)
serving the app, `/api`, `/plugins`, and the `/collab` WebSocket — any reverse
proxy works as long as it forwards WebSocket upgrades and allows 81 MB bodies
(a 60 MB ZIP import travels base64-encoded inside JSON; uploads need 32 MB).
With `ALDINE_IMPORT_MAX_MB` set, the figure is that limit times 4/3 plus 1 MB;
the server prints it at start.

### 3a. nginx (most common)

Use the committed sample vhost — it handles both gotchas:

```bash
sudo cp deploy/nginx.conf /etc/nginx/sites-available/aldine.conf
# edit: server_name + ssl_certificate paths (e.g. certbot --nginx)
sudo ln -s /etc/nginx/sites-available/aldine.conf /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

See [`deploy/nginx.conf`](nginx.conf) — the load-bearing lines are
`client_max_body_size 81m` (nginx's 1 MB default breaks ZIP import; 32m from
an older copy cuts a ZIP import off at about 24 MB; a higher
`ALDINE_IMPORT_MAX_MB` needs a higher figure here) and the
`Upgrade`/`Connection` headers on `/collab` (without them the editor loads but
live cursors never appear).

### 3b. Traefik

If Traefik runs in Docker on the same host, put the app on Traefik's network
and route by labels. Add an overlay of your own (names depend on your Traefik
setup):

```yaml
# traefik.yml overlay — compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml -f traefik.yml up -d
services:
  app:
    networks: [frontend, backend, proxy]     # `proxy` = your external Traefik network
    labels:
      traefik.enable: "true"
      traefik.http.routers.aldine.rule: Host(`aldine.example.com`)
      traefik.http.routers.aldine.entrypoints: websecure
      traefik.http.routers.aldine.tls.certresolver: letsencrypt   # your resolver name
      traefik.http.services.aldine.loadbalancer.server.port: "3000"
networks:
  proxy:
    external: true
```

WebSockets pass through Traefik without extra config. Bump the body limit only
if you set a global `buffering` middleware (none by default).

Note that the app keeps publishing its host port: compose **merges** port lists
across files, so an overlay cannot remove one by omission. With
`ALDINE_APP_BIND=127.0.0.1` from step 2 that port is on loopback, which is
usually what you want. To drop it entirely, add `ports: !override []` to the
`app` service in your overlay (compose 2.24+).

### 3c. No proxy yet? Bundled Caddy

If the box runs nothing else on 80/443, add `--profile tls` and set
`ALDINE_DOMAIN` in `.env` — Caddy provisions and renews the certificate
automatically:

```bash
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml --profile tls up -d --build
```

## 4. Backups (systemd timer)

```bash
sudo cp deploy/aldine-backup.service deploy/aldine-backup.timer /etc/systemd/system/
# WorkingDirectory in the .service already points at /opt/aldine
sudo systemctl daemon-reload
sudo systemctl enable --now aldine-backup.timer
```

Daily snapshots of the `aldine-data` (projects/git) and `aldine-secrets` (users,
sessions, keys, comments, usage) volumes land in `/var/backups/aldine`, 14 kept.
On the SQLite datastore (the default) users, sessions, project metadata,
comments and usage are `aldine.db` in `aldine-secrets`. While the app runs,
the newest writes can still be in `aldine.db-wal` beside it, so
`deploy/backup.sh` has the app write a consistent copy
(`node dist/db/snapshot.js <file>` in the app container) and puts that into
the tarball instead of the live files. Backing up some other way, use that
command too, or stop the app first: a plain copy of a running `aldine.db` can
miss writes. On the Postgres datastore (`DATABASE_URL` pointing at the bundled `db`
service) users, sessions, project metadata, comments and usage live in the
database instead, and each tarball also holds a `pg_dump` of it, so the stack
must be up when the backup runs. A database outside the stack, such as a
managed Postgres, is not in the tarball: back it up with its provider's tools
and set `ALDINE_BACKUP_DB=skip` for `deploy/backup.sh`, which otherwise
refuses to write a backup without it. (If your compose project name isn't
`aldine`, set `ALDINE_PROJECT` for both scripts.)

Check that it took: `systemctl list-timers aldine-backup.timer` shows the next
run, and `systemctl start aldine-backup.service` forces one now. If you
installed these units before 0.4.0 they were named `papyr-backup.*`; disable
the old ones with `sudo systemctl disable --now papyr-backup.timer` and delete
them from `/etc/systemd/system/`, or you will run both.

### Restore

On the same box, or on a new one set up with steps 1 to 3 (the checkout and
the same `.env`), with the tarball copied over:

```bash
cd /opt/aldine
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml down
# Postgres datastore only: start the database by itself, the restore loads into it
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml --profile postgres up -d db
deploy/restore.sh /var/backups/aldine/aldine-20261024.tar.gz
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml up -d
# (append --profile postgres, --profile tls and any other profiles you run)
```

`deploy/restore.sh` replaces everything in the two volumes, and the database
when the backup holds one, with the contents of the backup. It refuses while
the app is running, and asks before it overwrites anything (`--yes` skips the
question). Afterwards people are still signed in and access tokens still
work.

SQLite writes `aldine.db` in transactions and syncs the disk at every
commit, so a crash or the volume going read-only keeps every write that
finished. A file that is damaged anyway stops the server at startup, naming
it: restore from a backup.

On the JSON datastore (`ALDINE_DATASTORE=json`), each file (`users.json`,
`sessions.json` and the others at the top of the secrets volume, and those in
`meta/` and `comments/`) keeps a `.bak` beside it: the version before its last write. If
a crash or the volume going read-only leaves a file empty or cut short, the
server restores it from the `.bak` the next time it reads it (the top-level
files at startup) and logs both names; only the last change to that file is
lost. When neither can be read, the server refuses to start, or that project
fails to open, with the file named: restore from a backup. The backups carry
the `.bak` files along, and a restore puts them back with the rest.

Every release runs exactly these steps on an empty Docker, for each
datastore, before it can become `latest`: `scripts/lifecycle/drill.sh
restore` seeds a stack, backs it up while it runs, deletes it with its
volumes, restores it and checks every account, file, commit, branch, comment,
share and token. You can run the drill yourself (`DATASTORE=json` or
`DATASTORE=postgres` for the other two); it uses its own compose project, `aldine-lifecycle` on port 8191,
and never touches the `aldine` volumes.

## 5. Upgrade

```bash
cd /opt/aldine && git pull
docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml up -d --build
# (append --profile tls if you use the bundled Caddy, plus any other profiles you run)
```

### Pinning and upgrading

This runbook builds from the checkout (`--build`). The repo-root
`docker-compose.yml` uses the published images instead and pins them with
`${ALDINE_VERSION:-x.y.z}`, so a fresh copy installs the current release and
nothing under a running install changes on its own. To upgrade it, read the
[CHANGELOG](../CHANGELOG.md), back up (`deploy/backup.sh`), write the new
version into a `.env` file next to `docker-compose.yml`, then pull:

    # .env
    ALDINE_VERSION=<new version>

    docker compose pull && docker compose up -d

Compose reads `.env` on every call, so a later `up` stays on that version.
A prefix (`ALDINE_VERSION=… docker compose pull && docker compose up -d`)
reaches only the first command, and `up` starts the old version again. To
roll back, put the previous release in `.env` and run the same two
commands. Your projects live in the `aldine-data` and `aldine-secrets`
volumes and an image swap does not touch them. `:latest` still exists and
points at the newest release; pinning is what lets you choose when to move.

A stop saves open documents and waits for a pull, merge or branch switch that
is under way. The compose files here give it 2 minutes; Docker's default is 10
seconds, so put `stop_grace_period: 120s` on the app in a compose file of your
own. If the server is killed sooner, the next start puts back what was typed.
Per [SECURITY.md](../.github/SECURITY.md), only the latest release gets security
fixes; [docs/STABILITY.md](../docs/STABILITY.md) says what every 1.x keeps
working and how each promise is checked.

`deploy/docker-compose.full.yml` carries the same compiler sandbox and the same
volumes, so you can switch to it without losing data:
`docker compose --project-directory . -f deploy/docker-compose.full.yml up -d --build`. Its first build
installs TeX Live into the compiler image; expect 20–60 minutes (the
`tlmgr install` step is most of it), then seconds per start.
`ALDINE_TEXLIVE_SCHEME=full` builds the all-of-TeX-Live variant instead.

### What the first start of 1.29.0 does

It is the same when you go from 1.28.1 or earlier straight to a later release.

Nobody is signed out, and projects, owners and shares stay as they are. Three
things happen by themselves:

- **Old invitations are deleted.** Aldine kept every answered invitation with
  the address it went to, also after that person's account was gone. The first
  start deletes those whose address or ORCID iD belongs to no account: the
  accepted and declined ones, and the withdrawn ones whose time has run out.
  Open invitations and everybody's access stay. The log says how many went; it is repeated once a
  day. Only a backup from before the update brings them back.
- **The log names sign-ins** from now on, by account id and with a shortened
  network address. If your log may hold no addresses, set
  `ALDINE_SIGNIN_LOG_ADDRESS=none` before you update
  ([the sign-in log](#the-sign-in-log)).
- **Pages run scripts from your server only.** If your proxy adds one, web
  analytics for instance, it is blocked until you name its origin in
  `ALDINE_CSP_ALLOW`. With plugins of your own nothing is blocked yet. The log
  says which of the two holds.

One thing to look at first: with `deploy/docker-compose.full.yml`, settings in
`.env` that never reached the server now do. Read your `.env` for lines that did
nothing until now.

Everything else waits for you: keys of outside services are encrypted once
`ALDINE_SECRETS_KEY` is set ([before you go back to an older release after
that](#keys-of-outside-services), make them readable again), and
`ALDINE_OUTSIDE_SERVICES`, `ALDINE_TOKENS_NEED_SIGNIN_DAYS`, LDAP and SAML are off
until you set them. When people delete their account from now on, projects they
share go on with a co-author ([more](#what-people-do-themselves)).

### More TeX packages

The published compiler image carries TeX Live's medium scheme plus the
pictures, latexextra and bibtexextra collections (pgfplots, tikz-cd,
cleveref, todonotes, minted, biblatex, …), the publisher classes, the
humanities (gb4e, qtree, reledmac, …), PSTricks, chess and game theory, and the
Arabic, Persian, Cyrillic and Greek scripts; the one family it leaves out is
CJK, but for `ascmac`, `kotex` and `babel-japanese`, which papers in English
load. The missing-package error in the editor names what is missing, and
project settings show which image you are on. Two ways to get more:

- Add just that package. Put a `docker-compose.override.yml` next to
  `docker-compose.yml` that builds a derived compiler image, then
  `docker compose up -d --build`. `tlmgr` installs from the same dated
  TeX Live snapshot the release was built from, so this keeps working
  after the release ages:
  ```yaml
  services:
    compiler:
      image: aldine-compiler-local
      build:
        dockerfile_inline: |
          FROM ghcr.io/trahloff/aldine-compiler:<version>
          RUN tlmgr install pgfplots tikz-cd
  ```
  Use the same version in the `FROM` tag as in `ALDINE_VERSION`. Compose
  builds the image on your machine, so this works for `arm64` servers as
  well.
- Get everything. Every release from 0.4.0 also ships all of TeX Live as
  `-full` (about 2.8 GB compressed, 9 GB on disk; CJK is only here). Add
  `ALDINE_TEXLIVE=-full` next to `ALDINE_VERSION` and pull again.

### Unprivileged containers

The app and the compiler start as root only long enough to hand the data
volumes to their own user, `aldine` (uid 10001, group 0), then serve as that
user without capabilities.

> **Going back to an earlier release needs one command first.** Releases
> before this one run as root, and git refuses repositories another user
> owns: an older app starts and edits work, but **nothing is committed any
> more** and the log shows `detected dubious ownership`. Stop the stack and
> give the files back to root before you start the older version:
>
> ```bash
> docker compose down
> docker run --rm -v aldine_aldine-data:/data -v aldine_aldine-secrets:/secrets \
>   alpine sh -c 'chown -R 0:0 /data /secrets && rm -f /data/.aldine-owner-v1 /secrets/.aldine-owner-v1'
> ```
>
> With host folders instead of volumes, run `sudo chown -R 0:0` on them and
> delete the two `.aldine-owner-v1` files. Upgrading again later then gives
> them back to `aldine`; with the stamp left in place it would not.

- The first start after an upgrade changes the owner of every file in
  `aldine-data` and `aldine-secrets` (or the host folders mounted there),
  in one walk that can take a minute on a large instance; the app starts
  serving when it is done. Only a finished walk leaves an empty
  `.aldine-owner-v1` file in each, and later starts skip the walk; a walk
  cut short starts over. `deploy/restore.sh` deletes the file, so a
  restored backup is walked again. Files copied in another way (a volume
  moved between hosts, a `docker compose exec` as root) keep the file: delete
  `.aldine-owner-v1` in both and restart to make the next start walk them.
- On host folders whose owner you set yourself (Unraid's `99:100`, a NAS
  share), set `ALDINE_SKIP_CHOWN=1` on both services and make the folders
  writable for uid 10001 or group 0 yourself (`chown -R 10001:0` or
  `chmod -R g+rwX` with group 0). The services still drop to `aldine`.
- This needs `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETUID, SETGID]`,
  as the shipped compose files have (KILL lets `init: true` pass on `docker
  stop`, so the app saves open documents before it exits). With a compose
  file from an earlier release, the app still drops to `aldine` (it has
  Docker's default capabilities there) and only the compiler, which had
  `cap_drop: [ALL]`, stays root with a warning in its log. Copy the
  `cap_drop`, `cap_add` and `security_opt` lines from `docker-compose.yml`
  to fix that.
- `ALDINE_RUN_AS_ROOT=1` on a service keeps it on root, for a volume that
  refuses `chown` (NFS with `root_squash`, some SMB shares).
- Run maintenance and git commands as the same user, `docker compose exec
  -u aldine app …` (for example `docker compose exec -u aldine app git -C
  /data/projects/<id> log`). Files a root `exec` creates belong to root,
  and the app cannot change them later.

### From before 1.7: JSON files to SQLite

Up to 1.6 the default datastore was JSON files in `aldine-secrets`. From 1.7
it is SQLite, and the first start of 1.7 copies every JSON record into
`aldine.db` in one go, then logs `datastore: copied N account(s) and M
project(s)`. The JSON files stay where they are, untouched, and nothing
writes to them after that. If a JSON file cannot be read, the copy stops
before `aldine.db` exists, the server does not start, and the log names the
file; fix or restore it, and the next start copies again.

To stay on JSON files, set `ALDINE_DATASTORE=json` in `.env` before you
upgrade. Postgres (`DATABASE_URL`) is not affected.

Going back to 1.6 afterwards, or setting `ALDINE_DATASTORE=json` later, puts
the server back on the JSON files as they were at the copy: what changed
since is only in `aldine.db`. Restore the backup taken before the upgrade
instead (docs/STABILITY.md: there is no downgrade). To look into the
database, the image has the `sqlite3` shell:

```bash
docker compose exec -u aldine app sqlite3 /secrets/aldine.db '.tables'
```

## Sign-up and invites

With `AUTH_ENABLED=1` and password sign-in on, anyone who can reach the
instance can create an account (unless new accounts wait for your approval,
see [Approving new accounts](#approving-new-accounts)), and nobody checks the
address they type. So a new password account starts with its address **not
confirmed**:

- Sign-up sends a one-time confirmation link (valid 7 days) through the email
  transport. Without a transport, or without `ALDINE_PUBLIC_URL`, the server
  logs the link (`[aldine] email confirmation for <address>: <link>`) for you
  to pass on, the way it logs password-reset links. The banner on the project
  list offers a new link. A mailed new link replaces the previous one; a
  logged one does not, so a link you already passed on keeps working until
  it expires.
- Until the address is confirmed, the account signs in and works on its own
  projects, but projects shared with that address do not appear, and
  `ALDINE_ADMIN_EMAILS` does not count it. Once it is confirmed, invitations
  to the address wait on the account's Home page; nobody has to invite it
  again.
- The link confirms only while the account it was sent for is signed in.
- A completed password reset from an emailed (or logged) link also confirms
  the address. With `ALDINE_RESET_ECHO=1` it does not, because the API hands
  the reset token to whoever asks.
- Accounts from before this check, and every single sign-on account, count as
  confirmed: the identity provider vouches for its addresses (see
  `OIDC_EMAIL_VERIFIED` in [docs/OIDC.md](../docs/OIDC.md),
  `LDAP_EMAIL_VERIFIED` and `SAML_EMAIL_VERIFIED`). `/admin` marks
  pending accounts "not confirmed".
- Adding an email address or ORCID iD in the share dialog makes an
  **invitation**, not a collaborator. It grants nothing until its person
  accepts it, signed in to an account whose confirmed address (or ORCID iD)
  is the one invited; accepting puts them on the project's share list. The
  invitation link carries a random id, but it is not a credential: anyone
  else who opens it, signed in or not, sees only who the invitation is for
  and from whom, never the project. So the link is safe to send over any
  channel. An invitation is open for 14 days, and the owner sees it as
  pending, declined or expired in the share dialog, with Copy invite link,
  Resend, Withdraw and Invite again.
- With a transport and `ALDINE_PUBLIC_URL`, the invitation is mailed once
  when it is made, with a link to accept it; Resend mails it again. The
  owner's own address must be confirmed, and at most `RL_INVITE_BURST`
  (default 20) invitation mails go out per owner per hour.
- An owner can make at most `RL_SHARE_BURST` (default 200) invitations an
  hour: each address or ORCID iD invited from the share dialog, and each
  Invite again, counts once, mailed or not. Past that, the share dialog
  says so and saves nothing of the change, and Invite again is refused;
  the budget comes back gradually over the hour.
- A **share link** may admit **guests**: people without an account who give
  a name and work in that one project with the link's role. A guest is an
  entry on the link and a signed `aldine_guest` cookie (HttpOnly,
  SameSite=Lax, Secure like the session), never a session: it counts only
  on its own project's routes and collab documents, and only while the link
  is active and still admits guests. It lasts 30 days from the guest's
  last visit, and signing out in that browser clears it. Guests never
  typeset and reach nothing an account has. Joins are limited per client address
  (`RL_GUEST_JOIN_BURST`, default 20, one more every 30 s) and per link
  (`RL_GUEST_LINK_BURST`, default 50, one more every 20 s); behind a proxy,
  set `TRUST_PROXY` so the limit sees the visitor's address. A link's token
  is in the URL's fragment (`#link=…`), which browsers never send, so it is
  not in the server's or the proxy's access log.
- **Without email** (no transport, no `ALDINE_PUBLIC_URL`, an unconfirmed
  owner, or over the mail limit) the invitation is made all the same. The
  share dialog says it was not mailed and offers Copy invite link, built from
  `ALDINE_PUBLIC_URL` or, without it, from the address the owner uses. The
  invitation also waits on the invitee's Home page once they sign in with the
  invited address, so the owner can just tell them to sign in. ORCID iDs never
  get mail and work the same way.
- People already on a share list before invitations existed keep their
  access, with nothing to accept. Without accounts (`AUTH_ENABLED` off) there
  are no invitations: every project is open anyway.

Password sign-in is limited per client address (`RL_LOGIN_BURST`) and per
account across all addresses: after 5 failed tries in a row, each further try
must wait 1, 2, 4 ... seconds, at most 60, and a correct sign-in resets the
count. Unknown addresses are counted the same way, so the answer never shows
whether an account exists. A browser that has signed in to the account before
carries a signed cookie (`aldine_device`, one year) that keeps it out of the
per-account wait, so someone who only knows the address cannot lock its owner
out; it still counts against the per-address limit. Both counters live in
Redis when `REDIS_URL` is set, so they hold across app nodes. The cookie is
signed with `ALDINE_SIGNING_SECRET` and bound to the account's current
password: rotating the secret, or changing or resetting the password, makes
every browser sign in once more before it is exempt again (the browser that
changes the password keeps its exemption).

## Approving new accounts

`ALDINE_SIGNUP=approval` (with `AUTH_ENABLED=1`) lets in only the people you
approve. Every account created from then on starts out waiting: a password
sign-up, and the first sign-in with Google, GitHub, ORCID or OpenID Connect.
Accounts that already exist keep working, and accounts still waiting when
you switch back to `open` keep waiting until you approve them.

An invitation to a project skips the wait: someone who already has an
account vouches for the person. An account is approved by itself when an
open invitation (not expired, withdrawn or answered, sent by an account that
is not disabled, to a project not in the trash) is for its proven address or
ORCID iD. A single sign-on account with the invited address or iD signs in
at once. A password sign-up with the invited address waits until its
confirmation link (or a password reset) proves the address, then signs in
and finds the invitation on its home page. Signing up from the invitation's
page with any other address waits for you like any other sign-up, and an
account already waiting is approved at its next sign-in once someone
invites it. Every account with a project can invite, so anyone you approve
can bring people in; to turn one away, delete it on `/admin`.

- A waiting account cannot sign in. It is told "An administrator of this
  server approves new accounts. You can sign in once they have." only after
  the right password or the provider's sign-in, so the message never tells a
  stranger that an account exists. The sign-up form says up front that an
  administrator approves new accounts.
- A password sign-up still gets its confirmation link. The person opens it,
  signs in on the page it opens, and the address is confirmed; the page says
  the account now waits for approval. A completed password reset confirms
  the address too.
- The sign-up form asks "What will you use Aldine for?" (optional, up to
  500 characters on one line). A single sign-on account is asked on the
  "Waiting for approval" page instead and can send one note there. The note
  is the person's own text: `/admin` shows it beside the waiting account and
  under Manage, and the administrators' email quotes it, marked as unchecked.
- `/admin` counts the waiting accounts and lists them first, marked
  **Waiting for approval**. **Approve account** under Manage lets the person
  sign in; to turn someone away, delete the account. With `ALDINE_PUBLIC_URL`
  set, approving emails the person a welcome: the account is ready, a
  sign-in link, and three first steps (create or import a project, share it,
  and where to send questions: the support contact from `ALDINE_SUPPORT` or
  `/admin`, otherwise you and Aldine's issue tracker). Without an email
  transport the server logs that mail instead of sending it. Enabling an
  account you disabled emails nobody, as before.
- `/signup` opens the sign-up form directly. Link a "Request access" button
  on your own site there: new accounts land in the approval queue.
- When an account starts waiting, every address on `ALDINE_ADMIN_EMAILS` gets
  an email with a link to `/admin`: for a single sign-on account when it is
  created, for a password account once its address is confirmed, so a
  sign-up nobody confirms emails nobody. The mail quotes the sign-up note
  when there is one; a single sign-on account that adds its note later
  sends a second mail with it. The server also logs
  `[aldine] new account waiting for approval: <address> [<id>]`, with or
  without email.
- An address on `ALDINE_ADMIN_EMAILS` does not wait once it is proven. A
  single sign-on account with a listed address signs in at once. A password
  sign-up with one waits like any other until its confirmation link (or a
  password reset) confirms the address, and then signs in as an
  administrator: anyone can type the address, not everyone can read its mail.
- At boot the server warns when `ALDINE_SIGNUP=approval` is set but
  `ALDINE_ADMIN_EMAILS` is empty (nobody could approve anyone), when
  `AUTH_ENABLED` is off (there are no accounts to approve), and when the
  value is neither `open` nor `approval` (it then counts as `approval`).

## Managing accounts

`/admin` lists every account: whether its address is confirmed, whether it
is disabled or waiting for approval, how it signs in and when it was last
seen. **Manage** on a row offers the actions below (an account waiting for
approval has **Approve account** in place of Disable and Enable). Each asks
first, and each writes one line to the server log naming the administrator,
the action and the account
(`[aldine] admin <you> [<id>] disabled <them> [<id>]`).

- **Disable account** signs the person out everywhere at once and refuses
  every way back in: password, ORCID, OpenID Connect and the other single
  sign-on providers, access tokens, the Claude connector (OAuth refresh and
  MCP) and the collab socket, whose open connections close on every app
  node. Their projects stay, and collaborators keep access; the GitHub,
  GitLab or Gitea connection they linked a project with stops serving it
  (autopush falls back to the GitLab service account, if any), and the
  Zotero library of a project they own stops syncing. **Enable
  account** lets them sign in again, and their access tokens and connector
  work again, unless you ticked "Also revoke …" when disabling, which ends
  those for good (do that when the account may be compromised, and send a
  reset link before enabling it).
- **Sign out everywhere** ends every session of the account and closes its
  open documents, without locking it: the person signs in again. "Also revoke
  their access tokens and agent connections for good" is ticked; untick it to
  leave scripts and assistants running. Use it when a device was lost or an
  account may be in other hands (then send a reset link too). It works on
  another administrator's account, not on your own (changing your password does
  the same).
- **Confirm address** marks a pending address confirmed, in place of the
  link the server logs when it sends no email. Shares to that address apply
  at once. An address on `ALDINE_ADMIN_EMAILS` cannot be confirmed here:
  that would make whoever signed up with it an administrator.
- **Email reset link** sends the person the mail the "Forgot password" form
  sends. Without an email transport (or `ALDINE_PUBLIC_URL`) the button reads
  **Create reset link** and shows you the one-time link to pass on, valid for
  an hour; it is shown only to you, only then, and never logged. Only
  password accounts have one, and the link is never shown for another
  account whose address is on `ALDINE_ADMIN_EMAILS`, confirmed or not
  (following it would confirm the address and make an administrator).
- **Delete account** asks you to type the address (an account without one:
  its name) and to choose what happens to the projects it owns, the ones in
  its trash included. Give them to another enabled account, yours included,
  which becomes their owner (their Zotero links and the tokens stored in
  **Git access** are removed, since they are the deleted person's, and their
  open invitations are withdrawn, since the new owner made none of them). Or give the shared ones to a co-author, by
  the [rule below](#what-people-do-themselves), and the rest to the trash. Or
  move all of them to the trash, where nobody can restore them and the daily
  sweep purges them after `ALDINE_TRASH_DAYS`; as when an owner trashes a
  project, a GitLab repository Aldine created for it is deleted with it. The
  account comes off every share list that names its ORCID iD or its confirmed
  address, and invitations to either are deleted, answered ones too (an invite
  to an address it never confirmed stays, for whoever owns the address), and
  its sessions, access tokens, connector grants, linked GitHub/GitLab/Gitea
  connections and project-list state are removed. Its compile seconds stay in the instance
  totals, and comments and commits keep the name they were written under.
  The address is free for a new sign-up afterwards, which inherits nothing.

You cannot disable or delete your own account, nor another account on
`ALDINE_ADMIN_EMAILS` (remove the address from the list and restart first).
An account whose address is on the list but not confirmed is not an
administrator, so you can disable or delete it: it may be someone who signed
up with that address before its owner did. The actions need `AUTH_ENABLED=1`
and a signed-in browser session (access tokens are refused), accept only a
JSON body, so a form on another site cannot trigger them, and are limited
to `RL_ADMIN_BURST` (default 30) in a row per administrator.

### The sign-in log

With accounts on, the server writes one line to its log for each sign-in,
refused sign-in, sign-out and change of password:

```
[aldine] sign-in signed-in account=kJ3vX0aQ2mZp method=oidc from=192.0.2.0/24
[aldine] sign-in refused reason=wrong-password account=kJ3vX0aQ2mZp method=password from=192.0.2.0/24
[aldine] sign-in refused reason=unknown-account account=unknown method=password from=2001:db8:12::/48
[aldine] sign-in signed-out account=kJ3vX0aQ2mZp from=192.0.2.0/24
```

- The other events are `signed-up`, `password-changed` and `password-reset`.
- A refusal gives its reason: `wrong-password`, `unknown-account`,
  `disabled`, `awaiting-approval`, `too-many-tries` (at most one line a minute
  for each address, so that a flood of tries cannot push older lines out),
  and for single sign-on `provider-refused` (refused or cancelled there),
  `provider-answer` (its answer did not pass, a missing group for example),
  `state` (the browser came back without the sign-in it began) and
  `account-conflict` (another account has the address).
- `account` is the account's id, never its address or name. **Manage** on
  `/admin` shows the id of each account. An address without an account is not
  written down: people sometimes type their password there. No line holds a
  password, a token, a session or a text from the request or the provider.
- `from` is shortened to the network (an IPv4 /24, an IPv6 /48).
  `ALDINE_SIGNIN_LOG_ADDRESS=full` writes the whole address, for a tool that
  blocks attackers by address; `none` leaves it out.
- A session that runs out leaves no line, nor does an access token, a
  connected assistant or a guest of a share link.

What administrators do on `/admin` is in the same log, with the
administrator's and the account's address and id ([above](#managing-accounts)).
`docker compose … logs -t app | grep -E '\] (sign-in|admin|account) '` lists
all of it with times.

**How long the lines stay** is up to Docker; Aldine deletes none. With
`deploy/docker-compose.prod.yml` each container keeps five files of 10 MB,
so the age depends on how much is logged, and without it Docker keeps
everything. Either way the log goes with the container, which an update
replaces. For a fixed number of days, and a log that outlives updates, hand it
to the system's journal in an override file:

```yaml
services:
  app:
    logging:
      driver: journald
      options: { tag: aldine }
```

and set the days in `/etc/systemd/journald.conf`, for the whole machine
(`MaxRetentionSec=14day`, then `systemctl restart systemd-journald`). Your
privacy notice should name the figure.

### What people do themselves

Everyone with an account has **Your data** at the bottom of Account settings,
so a request to export or delete an account never has to go through you:

- **Export your data** downloads one ZIP: `account.json` (profile, sign-in
  methods, access token names and dates, git host and Zotero logins,
  personal templates, the projects shared with them and their role there,
  open invitations to them, and the comments they wrote) and, under
  `projects/<name> (<id>)/`, every branch of every project they own (trashed
  ones too) as the ZIP the Share dialog downloads. Projects shared with them
  are listed, not included. No password hash, token value or share-link
  secret is in it. The ZIP streams out one branch at a time; one export runs
  per account at a time, `RL_EXPORT_BURST` (default 3) in a row, then one
  every 10 minutes. A branch that cannot be archived is named under
  `incomplete` in `account.json` instead of failing the download.
- **Delete account** asks them to type their address (an account without
  one: its name) and shows first what happens to each of their projects, with
  the export one click away:
  - **A project someone else can edit goes on**, with its history, comments
    and everyone in it. Its new owner is the first person on the share list
    with **Can edit** (the list is in the order people joined). If there is
    none, it is the account that came in first through a share link that
    still allows editing. People who may only comment or view, guests, and
    disabled accounts are passed over. The new owner gets an email if the
    server sends any, links their own Zotero library and git host (the old
    owner's Zotero link and the token they stored in **Git access** are
    removed), and has the project counted in their storage from then on. With
    `ALDINE_STORAGE_QUOTA_MB` that can put them over their limit: they can go
    on writing, but uploads and new projects are refused, in their other
    projects too, until they delete something. The email says so then.
  - **A project nobody else can edit is deleted at once**, history and an
    Aldine-created GitLab repository included (not moved to the trash: with
    the owner gone, nobody could restore it). So is what they had in their
    trash: to have a shared project deleted, they move it there first.
  - **A project shared before 1.17 through its plain address** may have
    people who edit it although Aldine records none of them as joined. While
    that sharing is on and no co-author takes the project over, the page names
    it and says that it is deleted with the account; inviting someone who can
    edit keeps it. You see how many there are when you delete an account here.

  If this outcome changes while the page is open, because the next owner
  leaves or somebody who can edit joins, say, the deletion is refused and the
  page shows the new outcome. Someone who joins or leaves without changing it
  does not stop the deletion. Everything else goes as when you delete the
  account here. A session older than 10 minutes must confirm it is them: the password, or for a single sign-on account (and
  everyone under `ALDINE_SSO_ONLY`) a sign-in again at the provider. An
  account on `ALDINE_ADMIN_EMAILS` cannot delete itself: remove the address
  from the list and restart first. A disabled account cannot sign in, so it
  can do neither: enable it for them, or delete it here. The server log gets
  `[aldine] account <them> [<id>] deleted itself (…)`.

Both take a browser session (access tokens are refused) and the delete
accepts only a JSON body.

### When someone leaves

Aldine asks an identity provider only when somebody signs in. A person you
lock or delete there can no longer sign in, but what they are already signed in
with goes on. Three things end it:

1. **At once, by hand:** **Disable account** on `/admin` locks the account and
   ends its sessions, access tokens and assistants on every path. Projects and
   comments stay. To pass on or remove their projects, use **Delete account**.
2. **By itself, for sessions:** no session lasts longer than
   `ALDINE_SESSION_MAX_DAYS` (90) from the sign-in, or `ALDINE_SESSION_IDLE_DAYS`
   (30) from its last use. Where the identity provider decides who may work,
   `ALDINE_SESSION_MAX_DAYS=7` means that a person who left is out within a
   week, and everyone else signs in once a week, with single sign-on usually
   without typing anything.
3. **By itself, for access tokens and assistants:** they have no end of their
   own unless their owner gave them one. With
   `ALDINE_TOKENS_NEED_SIGNIN_DAYS=30` they are refused once their owner has
   not signed in for 30 days. Nothing is deleted: after the next sign-in they
   work again. A script that runs on somebody's token then needs that person to
   sign in now and then. While the setting is on, Aldine keeps the date of the
   last sign-in with the account; accounts it has no date for yet start
   counting on the day you switch it on.

A maximum set lower applies to sessions that exist already, the time from the
last use to new ones and those used again. Neither ends an account: compare the
list on `/admin` with your directory now and then, for example once a term.
What a disabled person connected for others stops with them: a project that
syncs with a git host or a Zotero library through their key needs one of
somebody else.

## When the disk is full

If neither the project files (`DATA_DIR`) nor the collab snapshots
(`META_DIR/yjs`) can be written, because the volume is full or read-only, the
app keeps the text people type in memory and tries to store it again: after 2,
4 and 8 seconds, then every 16. The log says `could not store …` once per
document and `… is stored again` when it worked. Everyone who has the file
open sees **Not saved**; opening a project with such a file says that the file
list could not be loaded.

Make room, or make the folders writable again, **while the app keeps running**.
Nothing else is needed: the text is stored within 16 seconds. Do not restart
the app first. A stop makes one last try, and what still cannot be written is
then only in the browser tabs that are open. They send it again after the
start, or offer it as a download (below). As long as one of the two places can be written, the text is safe there
and nobody sees **Not saved**. Without the project files, typesetting and the
file list still fail until they can be written. Without the snapshots, the app
keeps the open documents in memory until their snapshots are written as well.
If it is stopped before that, the document starts afresh from its file, and a
browser tab that was open is turned away. The person is told so, and is offered
a download of what the server had not saved; nothing is merged by itself, or
the text would be in the file twice. On a read-only `META_DIR`
the outdated snapshot cannot be removed either: ask people to close their tabs
before a stop, because one that reconnects afterwards can bring the latest text
in a second time.

To make room from inside the app, delete another project and empty the trash.
Files and folders of the affected project can be deleted too, from a page that
still shows them. The app then asks first, because that deletion cannot be
undone there and takes the latest edits to those files with it. A
deleted file frees its own size, but what the history has of it stays.

If only one file cannot be written, for example because of its permissions, it
holds up its project for as long as someone has it open, and for two minutes
after that. Then its text is put beside it as `<name>-unsaved-edits`. The same
happens at once when a folder is where the file was, or a file where its folder
was. The log says which file and why.

With several app nodes (`REDIS_URL`), only people connected to the node that
could not store the text see **Not saved**, and only that node tries again.

## Keys of outside services

A person who connects Zotero, GitHub, GitLab, Gitea or Forgejo leaves a key
with Aldine: their Zotero key, their git host token, the token an owner
stores for one project, and the Zotero key a linked project syncs with. They
are in the datastore (`aldine.db`, the JSON files or Postgres), so also in
every backup. Unless you set a key of your own, whoever can read those can use
them.

**Encrypt them.** Make a value and put it into `.env`:

```bash
echo "ALDINE_SECRETS_KEY=$(openssl rand -base64 32)" >> .env
```

Then start Aldine again. It encrypts the keys it has (AES-256-GCM) and every
new one, and says how many in its log. People notice nothing. A start that is
interrupted goes on where it stopped with the next one. With Postgres, this first start
also rewrites the two tables the keys were in, so that no readable copy stays
in the files; they are locked while it does, a short while on a large instance.

- **Keep the value in a second place that is not the backup**, your password
  store for example. `deploy/backup.sh` does not save `.env`. A backup without
  the value restores everything except these keys.
- **Backups from before are as they were**, readable. Delete them when you can,
  or have people replace their keys. With Postgres, its write-ahead log and
  any archive of it are such copies too.
- Without the setting nothing changes. `/admin` and the log at start then say
  how many keys are stored readable.

**If the value is lost or wrong**, Aldine starts and everything else works. The
log and `/admin` name how many keys cannot be read; a sync or a search that
needs one says so, and Account settings shows it at the connection. Put the
earlier value back and restart, and they work again: nothing is deleted. If it
is gone for good, each person connects Zotero or their git host once more, and
owners link the Zotero library of their projects again.

**To change the value**, move the old one to `ALDINE_SECRETS_KEY_OLD` and set a
new `ALDINE_SECRETS_KEY`. After one start all keys are encrypted with the new
one, and you can take the old one out. **To go back** to readable keys, before
you return to a release without this setting for instance, leave
`ALDINE_SECRETS_KEY` empty and start once with the value in
`ALDINE_SECRETS_KEY_OLD`.

Not covered: Aldine's own access tokens, sessions and reset links are stored as
digests, passwords as scrypt hashes. The links of share links are stored
readable, because the share dialog shows them again. The keys in `.env` itself
(mail, single sign-on, `GITLAB_TOKEN`) are yours to protect.

## Scaling notes

- **Scale vertically first** — a bigger box absorbs a lot of users before you
  need HA. LaTeX compiles are the resource driver; if you host for a group,
  cap them per user with `ALDINE_COMPILE_QUOTA_MIN` and read `/api/usage` for a
  usage UI. Users over quota get HTTP 402 with `quotaExceeded: true`. Cap
  disk per project owner with `ALDINE_STORAGE_QUOTA_MB`: account settings
  and /admin show each account's usage, and an owner over the limit gets
  HTTP 402 with `storageExceeded: true` for anything that grows storage
  substantially, while editing keeps working. Collaborators see the owner's
  limit, with the owner named. A deleted file stays in the project's
  history, so deleting files frees less than their size; deleting the
  project and emptying the trash frees all of it.
- **When one box isn't enough**, move the compiler off the app box: run the
  compiler container on a cheap burstable machine against the shared data volume
  (NFS or similar) and set `COMPILER_URL` to point at it. The app knows exactly
  one compiler URL, so a *fleet* of them needs a load balancer in front, and
  that path isn't tested yet.
- **Datastore**: the default is one SQLite file, `aldine.db` in the secrets
  volume (fine for one node). Postgres is the prerequisite for ever running
  more than one app node, and the switch is config, not code:
  ```bash
  # in .env: a secret password, set before the bundled Postgres first starts
  # (it keeps the password it was created with; the fallback `aldine` is public)
  POSTGRES_PASSWORD=<a long random value>
  DATABASE_URL=postgres://aldine:<the same value>@db:5432/aldine
  # bring up with the bundled Postgres (or point at a managed one)
  docker compose --project-directory . -f deploy/docker-compose.full.yml -f deploy/docker-compose.prod.yml \
    --profile postgres up -d
  ```
  Users, sessions, tokens, project metadata, comments and usage are then
  stored in Postgres; git repos stay on disk, and the Yjs snapshots and the
  signing secret stay in the secrets volume. The same test suite passes on
  every backend. Nothing copies an existing instance's SQLite or JSON data
  into Postgres: an instance switched over starts with no accounts and lists
  no projects, so choose the backend before people use it. `deploy/backup.sh`
  puts a dump of the bundled database in its tarball (section 4).
  On Kubernetes, or wherever the secrets volume is network storage, give
  SQLite a block-backed volume, not an NFS or SMB share: SQLite's file
  locking is not reliable on those. Or use Postgres.
  Enabling Redis works the same way: `--profile redis` plus the `REDIS_URL`
  line in `.env`. Postgres and Redis sit on their own internal network
  (`store`) with the app; the compiler, which runs untrusted TeX, cannot
  reach them.

See [../docs/SCALING.md](../docs/SCALING.md) for the full multi-node picture
and the remaining single-node walls.

## Agent API metrics

The app writes one log line per agent-initiated typeset and one per revert
of Claude-authored commits — no extra storage, so any log store that can
filter lines answers the three questions from
[docs/plans/agent-api/00-overview.md](../docs/plans/agent-api/00-overview.md):

```
[metric] agent_compile user=<id> project=<id> ok=<true|false> ms=<n>
[metric] agent_revert user=<id> project=<id> commits=<n>
```

`user` is `operator` on an auth-off instance. On the AWS stack the app's
log group is in CloudWatch; these Logs Insights queries run over a 14-day
window (Claude's own commits are those authored "Claude"; the total agent
commit count for the revert share is
`git log --author=Claude --since=… --oneline | wc -l` over the project
repos, or the History panel):

```
# 1. second-week agent compile: users whose SUCCESSFUL agent compiles span
#    more than a week (first and last more than 7 days apart); a broken
#    compiler or a user who never got a PDF must not count as retained
filter @message like /\[metric\] agent_compile/
| parse @message "user=* project=* ok=* ms=*" as user, project, ok, ms
| filter ok = "true"
| stats min(@timestamp) as first, max(@timestamp) as last by user
| filter last - first > 7 * 24 * 3600 * 1000

# 2. agent compiles per connected project per week
filter @message like /\[metric\] agent_compile/
| parse @message "user=* project=* ok=* ms=*" as user, project, ok, ms
| stats count() / 2 as perWeek by project
| sort perWeek desc

# 3. reverted agent commits (divide by the Claude-authored commit count)
filter @message like /\[metric\] agent_revert/
| parse @message "commits=*" as commits
| stats sum(commits) as reverted
```

Connections are logged as `[metric] agent_connect user=… via=pat|oauth
scope=all|N` when a token is minted or a Connect consent is granted, so
"connected" in query 2 can be the set of users with an `agent_connect` line
rather than one inferred from compiles. A compile the compiler refused
before running (its `DATA_DIR` is not the server's) is logged as
`[aldine] agent compile could not start …`, not as a metric line. Metric 4
(the demo-connector → self-host funnel) is Phase 4 and not instrumented.

Without CloudWatch: `docker compose logs app | grep '\[metric\]'` and the
same arithmetic.

## All configuration

Everything is env-gated; blank/unset means "off" or the listed default. The
compose files hand a variable to a container only when they name it, and
nothing warns about one they do not name:

- `deploy/docker-compose.full.yml` passes on everything in this table that
  `.env` can set. What it cannot are paths inside the container (`CACHE_DIR`,
  `PLUGINS_DIR`, `THEMES_DIR`, the logo files of
  [docs/BRANDING.md](../docs/BRANDING.md)), which need a volume too: set both
  under the `app` service in an override file.
- `deploy/docker-compose.yml`, the small one, passes on `AUTH_ENABLED`,
  `ALDINE_PUBLIC_URL`, `ALDINE_ACCESSIBLE_PDF`, `COMPILE_SANDBOX` and
  `LIVE_PAGES` only. Add a line under `environment:` for anything else, or use
  the full file.

`docker compose … exec app env` (the same files as at start) shows what
arrived.

| Variable | Purpose |
|---|---|
| `ALDINE_DOMAIN` | Domain Caddy serves + provisions TLS for (`tls` profile) |
| `ALDINE_PUBLIC_URL` | The public URL of the instance — origin plus the path prefix when Aldine is served under one (`https://aldine.example.com` or `https://server/internal/aldine`). Used in OAuth callbacks, reset links, and by the MCP connector (OAuth issuer, PDF links, the in-chat viewer's fetch allowlist) — required for SSO, email and the connector. Browsers must then reach the instance at this host (or at an IP address or `localhost`): a state-changing request or collab socket from any other origin is refused (`ALDINE_ALLOWED_ORIGINS` adds more). Unset, the host each request was sent to is accepted (its `X-Forwarded-Host` only with `TRUST_PROXY` set) |
| `ALDINE_ALLOWED_ORIGINS` | More origins, comma-separated, that browsers may send state-changing requests and open collab sockets from, besides `ALDINE_PUBLIC_URL` (`https://aldine.example.com,https://latex.example.com`). For an instance reached under a second name. Requests without an `Origin` header (curl, scripts, agents) and with a bearer token are not affected |
| `ALDINE_MCP` | `1` = serve the MCP endpoint at `/mcp` for Claude (see [docs/AGENT_API.md](../docs/AGENT_API.md)). Needs a credential: `AUTH_ENABLED=1` (Connect button or personal access tokens) or `ALDINE_MCP_TOKEN`; with neither, every request is 401. `RL_MCP_BURST` tunes its rate limit (default 60) |
| `ALDINE_MCP_SYNC` | `1` = add the `sync_status`, `push` and `pull` MCP tools, so Claude can sync a project with the git repository it is linked to, where the project's owner allows it in Project settings. Off by default; keep it off where the MCP token is public (see [docs/AGENT_API.md](../docs/AGENT_API.md)) |
| `ALDINE_MCP_TOKEN` | Static bearer for `/mcp` when `AUTH_ENABLED` is off (single-tenant); ignored with auth on. Sent as `Authorization: Bearer …` or `X-Aldine-Token` |
| `ALDINE_OAUTH_REGISTRATION` | `open` (default) = any OAuth client can connect, by registering itself at `/oauth/register` or by presenting a client metadata URL; `closed` = only clients an administrator added with `npm run oauth:add-client -w apps/server` (`node dist/cli/oauth-add-client.js` in the image). Closed answers `/oauth/register` with 403, drops `registration_endpoint` from discovery and never fetches client metadata. See [Only clients you registered](../docs/AGENT_API.md#only-clients-you-registered). Any other value counts as `closed` and is warned about at boot |
| `ALDINE_SIGNING_SECRET` | Signs the connector's 15-minute PDF links and the browser cookie that exempts a known browser from the per-account sign-in wait; at least 32 characters (`openssl rand -base64 32`), shorter refuses to boot. Blank = generated once into `META_DIR`; set it when app nodes do not share that volume, rotate it to expire every outstanding link (and that exemption) |
| `ALDINE_CSP`, `ALDINE_CSP_ALLOW` | The pages' Content-Security-Policy: they run scripts from this server only and talk to no other. `on`; `report` = browsers block nothing and name in their console what they would have; `off`. Unset = `on` with the bundled plugins alone, `report` while a plugin of your own is loaded, also a bundled one you changed; the log says so at start. To switch it on then, use your plugins once with the browser's console open, list what they need, and set `on`. The second lists more origins, comma-separated (`https://cdn.example.org,wss://live.example.org`), for a plugin of your own that loads or asks something elsewhere. A script that a proxy or CDN adds to the page (web analytics for instance) is blocked unless its origin is listed. No page can stand in another site's frame, whatever this says, and the PDF viewer in an assistant's chat keeps a policy of its own |
| `ALDINE_SECRETS_KEY`, `ALDINE_SECRETS_KEY_OLD` | Encrypts people's keys for Zotero and their git host tokens in the datastore, and so in backups; at least 32 characters (`openssl rand -base64 32`), shorter refuses to boot. Unset = they are stored readable, and the log and `/admin` say so. The second holds earlier values, comma-separated, while the key is changed. See [Keys of outside services](#keys-of-outside-services) |
| `ALDINE_BASE_PATH` | URL prefix to serve under (`/internal/aldine`) when Aldine shares a host with other apps. Defaults to the path of `ALDINE_PUBLIC_URL`, else the root. The proxy passes the prefix through unchanged; `/api/health` also answers at the root for healthchecks. The Claude connector URL is `<ALDINE_PUBLIC_URL>/mcp`; OAuth discovery also lives at the origin root with the prefix inserted (`/.well-known/oauth-authorization-server<prefix>`, `/.well-known/oauth-protected-resource<prefix>/mcp`), so the proxy must forward those two paths to Aldine as well as the prefix itself |
| `ALDINE_APP_BIND` | Host interface for the app port (set `127.0.0.1` behind a proxy) |
| `ALDINE_PORT` | Host port for the app in `deploy/docker-compose.full.yml` (default `8080`). The bundled Caddy reaches the container directly and ignores it; if you run the nginx sample, change its two `proxy_pass` upstreams to match, and use the same port in a local `ALDINE_PUBLIC_URL` |
| `AUTH_ENABLED` | `1` (or `true`, `yes`, `on`) = multi-user login, ownership, sharing. Unset (or `0`, `false`, `no`, `off`) = single-tenant, no login. Any other value stops the server at start. With accounts off and `ALDINE_PUBLIC_URL` naming a host other than this machine (or `TRUST_PROXY` set), the server logs a warning at start |
| `ALDINE_SESSION_MAX_DAYS`, `ALDINE_SESSION_IDLE_DAYS` | How long a sign-in lasts: at most this many days from the sign-in (default `90`), and from its last use (default `30`). Fractions work: `0.5` is twelve hours. A lower maximum also ends older sessions at the next start. See [When someone leaves](#when-someone-leaves) |
| `ALDINE_TOKENS_NEED_SIGNIN_DAYS` | Access tokens and connected assistants of an account are refused once its person has not signed in for this many days, and work again after the next sign-in (default: they do not depend on it). See [When someone leaves](#when-someone-leaves) |
| `ALDINE_ADMIN_EMAILS` | Comma-separated emails that may open `/admin` (accounts, active users, projects, compile time) and disable, confirm, reset or delete accounts there (see [Managing accounts](#managing-accounts)). Never project content; needs `AUTH_ENABLED=1` to mean anything. A password account counts only once it has confirmed its address (see [Sign-up and invites](#sign-up-and-invites)) |
| `ALDINE_SSO_ONLY` | `1` = disable password auth entirely (SSO only) |
| `ALDINE_SIGNIN_LOG_ADDRESS` | The client's address in [the sign-in log](#the-sign-in-log): `short` (default) = the network only, `full`, or `none` |
| `ALDINE_SIGNUP` | `open` (default) = anyone who reaches the instance can create an account; `approval` = every account created from then on, password or single sign-on, waits until an administrator approves it on `/admin`, unless an open project invitation is for its proven address or ORCID iD (see [Approving new accounts](#approving-new-accounts)). Accounts that already exist are not affected. Any other value counts as `approval` and is warned about at boot |
| `GOOGLE_OAUTH_CLIENT_ID/SECRET` | Google SSO |
| `GITHUB_LOGIN_CLIENT_ID/SECRET` | GitHub SSO (login), on github.com; `GITHUB_URL` does not move sign-in |
| `ORCID_CLIENT_ID/SECRET`, `ORCID_SANDBOX` | ORCID SSO (login); `ORCID_SANDBOX=1` targets sandbox.orcid.org |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | OpenID Connect SSO with your own identity provider; redirect URI `<ALDINE_PUBLIC_URL>/api/auth/oauth/oidc/callback`. No secret = public client (PKCE only). Setup recipes in [docs/OIDC.md](../docs/OIDC.md) |
| `OIDC_LABEL`, `OIDC_SCOPES` | Button text (default `Single sign-on`); scopes (default `openid email profile`, `openid` always added) |
| `OIDC_ALLOWED_GROUPS`, `OIDC_GROUPS_CLAIM` | Comma-separated groups allowed to sign in (unset = everyone the IdP authenticates); the claim holding them (default `groups`) |
| `OIDC_EMAIL_VERIFIED` | `require` (default): use the IdP's address only when `email_verified` is true; `trust`: always (only if users cannot edit their address at the IdP) |
| `ALDINE_AVATARS` | `0` = no profile pictures from the identity provider: Aldine fetches none and shows initials (default on). See [docs/OIDC.md](../docs/OIDC.md#profile-pictures) |
| `OIDC_LOGOUT`, `OIDC_POST_LOGOUT_REDIRECT_URI`, `OIDC_LOGOUT_URL` | `local` (default): Sign out ends the Aldine session only; `idp`: then continue at the IdP's `end_session_endpoint` (or `OIDC_LOGOUT_URL`), returning to `OIDC_POST_LOGOUT_REDIRECT_URI` (default `<ALDINE_PUBLIC_URL>/`). See [docs/OIDC.md](../docs/OIDC.md#signing-out) |
| `LDAP_URL`, `LDAP_SEARCH_BASE`, `LDAP_SEARCH_FILTER`, `LDAP_BIND_DN`, … | Sign-in with the username and password of a directory (LDAP, Active Directory). Off until `LDAP_URL` is set. Every setting, and a table for administrators who come from Overleaf Server Pro: [docs/LDAP.md](../docs/LDAP.md) |
| `SAML_IDP_METADATA` or `SAML_ENTRYPOINT` and `SAML_CERT`, `SAML_ID_FIELD`, … | Sign-in with a SAML 2.0 identity provider (Shibboleth, DFN-AAI, Keycloak); needs `ALDINE_PUBLIC_URL`. Every setting, and a table for administrators who come from Overleaf Server Pro: [docs/SAML.md](../docs/SAML.md) |
| `RL_SAML_BURST` | Answers from the SAML identity provider taken at once from one address (default `60`, then one per second). A large answer counts for more |
| `RL_SAML_TOTAL_BURST` | The same from everybody together (default `300`, then five per second). Raise it if more people than that sign in within a minute |
| `GITHUB_URL` | GitHub instance the sync OAuth connect talks to, and the one a token connect without a URL reaches (default `https://github.com`). Set it to a GitHub Enterprise Server (`https://github.example.edu`) whose OAuth app is in `GITHUB_CLIENT_ID/SECRET`; the API is then `<GITHUB_URL>/api/v3`. Users connecting with a personal access token can point the dialog at any GitHub Enterprise Server without it ("Using GitHub Enterprise Server?"). Clone, push and pull go to the clone URL the instance returns, never github.com, and the token is passed inline per operation. Changing it later leaves links made on another instance to connections made there |
| `GITHUB_CLIENT_ID/SECRET` | GitHub **sync** OAuth app (repo import/push/pull) — separate from login, registered on `GITHUB_URL`'s instance. Its redirect URL stays `<ALDINE_PUBLIC_URL>/api/github/oauth/callback`. Unset = token connect only |
| `GITLAB_URL` | GitLab instance the OAuth connect talks to (default `https://gitlab.com`). Users connecting with a personal access token can point the dialog at any https instance, sub-path installs included |
| `GITLAB_CLIENT_ID/SECRET` | GitLab **sync** OAuth application with scope `api`; redirect URL `<ALDINE_PUBLIC_URL>/api/remotes/gitlab/oauth/callback`. Unset = token connect only |
| `ZOTERO_OAUTH_CLIENT_KEY/SECRET` | Connect to Zotero: the client key and secret of an application registered at [zotero.org/oauth/apps](https://www.zotero.org/oauth/apps), callback URL `<ALDINE_PUBLIC_URL>/api/zotero/oauth/callback`. Zotero hands each user a read-only key (library and groups) through its OAuth 1.0a key exchange; the key is kept with the account in the datastore (META_DIR or Postgres), never under `DATA_DIR`. Each instance registers its own application. Needs `ALDINE_PUBLIC_URL` as well: the callback is built from it only, never from the request's `Host` or `X-Forwarded-Host`, so without it the button stays hidden. Unset = users paste a key they create at Zotero |
| `GITEA_URL` | Gitea or Forgejo instance the connect and clone forms start from, and the one a connect without a URL uses (https only, sub-path installs included). Unset by default, so users type their instance. Users can still enter any other instance |
| `ALDINE_PRIVATE_GIT_HOSTS` | Host names or IP addresses, comma-separated, of internal GitLab, Gitea or Forgejo instances that users may connect by URL (`gitlab.internal,10.0.0.5`). The server reaches an instance a user typed in only at public addresses, for API calls and git alike, and follows its redirects only on the same origin (git follows none); loopback, private, link-local and metadata addresses are refused unless listed here. `GITHUB_URL`, `GITLAB_URL` and `GITEA_URL` need no entry |
| `REMOTE_PROVIDERS` | Comma list of remote providers offered in the UI (default `github,gitlab,gitea`; `gitea` is Gitea and Forgejo, Codeberg included, token connect with a mandatory instance URL and no server-side settings); leave one out to hide it |
| `GITLAB_TOKEN` | Service-account personal access token for GitLab provisioning: scope `api`, Owner on `GITLAB_DEFAULT_GROUP` (Maintainer cannot delete projects). Used only to create projects and subgroups in the group, push provisioned projects, and delete projects Aldine created; never to list or import a user's repositories. Provisioning is off unless both this and `GITLAB_DEFAULT_GROUP` are set |
| `GITLAB_DEFAULT_GROUP` | Full path of the root group new projects are created in (`research/latex`); users may pick any subgroup of it in the new-project dialog, or create one. Deleting a project deletes the GitLab project only when Aldine created it, an imported repository is never touched; GitLab's delayed deletion is handled (a purge is requested, otherwise the scheduled date is reported), and restoring the project re-creates it in the same namespace |
| `GITLAB_DEFAULT_VISIBILITY` | Visibility of provisioned GitLab projects: `private` (default), `internal` or `public` |
| `AUTOPUSH_DEBOUNCE_MS` | Quiet period after an autosave commit on `main` before the server pushes a provisioned project (default `30000`). Failed pushes back off exponentially, capped at 15 minutes, and stop after 8 attempts until the next commit |
| `AUTOPULL_POLL_MS` | How often the server looks at the git host for a project with Autopull on that someone has open (default `30000`). One look serves every open tab. With no tab in view it is every 5 minutes, and a host that fails is asked less and less often, down to every 15 minutes. The server asks, so the git host never needs to reach it |
| `AUTOPULL_CLOSED_MS` | How often the server looks while nobody has such a project open (default `900000`, 15 minutes, give or take a quarter; `0` = never). A look is one `git ls-remote`; only new commits cause a fetch, and it never pushes. Four times less often once nobody has edited or opened the project for 7 days. After a failure less and less often, down to every 6 hours; a host that does not answer is left alone for all its projects, for up to about an hour. A refused token is not tried again until someone opens the project or changes the token, or the server restarts |
| `AUTOPULL_CLOSED_DAYS` | A project without an edit, a pull or anyone opening it for this many days is not looked at until someone opens it (default `30`) |
| `AUTOPULL_CLOSED_AT_ONCE` | How many projects nobody has open are looked at at the same time (default `2`) |
| `SMTP_HOST/PORT/USER/PASS/FROM`, `SMTP_SECURE` | Sign-up confirmation and password-reset email via SMTP |
| `SES_FROM` + `AWS_REGION` | Sign-up confirmation and password-reset email via AWS SES (instead of SMTP); `AWS_DEFAULT_REGION` is read when `AWS_REGION` is unset |
| `ANTHROPIC_API_KEY` / `OPENROUTER_API_KEY` / `OPENAI_API_KEY` | AI error-fix; precedence OpenRouter > OpenAI > Anthropic |
| `ALDINE_AI_MODEL`, `ALDINE_AI_BASE_URL` | Override AI model / OpenAI-compatible endpoint. With `ALDINE_OUTSIDE_SERVICES=off`, a service of your own named here [stays on](../docs/OUTSIDE_SERVICES.md#your-own-ai-service) |
| `ALDINE_AI_AUTOFIX` | `1` = a failed typeset someone asked for is diagnosed in the AI fix panel without a click, unless the panel still lists fixes that can be applied; auto-typeset runs are not (default off) |
| `ALDINE_TOUR` | `0` = no onboarding tour on this instance: no "Take a 2-minute tour" offer, and no "Show the tour" in the palette, the menus or Settings. Default on. With accounts, how far each person got is kept on their account |
| `ALDINE_ACCESSIBLE_PDF` | `0` = no accessible PDFs (beta) on this instance: no **Accessible PDF…** in the Download menu and the Share dialog, and a request for one is refused. Default on. What one takes of the server, and its limits: [docs/ACCESSIBLE_PDF.md](../docs/ACCESSIBLE_PDF.md#on-your-server) |
| `ALDINE_OUTSIDE_SERVICES` | `off` = the server sends no request to an outside service: no literature search, DOI or arXiv look-up, Zotero, reference look-ups, profile pictures, publishers' templates, AI error fix or public git hosts. What you name in a setting of its own stays: identity provider, mail server, your git host, your own AI service. Default `on`. The list of hosts is in [docs/OUTSIDE_SERVICES.md](../docs/OUTSIDE_SERVICES.md) |
| `ALDINE_REFERENCE_CHECK` | `on` (default) = **Check references** in the References panel may send a project's cited titles, DOIs and arXiv ids to Crossref, OpenAlex, DBLP, doi.org and arXiv, after someone in that project agreed once; `off` = no lookups on this instance, only the local checks (missing keys, duplicates, uncited entries). See [docs/REFERENCE_CHECK.md](../docs/REFERENCE_CHECK.md) |
| `ALDINE_PDF_CHECK` | The check of the typeset PDF in **Check before submission** ([docs/PRESUBMISSION.md](../docs/PRESUBMISSION.md#the-typeset-pdf)): `auto` (default) = after every complete typeset, in the compiler container, in a slot of its own; `on-demand` = only when someone presses **Check the typeset PDF**; `off` = never, and the project setting is hidden (`on` reads as `auto`). A project's owner can choose `auto` or `on-demand` for it |
| `ALDINE_PDF_CHECK_MAX_MB`, `ALDINE_PDF_CHECK_MAX_PAGES`, `ALDINE_PDF_CHECK_TIMEOUT_S`, `ALDINE_PDF_CHECK_MAX_STREAM_MB` | Bounds of one typeset-PDF check: PDF size (default 50 MB; larger is not checked), pages (default 300; the rest are not checked), time (default 60 s; what it found by then is shown, and the check runs again next time), and how far one compressed stream may inflate (default 256 MB; a PDF with a larger one is not checked). The compiler caps them at 200 MB, 2000 pages, 300 s and 1 GB. The check's memory is capped on the compiler side (`PDF_CHECK_MEM_MB`, `PDF_CHECK_GS_MEM_MB`, default 1024 each, see [docs/PRESUBMISSION.md](../docs/PRESUBMISSION.md#the-typeset-pdf)) |
| `ALDINE_CROSSREF_MAILTO` | Contact address sent to Crossref only (as `mailto` and in the User-Agent), which puts the reference check in Crossref's polite pool; unset = the public pool. Never sent to the other indexes |
| `ALDINE_REFERENCE_CHECK_CACHE_HOURS`, `ALDINE_REFERENCE_CHECK_MAX_LOOKUPS`, `ALDINE_REFERENCE_CHECK_MAX_MINUTES`, `RL_REFCHECK_BURST` | How long the reference check keeps an index's answer (default 168 hours), how many requests one run may send (default 2000), how long one run may take before the rest is "not checked" (default 10 minutes), and how many runs one person may start in a row (default 6, then one every 5 minutes) |
| `ALDINE_COMPILE_QUOTA_MIN` | Per-user compile minutes per month (blank = uncapped) |
| `ALDINE_PRIVACY_URL`, `ALDINE_LEGAL_URL`, `ALDINE_TERMS_URL`, `ALDINE_ACCESSIBILITY_URL` | Links to your privacy policy, legal notice (imprint, Impressum), terms of use and accessibility statement, shown as **Privacy policy**, **Legal notice**, **Terms** and **Accessibility** under the sign-in card, in the account menu and in About. With `ALDINE_TERMS_URL` set, the sign-up form says "By creating an account you agree to the terms and the privacy policy". Each must be `https` (`http` only for `localhost`); anything else is left out with a boot warning. Unset = no link. See [docs/BRANDING.md](../docs/BRANDING.md#privacy-policy-legal-notice-and-terms) |
| `ALDINE_STORAGE_QUOTA_MB` | Storage per project owner in MB: working files of every branch, git history and trashed projects; not typeset output (blank = unlimited). Over it, uploads, imports, new projects, duplicates, new branches and pulls get HTTP 402; editing keeps working |
| `ALDINE_DATASTORE` | `sqlite` (default): accounts, sessions, project settings and comments in `META_DIR/aldine.db`, filled from the JSON files of an earlier release on its first start. `json`: the JSON files instead. Leave it unset with `DATABASE_URL`: the server refuses to start with both |
| `DATABASE_URL` | Postgres datastore (blank = `ALDINE_DATASTORE`) |
| `PG_POOL_MAX` | Postgres pool size (default 10) |
| `REDIS_URL` | Shared rate limits + collab sync across app nodes |
| `SENTRY_DSN` | Error tracking. Server errors only (5xx, unhandled rejections and crashes): the stack, the error text with addresses and credentials cut, and the route as registered (`/api/projects/:id/file`). No URL, request body, cookie or header is sent, and no trail of log lines or outgoing requests |
| `SENTRY_ENVIRONMENT` | Which instance an error came from (`production`, `staging`, …). Defaults to `NODE_ENV`, then `production` |
| `SENTRY_RELEASE` | Build an error belongs to. Defaults to `ALDINE_VERSION`, then the package version |
| `TRUST_PROXY` | How many reverse proxies stand in front of the app; the client address is the one the outermost of them adds to `X-Forwarded-For`. `1` = one proxy (set by the prod overlay; needed behind any proxy), `2` = a CDN or load balancer in front of your proxy. A count is honoured only when the proxy connects from a loopback, private or link-local address; a proxy that connects from a public address has to be named. Or the proxies' addresses and CIDR ranges, comma-separated (`loopback,10.0.0.0/8`). Unset, `0`, `false`, `no` or `off` = off |
| `COOKIE_SECURE` | `1` = Secure session cookies (prod overlay sets it) |
| `RL_LOGIN_BURST`, `RL_REGISTER_BURST`, `RL_AI_BURST`, `RL_AI_REFILL_PER_MIN`, `RL_REF_BURST`, `RL_SEARCH_BURST`, `RL_REPLACE_BURST`, `RL_COPY_BURST`, `RL_TEMPLATE_REPO_BURST`, `RL_FORMAT_BURST`, `RL_PRESUBMISSION_BURST` | Rate-limit tuning (sane defaults) |
| `RL_ADMIN_BURST` | Account actions on `/admin` one administrator may take in a row (default 30, then one every 2 seconds) |
| `RL_EXPORT_BURST` | "Export your data" downloads one account may start in a row (default 3, then one every 10 minutes) |
| `RL_INVITE_BURST` | Invitation mails a project owner may send per hour when sharing by email, Resend included (default 20). Over it, the invitation is still made and the owner is told who was not mailed |
| `RL_SHARE_BURST` | Invitations a project owner may make per hour (default 200): each address or ORCID iD invited from the share dialog, and each Invite again, counts once. Over it, the request is refused and nothing of it is saved |
| `ALDINE_IMPORT_MAX_MB` | Largest project ZIP the import accepts, in whole MB (default `60`, at most `1024`). Unpacked, the files may come to three times that, and at least 200 MB; one file inside stays limited to 40 MB when compressed. The server holds the archive and its unpacked files in memory during an import, so it needs several times the limit in free memory. A reverse proxy in front has to allow the limit times 4/3 plus 1 MB (`client_max_body_size` in nginx); the start log names the figure |
| `COPY_MAX_BYTES` | Largest project, in bytes of files, that Duplicate copies (default 256 MB); a larger one is refused with a pointer to Download ZIP |
| `RL_GUEST_JOIN_BURST`, `RL_GUEST_LINK_BURST` | Guests joining through share links without an account: per client address (default 20, one more every 30 s) and per link (default 50, one more every 20 s) |
| `RL_MCP_BURST`, `RL_VISIT_BURST`, `RL_OAUTH_TOKEN_BURST`, `RL_OAUTH_REGISTER_BURST`, `RL_OAUTH_CLIENT_BURST` | Bursts for MCP requests (default 60), review-mark writes (60), the OAuth token endpoint (30), client registration (10) and consent-page client lookups (60) |
| `ALDINE_SEARCH_MS` | Time a project search or replace may scan before it is stopped and refused (default 2000 ms). Each scan runs in a worker thread of its own; one per person and four per server at a time |
| `ALDINE_COMPILE_PER_MIN` | Typesets per minute per client (default: no limit). Meant for a public demo under launch traffic |
| `ALDINE_PROTECTED_PROJECTS` | Comma-separated project ids that every visitor may read and typeset and nobody may change (a public demo's sample papers) |
| `LOG_LEVEL` | Server log level (default `info`; `warn` keeps only warnings and errors) |
| `DATA_DIR` | Project git repositories, their branch worktrees and each branch's `.aldine-out` compile output. The image sets `/data`. The compiler's `DATA_DIR` must be the same volume |
| `META_DIR` | Secrets and metadata: the SQLite datastore (`aldine.db`) or the JSON one (each file with its last-good `.bak`), the Yjs snapshots, the generated signing secret. The image sets `/secrets`. Keep it out of `DATA_DIR`: the compiler must never see it |
| `CACHE_DIR` | Template-repository checkouts and downloaded venue kits (default `.cache/latex` in the install directory, which in the image is not on a volume: the cache starts empty when the container is recreated) |
| `COMPILER_URL` | Where the app reaches the compiler (default `http://localhost:4020`; the image sets `http://compiler:4020`) |
| `PORT` | Port inside the container: the app listens on `3000`, the compiler on `4020` |
| `PLUGINS_DIR` | Folder of plugins the app serves (the image sets `/srv/plugins`, the built-in three) |
| `THEMES_DIR` | Folder of editor colour themes, one YAML file each (the image sets `/srv/themes`, the built-in six). To add your own, mount a folder with copies of the built-in files plus yours; the format is in [docs/THEMES.md](../docs/THEMES.md). Read at start: restart the app after a change |
| `ALDINE_MCP_CLIENT_TOKEN` | For the stdio MCP entry point (`dist/mcp/stdio.js`): the value of `ALDINE_MCP_TOKEN`, which it must present when that is set (or pass `--token`) |
| `RL_COMPILE_CONCURRENCY` | Typesets one client (the signed-in user, else the IP address) may have in flight on an app node (default 2) |
| `COMPILE_TIMEOUT_MS`, `MAX_CONCURRENT_COMPILES` | Compiler-container limits: per-compile timeout (default 120000 ms) and compiles in flight (default 2). `deploy/docker-compose.full.yml` passes both through from `.env` |
| `COMPILE_SANDBOX`, `COMPILE_SANDBOX_READ` | Compiler container. Keeps each typeset inside its own project: `auto` (default) confines when the kernel has Landlock and warns when it does not, `require` refuses to typeset without it, `off` never confines. The second names more folders typesets may read. [docs/SANDBOX.md](../docs/SANDBOX.md) |
| `ALDINE_PREAMBLE_CACHE` | Compiler container. `0` turns off the precompiled preamble (pdfLaTeX projects load their packages from a format built in the background, rebuilt when the preamble or a file it reads changes). On by default |
| `ALDINE_THUMBNAILS`, `THUMBNAIL_TIMEOUT_MS`, `THUMBNAIL_MEM_MB` | Compiler container. After each successful typeset, page 1 is rendered with Ghostscript into a small image for the project list. `0` turns that off; the timeout (default 10000 ms) bounds one render, which runs after the typeset has answered, and the memory limit (default 1024 MB) what it may take; a page that needs more gets no image. On by default |
| `ALDINE_PROJECT` | Compose project name for `backup.sh`/`restore.sh` (default `aldine`) |
| `ALDINE_BACKUP_DB` | `skip` = `deploy/backup.sh` writes a backup without the database when `DATABASE_URL` points outside the stack (back that database up with its own tools); unset, it refuses |
| `ALDINE_TEXLIVE_SCHEME` | Compiler image build (`deploy/docker-compose.full.yml`): `medium` (default; scheme-medium + pictures/latexextra/bibtexextra + publisher classes + humanities, PSTricks and chess + Arabic/Cyrillic/Greek scripts, no CJK, about 5 GB on disk) or `full` (all of TeX Live, ~9 GB). Prebuilt images: set `ALDINE_TEXLIVE=-full` instead |
| `ALDINE_VERSION`, `ALDINE_TEXLIVE` | Prebuilt images (`docker-compose.yml`): the release to run (default: the current release, pinned in the file) and the compiler variant, empty (medium TeX Live plus the common collections) or `-full` (all of TeX Live, from 0.4.0). Single extra packages: a derived image with `RUN tlmgr install <pkg>`, see the root README, "Need a package it does not have?" |
| `ALDINE_TRASH_DAYS` | Days deleted projects stay restorable in the trash before the daily sweep purges them (default `30`) |
| `TEMPLATE_REPOS` / `TEMPLATE_REPOS_FILE` | Git repositories whose template folders join the gallery under their label: a JSON array of `{ id, label?, url, ref?, path?, tokenEnv?, user? }`, inline or in the file `TEMPLATE_REPOS_FILE` names. Read once at boot; a bad entry is logged and skipped. Checkouts live in `CACHE_DIR/template-repos/<id>`. Field reference in `library/templates/README.md` |
| *(per repository)* the variable `tokenEnv` names | Read token for a private template repository, e.g. `TEMPLATE_REPO_LAB_TOKEN`. Any name; injected per git operation, never written to the checkout's `.git/config` |
| `TEMPLATE_REPOS_REFRESH_MS` | How often template repositories are fetched again (default `600000` = 10 min; values below `60000` are raised to it). "Refresh templates" in the new-project dialog fetches on demand |
| `ALDINE_TEMPLATE_PREVIEWS` | App server. Each template from a template repository is typeset by the compiler once per version, after a sync that changed it, so the New project chooser shows its page 1 (kept in `CACHE_DIR/template-previews/<repo>`; a failed render is retried on a later sync). `0` turns that off and those templates show a title-page placeholder. Shipped templates are rendered before release and ship in the image; a folder in your own `TEMPLATES_DIR` shows the placeholder. On by default |
| `TEMPLATE_REPO_MAX_BYTES` | Size cap per template-repository checkout (default `52428800` = 50 MiB); an oversize checkout is deleted and reported as an error |
| `ALDINE_PERSONAL_TEMPLATE_REPOS` | How many template repositories one account can add in Account settings, seen only by that account (default `5`; `0` turns personal templates off). Needs accounts. A private one is read with the account's git host connection; a host on a private address is refused unless the account connected it. See "Personal repositories" in `library/templates/README.md` |

### Experimental: the runner

Not covered by the 1.x promise; these may change or go in any release
([docs/STABILITY.md](../docs/STABILITY.md)). The runner runs one command on
a throwaway copy of a project and brings back the files it makes, without
network access ([docs/RUNNER.md](../docs/RUNNER.md) has the design, the
threat model and how to turn it on with `deploy/docker-compose.runner.yml`).
It needs sign-in (`AUTH_ENABLED=1`).

| Variable | Description |
|---|---|
| `ALDINE_RUNNER_SOCKET` | Path of the runner's Unix socket. Set by `deploy/docker-compose.runner.yml`; unset, the runner is off |
| `ALDINE_RUNNER_USERS` | Comma-separated confirmed addresses of the people who may start runs; nobody else can |
| `ALDINE_RUNNER_TIMEOUT_S` | Wall-clock limit per run in seconds, default 120, at most 600 |
| `RL_RUNNER_BURST`, `RL_RUNNER_REFILL_PER_MIN` | Runs a person may start in a row (30) and how many come back per minute (3) |

### Tests and internals

These exist for the test suites, for development and for tuning. They are
not covered by [docs/STABILITY.md](../docs/STABILITY.md) and may change or go
away in any release; none of them belongs in a production `.env`.

| Variable | Purpose |
|---|---|
| `ALDINE_RESET_ECHO` | `1` = echo reset tokens in the API response (dev only, never in prod). A reset completed this way does not confirm the account's address |
| `ALDINE_TEST_HOOKS`, `ALDINE_TEST_ALLOW_LOOPBACK_CIMD` | `1` = test-only routes, and http or loopback URLs for template repositories, venue kits and OAuth client metadata. Never set in production |
| `GITLAB_API_BASE` | Tests only: replaces `<instance>/api/v4` for every GitLab call and disables the https check on pasted instance URLs. Never set in production |
| `GITEA_API_BASE` | Tests only: replaces `<instance>/api/v1` for every Gitea/Forgejo call and lets a pasted instance URL be http. Never set in production |
| `GITHUB_API_BASE` (for an Enterprise Server use `GITHUB_URL` instead), `ZOTERO_API_BASE`, `OPENALEX_API_BASE`, `DOI_API_BASE`, `ARXIV_API_BASE`, `CROSSREF_API_BASE`, `DBLP_API_BASE`, `ORCID_API_BASE`, `ORCID_PUB_API_BASE` | Tests only: point that client at a mock server |
| `ALDINE_AUTOCOMMIT_MS` | Quiet period after an edit before it is committed (default `20000`) |
| `ALDINE_SAVE_RETRY_MS` | Pause before a document that could not be stored is tried again (default `2000`); it doubles with each failure, up to eight times this |
| `ALDINE_AGENT_PRESENCE_TTL_MS` | How long Claude's presence in a document outlives its last write (default `60000`) |
| `REMOTE_STATUS_TTL_MS` | How long one fetch of a remote serves every editor's ahead/behind status (default `30000`) |
| `GIT_STALL_SECONDS` | How long a git host may send nothing before a fetch or clone counts as failed (default `30`); a push gets four times as long, for hooks that check it. It limits silence, not the whole transfer, so a large repository still works. A connection the host never answers ends after twice this |
| `VENUE_KIT_TIMEOUT_MS` | Shortens the 20-second download limit for a venue kit |
| `TEMPLATES_DIR`, `VENUES_FILE`, `WEB_DIST`, `ALDINE_PDF_VIEWER_HTML` | Where the app finds the folder templates, the venue-kit registry, the built web app and the in-chat PDF viewer (the defaults point into the install) |
| `TEXLIVE_SCHEME_FILE` | Compiler: the file it reads its TeX Live scheme name from (the image writes it) |
