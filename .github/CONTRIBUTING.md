# Contributing to Aldine

Thanks for your interest! Aldine is a slim, self-hostable LaTeX collaboration
platform. This guide gets you productive quickly.

## Layout

```
apps/server     Fastify API + embedded Hocuspocus (Yjs) collab + git + datastore
apps/compiler   TeX Live compile service (latexmk wrapper), sandboxed
apps/web        React + Vite + CodeMirror 6 + pdf.js frontend
apps/e2e        Playwright suites (main + auth) and helpers
apps/site       aldine.dev landing page and the logo drawings (brand/)
library/        Built-in plugins (zotero, references, aifix), templates, editor themes
deploy/         Compose files, single-VPS deploy bundle (Caddy TLS, backups, prod overlay)
deploy/aws/     Terraform for an AWS Fargate deployment (see its README)
docs/           Architecture & scaling notes, plus the user-story inventory
```

[`docs/USER_STORIES.md`](../docs/USER_STORIES.md) is the behavioral contract: what
Aldine promises, by domain, with the suite that automates each one. Adding a
headline feature means adding a story there and a Playwright test for it.

## Architecture

```
┌────────────┐   HTTP/WS    ┌──────────────────────────────┐
│  Browser   │ ───────────► │  app (Node 22)               │
│  React +   │              │  Fastify API + Hocuspocus    │
│  CM6 + Yjs │              │  git repos + worktrees       │
└────────────┘              └──────────┬───────────────────┘
                                       │ shared volume /data
                            ┌──────────▼───────────────────┐
                            │  compiler (TeX Live medium)  │
                            │  latexmk wrapper, sandboxed  │
                            └──────────────────────────────┘
```

- One Yjs document per file per branch (`project::branch::path`), persisted
  straight to the git worktree with debounced writes and auto-commits.
- Branches are git worktrees, so every branch is editable concurrently.
- Compile output stays inside the project tree (`.aldine-out/`, kept out of
  git history) which keeps latexmk's incremental cache warm. When leftover
  build files break a document whose source is fine, **Recompile from
  scratch** (the menu beside Typeset, or the command palette) deletes the
  main document's `.aldine-out/` and typesets it again.

### Data and storage

Two separate concerns, behind two seams:

- **Project files**: real git repos + worktrees on disk (`store.ts`). This is
  what gives you branches and history.
- **Relational/metadata**: users, sessions, project metadata, review comments,
  and usage go through the `DataStore` interface (`db/`). Three backends:
  - **SQLite** (default): one file, `META_DIR/aldine.db`, through the
    `node:sqlite` module built into Node, so no dependency. On its first
    start it copies the JSON files of an earlier release and leaves them as
    they were.
  - **JSON files** (`ALDINE_DATASTORE=json`): the default before 1.7, kept
    for anyone who wants plain files.
  - **Postgres** (set `DATABASE_URL`): the horizontally-scalable backend, and
    the prerequisite for ever running multiple app nodes. `pg` is an optional
    dependency; the same conformance suite runs against all three.

For how this scales past one box (and what the remaining walls are), see
[docs/SCALING.md](../docs/SCALING.md).

## Local development

```bash
npm ci
# one-time: a compiler on :4020 (docker container sharing ./.data)
docker build -t aldine-compiler apps/compiler
docker run -d --name aldine-compiler-dev -p 4020:4020 -v "$PWD/.data:/data" aldine-compiler

# API on :3000, Vite on :5173 (proxies /api, /plugins + /collab to :3000)
npm run dev -w apps/server
npm run dev -w apps/web    # in another terminal
```

Open http://localhost:5173.

## Checks before a PR

```bash
npm run typecheck -w apps/server
( cd apps/web && npx tsc --noEmit )
npm run build -w apps/web
npm run test -w apps/web                  # vitest unit tests
npm run test:github -w apps/server        # hermetic GitHub-sync integration test
npm run test:gitlab -w apps/server        # GitLab-sync integration
npm run test:gitea -w apps/server         # Gitea/Forgejo-sync integration
npm run test:db -w apps/server            # datastore conformance (JSON; add
                                          # TEST_DATABASE_URL for the Postgres leg)
```

The Playwright suites build and start their own app instance (:3100 main, :3200
auth), but they do not start a compiler, and they run against `.data-e2e`. Point
a compiler at **that** directory, not `.data`: a compiler on the dev directory
answers `/health` happily and fails every compile test with "root file not
found".

```bash
DATA_DIR=$(pwd)/.data-e2e PORT=4020 node apps/compiler/server.js   # in its own terminal
npx playwright test -c e2e                                   # main (no-auth)
npx playwright test -c apps/e2e/playwright.auth.config.ts         # auth
npx playwright test -c apps/e2e/playwright.base-path.config.ts    # served under /internal/aldine (:3300)
ALDINE_REMOTE_URL=https://staging.example.com npx playwright test -c apps/e2e/playwright.remote.config.ts  # a deployed instance
```

Kill the dev compiler container from the previous section first, or it holds
:4020. Two of the `07-features` tests need full TeX Live and fail on BasicTeX;
everything else passes locally.

CI runs the typecheck/build/integration checks on pushes to `main` and on PRs
(`.github/workflows/ci.yml`), including the datastore conformance suite against
a real Postgres service. The browser suites are not in CI yet: they need a TeX
Live image, so run them locally before a PR that touches a headline feature.

### Venue kits

