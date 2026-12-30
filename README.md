# [Aldine](https://aldine.dev)

**Write LaTeX together. Fast, versioned, yours.**

[![Tests and images of main](https://github.com/trahloff/Aldine/actions/workflows/main-images.yml/badge.svg)](https://github.com/trahloff/Aldine/actions/workflows/main-images.yml)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25073516.svg)](https://doi.org/10.5281/zenodo.25073516)

Aldine is a self-hosted, open-source collaborative LaTeX editor and an
Overleaf alternative. It is slim and built for speed: real-time multi-cursor
editing, every project a real git repo with branches, native Zotero, ~2s warm
recompiles. Two containers and one SQLite file by default: no database server
to run, nothing to babysit.

**[Try the live demo](https://demo.aldine.dev)** (resets nightly) ·
**[Quick start](#quick-start)** ·
**[Docs and guides](https://aldine.dev/docs/)** ·
[How Aldine compares](#how-aldine-compares)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/editor-dark.png">
  <img alt="Aldine editor: LaTeX source on the left, live PDF on the right" src="apps/e2e/shots/editor-light.png">
</picture>

<details>
<summary>Watch it: live collaboration, a two-second recompile and a SyncTeX jump (7 MB GIF)</summary>

![A collaborator's edits stream in live, the PDF recompiles in about two seconds, and double-clicking the PDF jumps the editor to the source line](apps/e2e/shots/demo.gif)

</details>

> **Status:** 1.0 since October 2026; within 1.x an upgrade needs no manual
> step ([docs/STABILITY.md](docs/STABILITY.md)). Young software: expect rough
> edges, and file issues generously.

## Features

- **Bring your Overleaf projects**: drop an Overleaf ZIP on the home screen; the root file is found and the first typeset runs. Administrators can [move a whole self-hosted Overleaf](docs/OVERLEAF_MOVE.md), people and history included.
- **Real-time collaboration**: Yjs CRDT, multi-cursor with live presence, unlimited collaborators.
- **Git-native with branches**: every project is a real git repository; branch, edit and merge back from the UI.
- **GitHub, GitLab, Gitea and Forgejo sync**: import, publish, push and pull (by hand or automatically), and open a pull or merge request from the editor.
- **Fast, sandboxed compiles**: TeX Live and latexmk, ~2s warm recompiles, in a container with no network and restricted shell-escape.
- **Native Zotero**: your whole library or one collection, a `.bib` kept in sync, `\cite{` autocomplete.
- **Review and visual editing**: anchored comments with suggested edits; a byte-stable visual mode with editable math and tables.
- **Claude as a collaborator** (optional): a built-in MCP server; every change Claude makes is a git commit you can revert ([docs/AGENT_API.md](docs/AGENT_API.md)).
- **Accounts when you need them** (off by default): Google, GitHub, ORCID or your own OpenID Connect sign-in, share links, an admin page.

<details>
<summary>Watch it: Claude edits, typesets and leaves commits to review (4 MB GIF)</summary>

![Claude edits the open document, adds a section, typesets, and History lists its commits with a review prompt](apps/e2e/shots/agent-demo.gif)

</details>

<details>
<summary><strong>Everything else</strong>: visual editor and review details, AI error fix, SyncTeX, search, auth, branding, scaling…</summary>

- **Visual editing mode**: LaTeX renders as formatted text while the source
  stays authoritative and **byte-stable** (it never rewrites source you didn't
  deliberately edit). WYSIWYG math (click a formula to edit it in a MathLive
  popover; a formula MathLive would rewrite, such as one with a `\label`,
  alignment, a comment or a line break inside, opens as source), editable
  tables, inline tracked changes from review suggestions,
  paste-rich-text-to-LaTeX, image-previewing figure chips, and an outline.
  From the keyboard, Ctrl+Enter (⌘Enter on a Mac) with the caret in a
  formula's or a table's source opens its editor. Cursor-reveal shows raw
  source under the caret, including a remote collaborator's. Switch between
  Source and Visual in the toolbar or the command palette (⌘K); a `.tex` file
  opens as source until you pick Visual, and your browser remembers the last
  choice.
- **Review mode**: select text and leave an anchored, threaded comment;
  optionally attach a suggested replacement the author accepts with one click.
  Comments highlight in the editor, resolve/reopen, and track edits. An
  assistant asks for a decision with options, and a person answers in one step.
- **AI error fix** (optional, BYO key): on a failed typeset, get a
  plain-English diagnosis and one-click fixes. Set `OPENROUTER_API_KEY`,
  `OPENAI_API_KEY`, or `ANTHROPIC_API_KEY` on the server to enable (that
  precedence order if several are set; `ALDINE_AI_MODEL` overrides the model).
  With `ALDINE_AI_AUTOFIX=1` a typeset someone asks for that fails runs the
  diagnosis without a click, once per new error, unless fixes from the last one can still be applied
  (auto-typeset runs never do). The key stays server-side and never reaches
  the browser. Unset the key and Aldine is a 100% AI-free editor.
- **Find and cite papers without leaving the editor**: search the literature
  by title or author (OpenAlex), or paste a DOI / arXiv id — one click appends
  the BibTeX and inserts the `\cite` (no account, free public APIs).
- **SyncTeX both ways**: double-click the PDF to jump to source; ⌘J to jump
  the PDF to your cursor, with a highlight flash.
- **Plugin system**: manifest + ES module plugins add sidebar panels and
  write into the editor. Zotero, references, and AI-fix ship as plugins;
  write your own.
- **Templates & import**: article, IAC conference paper, beamer and
  report/thesis; a template for each publisher class the compiler's TeX Live
  carries (Elsevier, IEEE, ACM, REVTeX, LNCS and more: 15 in the published
  images); 25 official conference and journal kits (NeurIPS, ICML, ACL, CVPR,
  Springer Nature, Wiley, …) downloaded from the publisher when you create
  the project; plus your group's own templates from any git repository
  (`TEMPLATE_REPOS`). Or import an existing project from an Overleaf ZIP.
- **Editor niceties**: auto-typeset on idle, live whole-document word count,
  spellcheck, Vim keybindings, PDF zoom + download, selectable PDF text with
  Find (⌘F in the preview), drag-drop figure upload,
  previews of images and PDFs from the file tree, plain-English error
  hints + raw log, command palette (⌘K / Ctrl+K), Format document
  (latexindent on the compile service, Shift+Alt+F / ⌥⇧F; indentation only,
  one undo step).
- **Search and replace across the project**: every text file on the branch,
  open or not, with match case, whole word and regular expressions; Replace
  all changes open documents live for everyone and lands as one commit.
- **Multi-user auth** (optional): set `AUTH_ENABLED=1` for login, per-project
  ownership, and sharing (invitations, or share links with a role, an
  expiry and, if the owner allows it, guests without an account). Google, GitHub & ORCID SSO,
  your own OpenID Connect provider (Keycloak, Authentik, Authelia, Pocket ID;
  [docs/OIDC.md](docs/OIDC.md)), SAML 2.0 for Shibboleth and DFN-AAI
  ([docs/SAML.md](docs/SAML.md)), LDAP or Active Directory
  ([docs/LDAP.md](docs/LDAP.md)), or email/password (scrypt-hashed, revocable HTTP-only-cookie sessions);
  `ALDINE_SSO_ONLY=1` disables passwords entirely. Off by default
  (single-tenant); the collab socket is access-checked. People can add
  further email addresses to their account and confirm them; sharing with
  any of them shares with the account ([docs/OIDC.md](docs/OIDC.md#further-email-addresses)).
  `ALDINE_ADMIN_EMAILS=you@example.org` opens `/admin`: accounts, active
  users (7 / 30 days, editing now), projects, compile time, and per account
  disable, confirm address, password reset and delete. Never project content.
  In `deploy/docker-compose.yml`, add it under `environment:` of the `app`
  service; the full file passes it on from `.env`. `ALDINE_SIGNUP=approval`
  keeps every new account, password or single sign-on, waiting until an administrator approves it on
  `/admin`, unless a project invitation is for its proven address; with email
  set up, the administrators get a mail when one starts waiting, with the
  person's note on what they will use Aldine for, and the person gets a
  welcome mail with three first steps once approved. `/signup` opens the
  sign-up form directly, for a "Request access" link.
- **Your name next to ours**: `ALDINE_INSTANCE_NAME`, a logo, your website and
  a support contact (`ALDINE_SUPPORT`) show who runs the instance and whom to
  ask for help, beside Aldine's own name, on the sign-in page, the project
  list, About and the browser tab; administrators can change the support
  contact on `/admin`. `ALDINE_PRIVACY_URL`, `ALDINE_LEGAL_URL` and
  `ALDINE_TERMS_URL` link your privacy policy, legal notice and terms from the
  sign-in page, the account menu and About. [docs/BRANDING.md](docs/BRANDING.md).
- **Scales when you need it**: one SQLite file by default; set
  `DATABASE_URL` for Postgres and `REDIS_URL` for shared rate limits and
  cross-node collab events. One app node is still the supported topology;
  [docs/SCALING.md](docs/SCALING.md) says exactly what is and isn't built.
- **Apple-style UI**: system fonts, hairline borders, light & dark mode,
  keyboard-first (⌘S typeset, ⌘J jump, ⌘K command palette).

</details>

## Quick start

Download the compose file and start it:

```bash
curl -O https://raw.githubusercontent.com/trahloff/Aldine/main/deploy/docker-compose.yml
docker compose up -d
```

Open http://localhost:8080. Projects live in the `aldine-data` volume, and
everything else (accounts, SSO, AI fix, email) is opt-in through environment
variables. The first pull is big: TeX Live in the compiler image is about
2.4 GB to download and 5 GB on disk.

<details>
<summary>The compose file, to paste instead</summary>

```yaml
name: aldine

services:
  app:
    image: ghcr.io/trahloff/aldine-app:${ALDINE_VERSION:-1.29.0}
    ports:
      - "8080:3000"
    volumes:
      - aldine-data:/data
      - aldine-secrets:/secrets
    networks: [frontend, backend]
    cap_drop: [ALL]
    cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETUID, SETGID] # to hand the volumes to its own user
    security_opt: [no-new-privileges]
    init: true
    restart: unless-stopped

  compiler:
    image: ghcr.io/trahloff/aldine-compiler:${ALDINE_VERSION:-1.29.0}${ALDINE_TEXLIVE:-}
    volumes:
      - aldine-data:/data
    # The compiler runs untrusted LaTeX. Keep this block.
    networks: [backend]
    mem_limit: 2g
    pids_limit: 256
    cap_drop: [ALL]
    cap_add: [CHOWN, DAC_OVERRIDE, FOWNER, KILL, SETUID, SETGID] # to hand the volume to its own user
    security_opt: [no-new-privileges]
    init: true
    restart: unless-stopped

networks:
  frontend: {}
  backend:
    internal: true # no route to the internet

volumes:
  aldine-data:
  aldine-secrets:
```

Keep the `name: aldine` line wherever you save it: it fixes the volume names,
which is what lets you switch compose files later and what `deploy/backup.sh`
looks for.

</details>

- **Pinned to a version.** The file pins `${ALDINE_VERSION:-…}` to the current
  release, so nothing changes under a running install. To upgrade, back up,
  set `ALDINE_VERSION=<new version>` in a `.env` file next to it, then
  `docker compose pull && docker compose up -d`
  ([deploy/README.md, "Pinning and upgrading"](deploy/README.md#pinning-and-upgrading)).
- **A missing TeX package?** Add it with a two-line derived image, or switch
  to all of TeX Live with `ALDINE_TEXLIVE=-full`
  ([deploy/README.md, "More TeX packages"](deploy/README.md#more-tex-packages)).
- **On a NAS**: [CasaOS and ZimaOS](deploy/casaos/docker-compose.yml),
  [TrueNAS](docs/TRUENAS.md), [Unraid](docs/UNRAID.md).
- **For a server with a domain**: [deploy/README.md](deploy/README.md) is the
  single-VPS runbook (reverse proxy or bundled Caddy, backups, SSO,
  Postgres, every setting); [deploy/aws](deploy/aws) has a Terraform
  deployment. [SECURITY.md](.github/SECURITY.md) covers the sandbox and how to report
  a vulnerability.

## How Aldine compares

| | Aldine | Overleaf CE (self-hosted) | git + VS Code + LaTeX Workshop |
|---|---|---|---|
| Deploy | 2 containers, `docker compose up` | Overleaf Toolkit; `sharelatex`, `mongo` and `redis` containers ([source][ol-req]) | n/a (local) |
| Real-time collaboration | ✅ CRDT, unlimited collaborators | ✅ ([source][ol-repo]) | ❌ (async via git) |
| Review comments / suggested edits | ✅ | ❌ commenting and track changes are Server Pro only ([source][ol-cmp]) | PR reviews |
| Git branches from the UI | ✅ projects *are* git repos | ❌ git integration is Server Pro only ([source][ol-cmp]) | ✅ (it *is* git) |
| GitHub/GitLab/Gitea sync + PRs/MRs from the editor | ✅ | Overleaf documents GitHub synchronization as "a premium feature for Overleaf Cloud users" ([source][ol-gitdocs]); absent from its on-premises comparison ([source][ol-cmp]) | ✅ natively |
| Zotero | Whole library **or one collection** | Overleaf lists Zotero among the third-party integrations of its cloud platform ([source][ol-onprem]); absent from its on-premises comparison ([source][ol-cmp]) | Via Better BibTeX auto-export |
| Warm recompile | ~2s (persistent latexmk cache) | Not measured | Local |
| Templates gallery | Starters, 15 publisher classes, 25 conference and journal kits, your own from git | ❌ private template management is Server Pro only ([source][ol-cmp]) | CTAN / your own |
| Package coverage | TeX Live medium + latexextra and more (about 5 GB); **all of TeX Live** with `ALDINE_TEXLIVE=-full` | Minimal TeX Live in the image; full with `tlmgr install scheme-full` ([source][ol-tl]) | Whatever you install |
| Rich-text / visual editing | ✅ byte-stable, WYSIWYG math, editable tables | ✅ Visual Editor; its code is in the open-source repository ([source][ol-visual]) | ❌ |
| Maturity | Young: 1.0 since October 2026, first release July 2026 | Overleaf dates from 2011 ([source][ol-about]) | Very mature |
| License | AGPL-3.0 | AGPL-3.0 ([source][ol-repo]) | MIT/varies |

[ol-cmp]: https://docs.overleaf.com/on-premises/welcome/server-pro-vs.-community-edition
[ol-req]: https://docs.overleaf.com/on-premises/getting-started/requirements/software-requirements
[ol-tl]: https://docs.overleaf.com/on-premises/installation/upgrading-tex-live
[ol-repo]: https://github.com/overleaf/overleaf
[ol-about]: https://www.overleaf.com/about
[ol-gitdocs]: https://docs.overleaf.com/integrations-and-add-ons/git-integration-and-github-synchronization
[ol-onprem]: https://www.overleaf.com/for/enterprises/when-to-use-overleaf-on-premises-vs-in-the-cloud
[ol-visual]: https://github.com/overleaf/overleaf/tree/main/services/web/frontend/js/features/source-editor/extensions/visual

If Overleaf CE fits you, use it; it's good software. Aldine exists for people
who want review comments with suggested edits, git and Zotero without paid
tiers, in a deployment they can hold in their head.

Every Overleaf CE cell except "Not measured" links to the Overleaf page it
was checked against on 2026-10-12. For GitHub synchronization and Zotero we
found no Overleaf page that states them for the on-premises editions, so
those cells quote what Overleaf does say. A longer, dated version of this
comparison is at
[aldine.dev/self-hosted-overleaf](https://aldine.dev/self-hosted-overleaf/).

## Screenshots

| | |
|---|---|
| <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/home-dark.png"><img alt="Home: the project list as a shelf of first pages, each from the project's last typeset" src="apps/e2e/shots/home-light.png"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/visual-dark.png"><img alt="Visual editing mode: the same LaTeX paper rendered as formatted text with typeset math, next to the live PDF" src="apps/e2e/shots/visual-light.png"></picture> |
| Home: page 1 of every project's last typeset | Visual editing: byte-stable, math and tables editable in place |
| <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/review-dark.png"><img alt="Review mode: anchored comment threads with suggested edits" src="apps/e2e/shots/review-light.png"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/branches-dark.png"><img alt="Branch menu on a project" src="apps/e2e/shots/branches-light.png"></picture> |
| Review mode: threads + one-click suggestions | Branches: create, switch, merge from the UI |
| <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/zotero-dark.png"><img alt="Zotero panel: search your library and insert citations" src="apps/e2e/shots/zotero-light.png"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="apps/e2e/shots/history-dark.png"><img alt="History view with checkpoints and diffs" src="apps/e2e/shots/history-light.png"></picture> |
| Zotero: cite from your library or collection | History: auto-checkpoints, named checkpoints, diffs |

## Development, plugins and templates

- Local setup, tests and the architecture: [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md).
- Writing a plugin: [library/plugins/README.md](library/plugins/README.md).
- Templates, including your group's own from a git repository: [library/templates/README.md](library/templates/README.md).
- How typesets are kept inside their project: [docs/SANDBOX.md](docs/SANDBOX.md).
- Live pages while you type in long documents (experimental): [docs/LIVE_PAGES.md](docs/LIVE_PAGES.md).
- Accessible PDF for screen readers (experimental): [docs/ACCESSIBLE_PDF.md](docs/ACCESSIBLE_PDF.md).
- How it scales past one box: [docs/SCALING.md](docs/SCALING.md).
- Large projects, what is done, being built and open: [docs/plans/large-projects](docs/plans/large-projects/README.md).

## Citing Aldine

If Aldine helped with your paper or thesis, a line in the acknowledgements
("Written in Aldine, https://aldine.dev") is the simplest thanks. To cite the
software itself, use "Cite this repository" on GitHub; it reads
[`CITATION.cff`](CITATION.cff). Each release is archived on Zenodo;
[10.5281/zenodo.25073516](https://doi.org/10.5281/zenodo.25073516) always
points to the latest version.

## License

Copyright (C) 2026 Tobias Rahloff.

[AGPL-3.0](LICENSE): self-host freely; if you offer a modified Aldine as a
service, share your changes. Plugins may use any license; each template folder
carries its own `LICENSE`, and venue kits come from the publisher, never from
this repository. Overleaf, Claude, Zotero, GitHub, GitLab and other names are
trademarks of their owners; Aldine is an independent project, not affiliated
with or endorsed by any of them.

Two things stated plainly, because finding them out later feels like a
bait-and-switch. **A hosted Aldine service is not ruled out**: if you would
use one, [start a discussion](https://github.com/trahloff/Aldine/discussions)
or open an issue. Contributions are accepted under a [CLA](docs/CLA.md) that
permits relicensing, so a commercially licensed edition is possible in
future. What will not change: the self-hosted
edition stays AGPL-3.0, and no feature that works today moves behind a paid
tier. The name is handled separately in [docs/TRADEMARK.md](docs/TRADEMARK.md).

If Aldine saves you time, you can [buy me a coffee](https://buymeacoffee.com/trahloff).