`library/templates/venues.json` points at publisher downloads, which are never
committed and are best not fetched on your own machine. The **Venue kit
inspect** workflow downloads one on a GitHub runner and lists what it holds
and which files its sources load:
`gh workflow run venue-kit-inspect.yml -f kit=<id>` (add `-f url=<address>` to
try another official source). Run **Template previews** on your branch to
typeset the changed kits; a branch run keeps the images as an artifact rather
than proposing them.

## Contributor License Agreement

The first pull request you open gets a `license/cla` status check that links
to [CLA assistant](https://cla-assistant.io/trahloff/Aldine). Sign in with
GitHub there and click once; it takes a few seconds and covers everything you
contribute afterwards. The text you sign is [docs/CLA.md](../docs/CLA.md).

You keep the copyright to your work. What the agreement grants Aldine is the
right to distribute your contribution, including under licence terms that differ
from today's AGPL-3.0 — so that a future commercial edition or licence change
does not require tracking down every contributor. Aldine is AGPL-3.0 today and
self-hosting stays free either way. If that trade is not one you want to make,
say so in an issue rather than silently walking away; it is a reasonable thing to
disagree about.

## Conventions

- **Match the surrounding code** — comment density, naming, idioms.
- Security matters: the compiler is sandboxed (restricted shell-escape, no
  egress, dropped caps) and API tokens live in the secrets volume, never in the
  compiler-visible projects dir. Don't loosen these without discussion.
- New persistence goes through the `DataStore` interface (JSON + Postgres), not
  ad-hoc files. See [docs/SCALING.md](../docs/SCALING.md).
- Prefer a focused Playwright or integration test with any behavioral change.

## Releasing

One release a week, cut on Sunday evening, Berlin time, from whatever is on
`main` by then; a merged PR waits for that Sunday. Two kinds of fix do not
wait: a security fix, and a fix for a bug that loses or corrupts data, go out
as a patch release as soon as they are merged.

Each release asks every self-hoster to pull new images, which is why there is
one a week and not one per merge. An install pinned with `ALDINE_VERSION`
moves only when its owner changes the pin, and `latest` moves only after the
maintainer approves the `promote` job described below.

Of the default compiler image, an upgrade downloads about 100 MB: Node.js,
biber's warmed cache and the compile service, which every release rebuilds to
pick up Debian's security fixes. The TeX Live layers (about 2.3 GB compressed)
come from the release build cache, the `buildcache-*` tags in each image's
GHCR package, and keep their digests from one release to the next.

Every instance downloads TeX Live again (1.4 GB or more) in two cases. The
first is a release that bumps the base image digest or the tlnet snapshot
date in `apps/compiler/Dockerfile`, so batch those bumps and say so in the
CHANGELOG. The second is a release built without the cache: the first one
built after the cache was introduced, or the first after someone deletes a
`buildcache-*` tag.

A version tag ships to nobody. Pushing one runs `.github/workflows/release.yml`,
which checks the tag is on main and every version pin agrees with it, runs the
full CI suite on that commit, builds `aldine-app` and `aldine-compiler` as
immutable `x.y.z` and `sha-<commit>` tags, boots those exact digests with the
user-facing compose file and typesets a document with a bibliography inside
the sandbox. Then it waits. `:latest` moves, and the GitHub Release appears,
only when you approve the `promote` job (the `latest` environment) in that
same run. Until then nothing a self-hoster pulls has changed.

```bash
# 1. move the CHANGELOG's [Unreleased] entries under a new [x.y.z] heading,
#    and add the compare link at the bottom of the file
# 2. match every pin to the tag you are about to push
npm pkg set version=0.4.0 --workspaces --include-workspace-root
#    and the ${ALDINE_VERSION:-…} default in docker-compose.yml and the README
#    block, the image tags and x-casaos version in
#    deploy/casaos/docker-compose.yml, the image tags in docs/TRUENAS.md,
#    the JSON-LD version and date and the llms.txt status on aldine.dev,
#    the self-hosting guide (compose block, FROM tag, "Applies to" line),
#    and the MCP Registry entry:
sed -i '' -E 's/("softwareVersion": )"[^"]+"/\1"0.4.0"/; s/("dateModified": )"[^"]+"/\1"'"$(date +%F)"'"/' apps/site/index.html
sed -i '' -E "s/^Status: [^ ]+ \\([A-Za-z]+ [0-9]{4}\\)/Status: 0.4.0 ($(LC_ALL=C date '+%B %Y'))/" apps/site/llms.txt
jq '.version = "0.4.0"' deploy/mcp-registry/server.json > server.json.tmp && mv server.json.tmp deploy/mcp-registry/server.json
sed -i '' -E 's/(aldine-(app|compiler):(\$\{ALDINE_VERSION:-)?)[0-9]+\.[0-9]+\.[0-9]+/\10.4.0/g; s/Applies to Aldine [0-9.]+[0-9]/Applies to Aldine 0.4.0/' apps/site/self-hosting/index.html
#    (GNU sed: -i without ''; scripts/check-release-pins.mjs tells you which
#    pin you missed)
# 3. commit, then tag
git tag v0.4.0 && git push origin main v0.4.0
# 4. when the run pauses at "promote", try 0.4.0 somewhere real, then approve
```

To roll back, run "Promote to latest" by hand (Actions tab) with the previous
version: it re-tags the digests that already exist, no rebuild. The same
command is the way to re-promote a version whose approval you let expire.

Budget about an hour for the build: the compiler is built twice, as the
default `medium` scheme and as `-full`, and the full TeX Live image is around
2.8 GB compressed per architecture. Both variants are smoked and promoted
together, so `latest` and `latest-full` always name the same release.
