# Aldine MCP server: Claude as a collaborator (Agent API)

The Aldine Agent API serves the [Model Context Protocol](https://modelcontextprotocol.io)
at `/mcp`. Add your instance as a connector in claude.ai, Claude Desktop, Cowork
or Claude Code and Claude reads and edits the LaTeX in your projects, typesets
them, gets the errors back with file and line, and shows the PDF inside the
chat. Every edit lands as a git commit authored "Assistant", so the session is one
diff to review and one click to revert.

The endpoint is off by default. This page is the setup guide for the person
who runs the instance. A shorter overview is at
[aldine.dev/latex-mcp](https://aldine.dev/latex-mcp/).

## Enable it

| Variable | What it does |
|---|---|
| `ALDINE_MCP=1` | Serves `POST /mcp`. Unset: the route does not exist and the MCP SDK is never loaded. |
| `ALDINE_PUBLIC_URL` | The public URL of the instance — origin plus the path prefix when Aldine is served under one (`https://aldine.example.com` or `https://server/internal/aldine`). The Connect flow names it as the OAuth issuer, the PDF links Claude hands out are absolute against it, and the in-chat PDF viewer is allowed to fetch from exactly that origin. Set it for anything beyond a local experiment; behind a proxy it is the only trustworthy value. |
| `ALDINE_MCP_SYNC=1` | Optional, off by default. Adds `sync_status`, `push` and `pull`: Claude can then move work between a project and the git repository it is linked to — in the projects whose owner allows it (Project settings → **Let assistants push and pull**, off for every project until then). Linking stays browser-only, so a push only ever reaches the repository the owner chose; but a token — leaked, or steered by an instruction hidden in a document — can then publish work in progress to it. Leave it off on an instance whose token is public (the demo). |
| `ALDINE_MCP_TYPING_GRACE_MS` | Optional, default `8000`. How long after a person's last keystroke an agent edit at or next to where they typed is held off (`user_editing`). `0` turns the guard off. |
| `ALDINE_SIGNING_SECRET` | Optional. Signs the 15-minute PDF links. Unset, a random secret is generated once into `META_DIR/output-signing-secret` (mode 0600) and reused across restarts. Set it (at least 32 characters, `openssl rand -base64 32`; shorter values refuse to boot) when several app nodes do not share `META_DIR`, or to invalidate every outstanding link at once by rotating it. |
| `ALDINE_ATTESTATION_SECRET` | Optional. Keys the attestation trailer that makes a mark, a dismissal, a sign-off or a "Verified by hand" count ([PRESUBMISSION.md](PRESUBMISSION.md#what-makes-a-mark-or-a-sign-off-count)). Unset, a random key is generated once into `META_DIR/attestation-secret` (mode 0600). It is separate from `ALDINE_SIGNING_SECRET`, so rotating that one leaves every mark counting. Several app nodes must share `META_DIR` or set this to the same value (at least 32 characters); changing or losing it makes every existing mark stop counting, and the panel says the key changed. |

Then choose how Claude authenticates. There is exactly one credential path
per deployment mode, and neither can be left empty:

- **`AUTH_ENABLED=1` (multi-user).** Claude connects with the **Connect**
  button (OAuth 2.1: Aldine is its own authorization server). No token is
  copied anywhere; the signed-in user picks which projects Claude may touch on
  a consent page. For scripts and clients without a Connect button, each user
  can mint a personal access token under **your name (opens Account) →
  Agent access → Access tokens for scripts** (name, optional project scope,
  optional expiry; shown once). Tokens start with `aldn_` and go in
  `Authorization: Bearer …` or in an `X-Aldine-Token` header. The card also
  says when the connector is off on this server, and when its address is one
  claude.ai cannot reach (plain http, localhost, a private network) — Claude
  Code still can, and the card then shows the `claude mcp add` command with
  a copy button.
- **Auth off (single-tenant).** Set `ALDINE_MCP_TOKEN` to a long random
  string and send it the same way (`Authorization: Bearer <token>` or
  `X-Aldine-Token: <token>`). Calls run as the instance operator and reach
  every project. The Connect button cannot work here: with auth off there is
  no account to consent as, so the OAuth routes and discovery documents are
  404.

`ALDINE_MCP=1` with neither `AUTH_ENABLED` nor `ALDINE_MCP_TOKEN` answers 401
to everything and prints a setup hint at boot. In `deploy/docker-compose.full.yml`
the three variables pass through from `.env`; the minimal
`docker-compose.yml` passes on `AUTH_ENABLED` only, so add the others under
`environment:` (or switch to the full file) before enabling.

### The shortest local setup

A fresh clone, Docker, auth off, Claude Code on the same machine. Put a
`.env` at the root of the checkout (compose reads it on every call) with three
lines and nothing else:

```dotenv
ALDINE_MCP=1
ALDINE_MCP_TOKEN=<openssl rand -hex 32>
# the origin you will type into the connector; the PDF links are absolute against it
ALDINE_PUBLIC_URL=http://localhost:8080
# ALDINE_PORT=8081   # only if 8080 is taken; then use 8081 in ALDINE_PUBLIC_URL and in every URL below
```

then `docker compose --project-directory . -f deploy/docker-compose.full.yml up -d --build`. The first
build installs TeX Live into the compiler image and takes 20–60 minutes
(the `tlmgr install` step is most of it; the app image takes about ten minutes);
every later start takes seconds. The instance is ready when
`curl localhost:8080/api/health` answers `{"ok":true,"name":"aldine"}`, and
`docker compose --project-directory . -f deploy/docker-compose.full.yml logs app | grep 'MCP connector'`
prints the connector URL and which credential it takes:

```
[aldine] MCP connector at http://localhost:8080/mcp — credentials: static token (ALDINE_MCP_TOKEN); PDF viewer: built
```

Continue with "Check it" (the two `curl`s, against `http://localhost:8080`)
and "Connect from Claude Code" below; the whole loop from `claude mcp add`
to a typeset PDF fits in a minute once the containers are up. Compose
interpolates `${VAR:-}` from your shell before it reads `.env`, so a variable
exported in the shell (a developer's `SENTRY_DSN`, say) reaches the
container even when `.env` does not mention it.

## Check it

Two requests from any machine tell you the endpoint is up and reachable the
way Claude will reach it, before you open a connector dialog:

```bash
curl -si -X POST https://<host>/mcp -H 'content-type: application/json' -d '{}'
```

expects `HTTP/1.1 401` with the body `{"error":"A valid access token is required"}`.
With auth on the response also carries
`WWW-Authenticate: Bearer resource_metadata="https://<host>/.well-known/oauth-protected-resource/mcp", scope="…"`;
with auth off there is no such header. A 404, or HTML, means `ALDINE_MCP` is
unset, the path is wrong, or the proxy does not forward `/mcp`.

```bash
curl -s https://<host>/.well-known/oauth-protected-resource/mcp
```

expects (auth on) a JSON document whose `authorization_servers` entry is
exactly `ALDINE_PUBLIC_URL`; anything else there is what Claude will be sent
to and will fail against. With auth off this is a JSON 404, which is right —
skip the Connect button and use the static-token path below.

## Connect from claude.ai

1. In Claude: **Customize → Connectors → Add → Add custom connector**
   ([Anthropic's guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
   as of October 2026; on Team and Enterprise plans an owner adds it under
   Organization settings first). Name it,
   paste the connector URL `https://<host>/mcp` (**Connect Claude or
   ChatGPT** in Aldine shows and copies it, with the steps for your server: in the
   command palette, in Project settings, and at the foot of the project
   list; with auth on, the Agent access card shows it too. It is
   `ALDINE_PUBLIC_URL` plus `/mcp`, and the boot log prints it as "MCP
   connector at …"), leave authentication at its default.
2. Click **Connect**. Aldine opens `/oauth/authorize`; sign in if you are not
   (the sign-in form appears in place, SSO included, and comes back to the
   consent page).
3. The consent card names the client and its host and asks for the scope:
   **All projects, now and later** or **Only these projects** with a
   checklist. **Allow** finishes the connection; **Deny** leaves nothing
   behind.

That is the whole setup. The connection appears under **Connections** on the
Agent access card with the client's name, its project scope and a "via
Connect" badge; **Revoke**
there ends it (and its refresh token) at the next call. Under the hood the
access token rotates daily and the connection renews itself as long as it
is used, lapsing after 30 days unused — the card shows the connection's
creation and last use, not the rotations; you only see the consent page again after a revoke or a
reconnect. Writes prompt for approval in Claude unless you allow
the tool; the read-only tools are marked as such so Claude can allow them
without asking.

### With a static token (auth off)

Without `AUTH_ENABLED` there is no Connect flow, but claude.ai's connector
dialog can send a fixed header with every call. In **Add custom connector**,
find the Request headers section and add
`X-Aldine-Token: <ALDINE_MCP_TOKEN>`; leave the OAuth fields empty and save
without clicking Connect. claude.ai keeps `Authorization` for its own OAuth
bearer, which is why the header has its own name. This path skips the consent
page: the calls run as the instance operator and reach every project. The
same header works on an `AUTH_ENABLED` instance with an `aldn_` token, for a
client without a Connect button.

### Try it on the demo

The public demo at [demo.aldine.dev](https://demo.aldine.dev) runs the Agent
API with auth off and a token that is public on purpose, so you can watch the
loop before you set up anything of your own:

| Setting | Value |
|---|---|
| Connector URL | `https://demo.aldine.dev/mcp` |
| Header | `X-Aldine-Token: aldine-demo` |

Publishing the token exposes nothing new: the demo is already writable by
anyone with a browser and holds nothing. The no-authless rule under
[Security](#security) is about instances that hold real work, and it still
applies to the demo box — the token is required, it is merely known.

In claude.ai (Claude Desktop and Cowork alike) follow
["With a static token"](#with-a-static-token-auth-off) above: add the custom
connector with that URL, put the header under Request headers,
and save without clicking Connect — the demo has no accounts, so there is
nothing for Connect to sign you in to. In Claude Code:

```bash
claude mcp add --transport http aldine-demo https://demo.aldine.dev/mcp \
  --header "X-Aldine-Token: aldine-demo"
```

Then ask Claude to list the projects, create one and typeset it. The PDF
renders inside the chat because the demo's origin is public
(`ALDINE_PUBLIC_URL=https://demo.aldine.dev`), which is the one thing a
private instance cannot show you.

What a shared sandbox means:

- **Every project is world-writable, bar the showcase paper.** The token has
  no scope, so it reaches every project on the box, and so does everyone
  else's; the one exception is a showcase paper the operator has marked
  read-only, where Claude is told "That project is read-only". Put nothing
  there you would mind losing or having read.
- **It is wiped nightly at 04:00 UTC.** Projects, files, git history and the
  secret behind the PDF links all go; the token stays. A project that
  vanished overnight was not deleted by anyone.
- **Typesets are capped per address.** Every visitor gets 6 typesets per
  minute (`ALDINE_COMPILE_PER_MIN=6`) and one running agent typeset at a
  time, keyed by client address whether the call comes from a browser or
  through the connector, so one busy chat cannot spend everyone's budget.
  "Typeset budget reached for this minute — try again shortly" and "An agent
  typeset is already running for this account — wait for it to finish" mean
  your own budget is used up, not that your setup is wrong. The per-token
  half of the `/mcp` rate limit (60 burst, 1/s) is shared, since everyone
  presents the same token; the per-address half is not.

The checks from ["Check it"](#check-it) apply unchanged: the unauthenticated
`POST https://demo.aldine.dev/mcp` answers `401` with
`{"error":"A valid access token is required"}` and no `WWW-Authenticate`
header, and the discovery document is a JSON 404 — both right for auth off.
With the token, a `ping` proves the whole path from any machine:

```bash
curl -s -X POST https://demo.aldine.dev/mcp \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -H 'X-Aldine-Token: aldine-demo' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"ping","arguments":{}}}'
```

expects a `data:` line whose result text is
`{"ok":true,"server":"aldine","user":null}` (`user` is null because a static
token belongs to no account). Without the `accept` header the same request
is a `406` naming the two media types, not a `401`: the token was accepted.

## Connect from Claude Code

```bash
claude mcp add --transport http aldine https://<host>/mcp
claude mcp login aldine        # or type /mcp in a session and pick Aldine
```

The consent page carries a warning that the client redirects only to your own
computer (Claude Code's OAuth client is loopback-only); that is expected when
you started the login yourself. With a static token instead of Connect:

```bash
claude mcp add --transport http aldine https://<host>/mcp \
  --header "X-Aldine-Token: <aldn_… or ALDINE_MCP_TOKEN>"
```

`--header "Authorization: Bearer <token>"` works the same for Claude Code;
`X-Aldine-Token` is the form that also works in claude.ai's connector
dialog, which reserves `Authorization` for its own OAuth bearer. Either way,
`claude mcp get aldine` should say **Connected** (it reports "ConnectionRefused"
while the instance is still starting), and the first thing to ask Claude for
is `ping` or the project list — the write tools take project *ids*, which
`list_projects` returns, and on a new instance that list is empty until
`create_project` makes one.

### Claude Code plugin

The repository is also a plugin marketplace. The plugin configures the same
connector and adds three skills — `latex-fix-build` (the compile, read,
edit, recompile loop with a three-attempt limit), `latex-draft-section` (a
section in its own file, wired in as one commit) and `latex-bibliography`
(`references_add`, duplicate check, biber vs bibtex):

```bash
export ALDINE_URL=https://<host>          # no trailing slash; the instance runs ALDINE_MCP=1
export ALDINE_TOKEN=<credential>          # optional: ALDINE_MCP_TOKEN (auth off) or an aldn_ PAT when you cannot use Connect; unset to sign in via /mcp
```

```
/plugin marketplace add trahloff/Aldine
/plugin install aldine@aldine
```

With `ALDINE_TOKEN` unset the server sees no credential and answers with the
OAuth challenge, so `/mcp` → **aldine** runs the Connect flow as above. From
a checkout, `claude --plugin-dir ./.claude-plugin/aldine` loads the plugin for
one session; `.claude-plugin/aldine/README.md` has the per-skill usage and
troubleshooting.

### Private instances

Claude Code runs on your machine, so an Aldine on `localhost` or your LAN is
reachable from it over plain HTTP; the commands above work unchanged with
`http://localhost:8080/mcp`. The PDF link in the text result then opens in
your browser; the inline viewer needs `ALDINE_PUBLIC_URL` to name an origin
the viewer's sandbox can reach.

For an instance whose server is not running, or a checkout you operate by
hand, the same tools speak stdio. From the repository root, after
`npm install`:

```bash
claude mcp add --transport stdio aldine \
  --env DATA_DIR=/path/to/.data --env META_DIR=/path/to/.secrets \
  --env COMPILER_URL=http://localhost:4020 --env ALDINE_PUBLIC_URL=http://localhost:3000 \
  -- npx tsx apps/server/src/mcp/stdio.ts
```

Inside the published image the compiled file is `dist/mcp/stdio.js` in the
container's working directory (`docker compose exec -T -u aldine app
node dist/mcp/stdio.js`). Notes on the stdio transport:

- It does not need `ALDINE_MCP=1`; it is a separate process that opens the
  data directory itself, so `DATA_DIR`, `META_DIR` and `COMPILER_URL` must be
  the same values the server uses.
- It runs as the local operator. When `ALDINE_MCP_TOKEN` is set the launcher
  must still present it (`--token <t>` after the script path, or
  `ALDINE_MCP_CLIENT_TOKEN` in the environment), so a wrapper cannot bypass a
  configured secret. On an `AUTH_ENABLED` instance the operator has no
  account, and only projects without an owner are visible to it; use the HTTP
  transport with a token there. A project it creates there has no owner
  either, so nobody can turn on **Let assistants accept suggestions** for it
  until someone claims it, and a claimed project is no longer visible to
  stdio: in such a project, a person accepts.
- Without `ALDINE_PUBLIC_URL` the PDF and deep links are root-relative and the
  inline viewer is not offered; the text result still carries the links.

## Claude Desktop and Cowork

Both use the same custom connectors as claude.ai (Customize → Connectors), so
the claude.ai steps apply; the PDF viewer renders in both. Like claude.ai,
they call your server from Anthropic's cloud, not from the desktop machine,
so a private instance is not reachable this way even though the app runs
next to it. Claude Desktop can also launch a local stdio server from its own
configuration file, using the command from the previous section.

## Connect from ChatGPT

ChatGPT uses the same connector URL and the same Connect flow as claude.ai.
Following OpenAI's guide
([Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server),
as of November 2026):

1. In ChatGPT on the web, open **Plugins**, select **+**, then **Add custom
   MCP server**.
2. Name it, and enter `https://<host>/mcp` as the server URL (**Connect
   Claude or ChatGPT → ChatGPT** in Aldine shows and copies it).
3. Choose **OAuth** for authentication, accept the risk warning and select
   **Create as a plugin**. Install it; Aldine's sign-in and consent page
   appear as for Claude.

Which plans and workspaces may add custom MCP servers, and whether write
tools are allowed there, is OpenAI's to decide and has changed more than
once; check
[OpenAI's help article](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt)
for your plan. Writes ask for confirmation in ChatGPT unless a tool is
marked read-only, which Aldine's read tools are.

ChatGPT [authenticates only with OAuth](https://developers.openai.com/apps-sdk/build/auth)
and cannot send custom API keys, so the static `X-Aldine-Token` path (auth
off) does not work for it: turn on `AUTH_ENABLED` to connect ChatGPT. It
calls from OpenAI's cloud, so the instance must be reachable over public
HTTPS (see [Reachability](#reachability)). With
`ALDINE_OAUTH_REGISTRATION=closed` ChatGPT cannot register itself; OpenAI
documents predefined OAuth clients but not the callback URL to register
for one, so that combination is untested.

## Only clients you registered

By default any OAuth client can introduce itself: through dynamic client
registration (`POST /oauth/register`, RFC 7591) or by presenting a Client ID
Metadata Document URL, which Aldine then fetches. That is what lets the
Connect button work with no setup. On a server many people share, such as a
university's, you may want to approve each client instead. Set

```dotenv
ALDINE_OAUTH_REGISTRATION=closed
```

and restart. Then:

- `POST /oauth/register` answers `403` with
  `{"error":"access_denied","error_description":"Client registration is closed on this server. …"}`.
- The discovery document (`/.well-known/oauth-authorization-server`) leaves
  out `registration_endpoint` and reports
  `client_id_metadata_document_supported: false`.
- A `client_id` that is a URL is refused on the consent page ("This server
  accepts only apps its administrator registered") before anything is
  fetched. Aldine makes no outbound request for client metadata.
- Clients registered before the switch, and connections already granted,
  keep working. Users revoke a connection on their Agent access card.

Register each client you allow from the server, with the same environment
as the server (it writes to the same datastore):

```bash
# from a checkout
npm run oauth:add-client -w apps/server -- --name Claude \
  --redirect-uri https://claude.ai/api/mcp/auth_callback \
  --redirect-uri https://claude.com/api/mcp/auth_callback \
  --redirect-uri http://localhost/callback
# in the published image
docker compose exec -u aldine app node dist/cli/oauth-add-client.js --name Claude \
  --redirect-uri https://claude.ai/api/mcp/auth_callback \
  --redirect-uri https://claude.com/api/mcp/auth_callback \
  --redirect-uri http://localhost/callback
```

It prints the `client_id` (`aldc_…`; `--json` prints the whole registration).
A loopback redirect such as `http://localhost/callback` matches any port, so
one registration also serves Claude Code. Hand the ID to your users:

- **claude.ai, Claude Desktop, Cowork:** Add custom connector → Advanced
  settings → OAuth Client ID. Leave the client secret empty.
- **Claude Code:** `claude mcp add --transport http --client-id <aldc_…>
  --callback-port 8080 aldine https://<host>/mcp`, then `claude mcp login aldine`.

With `ALDINE_DATASTORE=json`, stop the server before adding a client and
start it again afterwards; the SQLite and Postgres stores take the write
while the server runs.

### Seeing and removing clients

The admin page (`/admin`, for the accounts in `ALDINE_ADMIN_EMAILS`) has an
**Assistant clients** section. It lists every client registered on the
server and every client someone is connected through, whichever way it
registered: its name, the hosts it sends people back to, when it was
registered and last used, and how many connections are live over all
accounts. It does not show whose connections they are; each person sees
their own on their Agent access card.

**Remove** ends every connection made through that client, for all accounts
at once, and deletes its registration. The assistant loses access at its
next request. Access tokens people made by hand are not affected. With
registration open, the client can register again and people can connect
again; with `ALDINE_OAUTH_REGISTRATION=closed` it stays out until you add it
again with `oauth:add-client`. The server log names the administrator, the
client and the number of connections ended.

## What the tools do

| Tool | What it does | Changes |
|---|---|---|
| `ping` | Confirms the connector is reachable and who the token belongs to. | read-only |
| `list_projects` | Projects the credential can reach, with branches, root file and engine, and `canEdit`: false where the owner shares the project as "Can review" or "Can view", whose write tools are refused. Without a scope it lists the projects the user owns or was invited to, and those shared through a link once the user opened them in Aldine (as the home page does), so an open link does not put its project on every user's list; a scoped token lists each of its projects the user can still open. | read-only |
| `project_structure` | File tree of a branch (`binary` is by extension; `read_file` decides text by content) plus `memory` (the project memory files it has, below) and `contentVersion` for conflict-safe writes (Versions and conflicts, below). | read-only |
| `changes_since` | What others changed on a branch since a commit (`since?`, `path?`): people, other assistants, pulls from the git host, with patches; bounded (What others changed, below). | read-only |
| `read_file` | A text file as the editor shows it now (open documents are flushed first), windowable by line (`from_line`/`to_line`, echoed back; a window past the end or running backwards is an error). Text is decided by content, not extension. Returns `contentVersion` and `fileVersion`. | read-only |
| `edit_file` | Replaces exact quoted text (`path`, `edits[]` of `{quote, replacement, occurrence?}`, `base_version?`, `message?`); merges with live typing as a CRDT edit. A drifted quote applies nothing and returns candidate lines (`stale_anchor`); a quote that matches several places returns them with the `occurrence` that picks each (`ambiguous_anchor`); an edit at text someone is typing right now applies nothing and names them, with `retry_after_ms` (`user_editing`; `force: true` overrides it when the user asked for that edit). | destructive |
| `write_file` | Creates or replaces a whole file (`path`, `content`, `base_version?`, `message?`); refuses with `version_conflict` when that file changed after the given base version (a change to another file does not conflict). In a document someone has open only the lines that differ are replaced, so their cursor stays where it was. Folders come into being with the first file written inside them; the first `.tex` written into a project with no main document becomes it (`newRoot`). | destructive |
| `batch_write` | A multi-file change (`files[]` of `{path, content \| edits, base_version?}`, `message`) as one named commit; all-or-nothing. An `edits` entry on a document someone has open lands per span like `edit_file`, and is refused like it where someone is typing (`user_editing`, whose `blocked` names every held-up entry); only a `content` entry replaces the file. | destructive |
| `compile` | Typesets with latexmk: errors before warnings (file, line, message, the source line as `context`, the tool behind a warning as `source`; every engine row names a file, a biber row names the `.bib` and its line; `errorsTotal` and `warningsTotal` count them; the error TeX gave up at carries `stopped`), on failure 4 KB of the log around the first error, page count, a signed PDF link, a deep link into the editor; a missing package or a character pdflatex cannot typeset is reported as a `hint`. A project with no `.tex` file is told so. `clean: true` deletes the generated build files first and typesets from nothing. `root_file` typesets another document of the project (a response letter, a supplement) instead of the main one, after the documents in its folder it names in `\externaldocument`. | additive |
| `get_pdf_url` | A fresh signed link to the last typeset PDF without recompiling, whoever typeset it; it does not contain edits made since, so Claude is told to `compile` when it has written since its last run. `root_file` names a document other than the main one. `pdfStale: true` means that the last typeset made no PDF, so this one is of an earlier run, or that a document it reads page and line numbers from was typeset with other numbers since. | read-only |
| `export_submission` | The branch's source as a journal or arXiv wants it, as a signed link to a ZIP: a copy is typeset to find the files the PDF reads, only those go in (plus the generated `.bbl`), with comments, `\iffalse` blocks, comment environments, `\todo`-style notes, text the PDF does not show, text after `\end{document}` and picture metadata removed (`shrinkImages: true` also scales PNG pictures down to 2000 pixels). `flat: true` puts every file at the top level and rewrites the paths, for systems that cannot read folders (Editorial Manager; arXiv does not need it): the answer's `flat.made` is `true` only when that copy typesets to the same PDF, with the new names in `flat.renamed`; otherwise the ZIP keeps its folders and `flat.reason` says why and `flat.places` (file, line, command, path) lists the paths a macro builds, or, without any, `flat.mentions` other places that name a file by its folder. `files` and `bbl` name files as in the ZIP, all other lists as in the project. The cleaned copy is typeset again and refused when that fails; the answer lists the files kept, left out, left uncleaned and not looked at because of their size (`tooLarge`), any note command that is still in the ZIP by file and line (`notesLeft`), text taken out because the PDF is byte for byte the same without it (`unprinted`; up to five more typesets look for it, up to twelve when the paper asks which TeX engine typesets it: then every engine that can typeset it must give the same PDF), text behind a switch or a command that the PDF may not show but that could not be proven, or that loads, defines or sets something, and stays in; nothing but names when the paper is also written for HTML or DVI output (`maybeUnprinted`; it cannot be promised that every hidden text is found), and both page counts. Waits up to 100 seconds, then answers `state: "running"`: the same call again waits for the same export. The project is not changed. | additive |
| `commit` | Commits any agent work still waiting on the branch (a write whose own commit git refused), as one named commit (`message`) under Claude's name; everything else pending stays for the anonymous autosave. Every write commits on its own as it lands, so the normal answer is `committed:false` with the current head and Claude's latest commits on the branch (`recentClaudeCommits`), not an error. | additive |
| `references_add` | Resolves a DOI, arXiv or OpenAlex id (`query`) to BibTeX — one key rule (`surname2021`) and layout whatever the upstream, made typesettable under pdflatex and biber — and appends it to the project's `.bib` (`bibFile?`, created with its folders when missing — `created:true`); a `note` says when no `.tex` on the branch loads that file. An id the upstream does not know (404 or 410) is "No reference found"; any other error answer, a 5xx or a rate limit, is a lookup failure. | additive |
| `list_citations` | Citation keys in the project's `.bib` files, with title, author, year. | read-only |
| `check_references` | Experimental. The last reference check a person ran on the branch ([REFERENCE_CHECK.md](REFERENCE_CHECK.md)): the flagged entries with the record found and how, missing keys, duplicates, uncited entries, when it ran; `result: null` before the first run. It never starts a check or a lookup, so an assistant cannot send the bibliography anywhere. | read-only |
| `list_labels` | `\label` targets across the project's `.tex` files. | read-only |
| `wordcount` | Words in the root file and its `\input`/`\include` graph, without keys, file names and drawings (TikZ); an error, not 0, while the project has no main document. | read-only |
| `list_comments` | The review threads of a branch (open ones unless `include_resolved`; `path` narrows to a file): id, path, line, the quoted text, author, body, an optional `suggestion`, resolved, an `assignee` name when the thread has one, replies. `line` is `null` when the commented text has no place in the file any more; `place` then says why: `text_changed`, or `ambiguous` when several places fit alike. `place: changed` beside a line: words of the text were changed since the comment was made; `quote` is the text then, `text_now` the text now. `original_quote` is the text a comment was first made on, when a person attached it to other words since; its suggestion was written for that text, cannot be accepted, and is given as `suggestion_for_original_quote` instead of `suggestion`. `place: uncertain` beside a line marks a comment from before 1.29 whose text has moved. `tracked_change` (`insert`, `delete` or `replace`) marks a change [moved from Overleaf](OVERLEAF_MOVE.md) that is in the text already; its `suggestion` is what undoing it puts there, and `undone` says that somebody did. | read-only |
| `add_comment` | A review comment anchored by `quote`/`occurrence` (the `edit_file` rules and errors), with an optional `suggestion` people accept with one click and optional `mentions` (names; the text must carry each `@Name`); signed "Claude (for <person>)". Needs edit or review access. | additive |
| `ask_decision` | Asks the project's people for a decision ([below](#decisions)): a question, why it matters, two to four options with their consequence, optionally a recommendation, what waits on it, and the passage (`path` and `quote`). | additive |
| `reply_comment` | A reply on a thread (`comment_id`), under the same name. | additive |
| `resolve_comment` | Resolves a thread, or reopens it with `resolved: false`. | additive |
| `assign_comment` | Assigns a thread to one person who can open the project, by the name Aldine shows (`"me"` for you), or clears it with `to: null`. The new assignee gets the usual assignment email. | additive |
| `edit_comment` | Rewrites a thread's body or suggestion (`suggestion: null` drops it), or with `reply_index` one reply, when you or Claude for you wrote it. Shows as edited. | destructive |
| `delete_comment` | Deletes a thread with its replies. Owner and edit collaborators: any thread; anyone else: their own (or Claude's for them). | destructive |
| `accept_suggestion` | Applies a thread's suggestion to its file as the Accept button does, commits it as Claude, and resolves the thread. Needs edit access. Changes the text the suggestion was made on or nothing: `stale_anchor` when that text has changed or the comment was attached to other words since, `ambiguous_anchor` when its place cannot be told for certain (neither carries candidates); a resolved thread is refused; `user_editing` as on `edit_file`. Answers `person_accepts` and changes nothing where the owner leaves accepting to people, as every new project starts ([below](#who-accepts-suggestions)). On a thread with `tracked_change` it keeps the change and only resolves the thread (`kept`); with `undo: true` it takes the change back out of the text (`undone`). | destructive |
| `list_people` | The names of the people who can open the project: whom `mentions` and `assign_comment` can name. | read-only |
| `sync_status` | Only with `ALDINE_MCP_SYNC=1`. The linked repository, how main stands against it (`ahead`, `behind`), `agentSyncAllowed` (the owner's switch), whether new commits come in by themselves (`autopull`) and why they do not right now (`autopullPaused`: `since`, `reason`); fetches. | read-only |
| `push` | Only with `ALDINE_MCP_SYNC=1`, in a project whose owner turned on **Let assistants push and pull**. Pushes main to the linked repository through the same token choice as the Sync menu (the project's, the person's, the linker's while they are still a member, the service token), only for people who may edit the project. People's unsaved typing is committed first as their own autosave, never as Claude. A refused push is relayed, not retried. | additive |
| `pull` | Only with `ALDINE_MCP_SYNC=1` and the owner's switch, like `push`. Merges the repository's new commits into main and every open editor; a conflict changes nothing and answers `merge_conflict` with the files, for the person to resolve in Aldine. | destructive |
| `trash_project` | Moves a project to the workspace trash, where its owner restores it for `ALDINE_TRASH_DAYS` (30 by default); the tool never purges. A GitLab repository Aldine provisioned for the project is deleted with it (`remoteError` in the result when that failed), and a restore provisions a new one. Accepts only projects made with `create_project` (`agentCreated:true` in `list_projects`) and only for their owner — a person's project is refused and Claude is told to ask them to delete it in Aldine. Its description tells Claude to use it only when asked. | destructive |
| `create_project` | A new project, blank or from a template — a folder template (`article`, `beamer`, `report`, `iac-paper`) or a venue (`venue:<id>`: a publisher class installed in the compiler image, or a kit downloaded from the publisher when the project is created; an unknown id is refused with the full list). Returns the id, the seeded `files` and `contentVersion` for the first write. Refused for a project-scoped credential. | additive |

"Changes" is what each tool declares in its MCP annotations, beside a
title: `readOnlyHint` for the read-only tools; `destructiveHint` true for
the ones that overwrite or remove what is there, false for the additive
ones. `openWorldHint` is true only for `references_add` (doi.org, arXiv,
OpenAlex), `create_project` (a venue kit's download), `trash_project`
(a provisioned GitLab repository) and the sync tools (the linked repository). Clients use these to decide which calls
to confirm with the user first.

Every tool that works inside a project takes `project` (optional for a
single-project token) and `branch` (default `main`) — `ping`, `list_projects`
and `create_project` take neither, and `trash_project` takes a required
`project` and no `branch`. Every structured result — the error
bodies `version_conflict`, `stale_anchor`, `ambiguous_anchor` and `user_editing` included —
echoes `branch` and `head` (after a write, the commit that write made), and
a file tool's result names its `path`; a plain refusal is one sentence of text. The exact argument names live in the
tool schema, which Claude reads; for a script author the schema is the
contract; `apps/e2e/tests/15-mcp.spec.ts` shows the transport (the MCP SDK's
`StreamableHTTPClientTransport` with the token in `requestInit.headers`)
and `apps/server/test/mcp.test.mjs` the `listTools()` call that reads the
schemas. A first session that touches every
step is `ping` → `list_projects` → `create_project` → `read_file` →
`edit_file` (a `quote` is at least 8 characters and must match one place;
pass the read's `contentVersion` as `base_version`) → `compile` →
`get_pdf_url` → `commit`, which on a clean run reports `committed:false`
because each write already committed itself. Every tool goes
through the same access, protected-project, trash and hidden-path checks as
the REST API; a project-scoped token is refused outside its scope and
`list_projects` shows only the scope. No tool purges, shares, links a git
remote or manages tokens, and none pushes to or pulls from one unless the
instance sets `ALDINE_MCP_SYNC=1`; the one trash tool reaches only what the
agent created, and only as far as the workspace trash.

### Who accepts suggestions

An assistant proposes and a person accepts: that is how every new project
starts, whether blank, from a template, a ZIP or a git repository, a copy, or
made with `create_project`. `accept_suggestion` stays in the tool list and
answers there with a tool error, `{"error":"person_accepts","reason":…}`:
nothing was changed, the suggestion waits in the Comments panel, and the
assistant is told to leave the thread open and not to make the same change
another way. The same access
token gets a 403 with `code: "person_accepts"` from the REST accept route.

The owner changes it in Project settings → **Let assistants accept
suggestions**, signed in; no tool, no `create_project` parameter and no access
token can. Without accounts (`AUTH_ENABLED` off) the REST API asks nobody who
they are, so there anything that reaches it can change the setting, as it can
everything else.

The switch shows on an instance with accounts or with the connector
(`ALDINE_MCP=1`). With neither, only the stdio transport can meet the rule,
and its operator changes the setting with a call to the server:

```bash
curl -X PATCH http://localhost:3000/api/projects/<id> \
  -H 'content-type: application/json' -d '{"agentAccept": true}'
```

- **Projects from before the setting** have no stored value, and assistants
  accept there as they always did until the owner switches it off. The same
  goes for a project created while you ran an older release again.
- **A copy** starts with it off, whatever the original says: whoever copies a
  project owns the copy, and the permission was the other owner's to give.
- **An older release** ignores the stored value, so after a downgrade
  assistants can accept everywhere; the value is kept and counts again after
  the next upgrade. A restored backup brings back the setting it was made with.

This is not a security boundary. An assistant with edit access can still
write the same words into the file with `edit_file`, `write_file` or
`batch_write` and close the thread with `resolve_comment`, which together do
what accepting does. The refusal tells it not to, and nothing on the server
stops it. What the setting does is take away the one-step accept and say
plainly that the decision is a person's. To keep an assistant
from changing the text at all, connect it as someone who "Can review".

### Versions and conflicts

Writes are guarded by three numbers, all per branch and all issued by the
server process that answers:

- `contentVersion` — the branch's change counter. It goes up whenever any
  file on the branch changes on disk (a keystroke that lands, a write tool,
  a git rewrite). `project_structure`, `read_file`, `create_project` and
  every write return it.
- `fileVersion` — the `contentVersion` at which *this* file last changed.
  `read_file` and the write results return it for the file they touched.
- `base_version` — what a write passes back: optional on `edit_file` and
  `write_file`, per entry on `batch_write`. Send the `contentVersion` (or
  `fileVersion`) from the read of that file, or `contentVersion` from
  `project_structure` or `create_project` for a file that does not exist
  yet. Omitted, the write is not checked and lands over whatever is there.

A write is accepted when `fileVersion ≤ base_version ≤ contentVersion`: the
file has not changed since the version the caller saw, and that version came
from this server. It is refused, with nothing written, as
`{error:"version_conflict", reason, currentVersion, fileVersion}` when

- the file changed after `base_version` (a change to another file on the
  branch does not count, so two tools editing two files in parallel never
  conflict), or
- `base_version` is newer than the branch's `contentVersion` — it was issued
  by another server process (a restart, or another node behind the load
  balancer), so the server cannot tell what it saw.

`reason` says which. The fix is the same for both: re-read the file and use
the `contentVersion` that read returns. A git-level rewrite of the branch
(revert, merge, switching the tracked branch) counts as a change to every
file; a pull, by hand or by autopull, only to the files it changed. With
autopull on, a pull can come at any time, also while nobody has the project
open: then up to about 20 minutes after the push, or longer in a project
nobody has touched for a week (`AUTOPULL_CLOSED_MS`). In
`batch_write` a conflict on any entry refuses the whole batch.

Quote-anchored edits have two errors of their own, also with nothing applied:
`stale_anchor` (the quote is not in the file; `candidates` show the region
around the nearest match — re-read, re-anchor, retry) and `ambiguous_anchor`
(the quote matches several places; each candidate carries the `occurrence`
that picks it — resend with it, no re-read needed). A third keeps Claude out
of the sentence someone is typing: `user_editing`. Only what an edit changes
counts (the quote less the start and end its replacement keeps), and per
person only activity, never a resting cursor: someone who changed the text in
the last `ALDINE_MCP_TYPING_GRACE_MS` (default 8000) and whose caret or
selection is at the change or within 40 characters of it on its line, or
someone who just selected text overlapping the change. The server times both
itself (document updates by the client that sent them, cursor moves by
awareness), so no client has to report anything. `edit_index` names the first
held-up edit, `editors` its people, `blocked` every held-up edit (with `path`
in `batch_write`), and `retry_after_ms` when their pause will be long enough;
nothing is applied. Claude is told to edit other parts first or retry after
that, at most twice, then ask the user whether to hold off. `force: true`
applies the edit anyway — through the same merge, so nobody's typing is lost —
and is meant only for an edit the user asked for in their current request; the
result's `overrode` names who was typing, and the commit message says so. The
people an edit waits on see a notice in their editor ("Claude wants to edit
this paragraph"); **Allow now** lets the agent into that paragraph for a
minute, however recently they typed. The announcement rides on the agent's
awareness state as `agentWait` (`id`, the changed ranges as Yjs relative
positions, the client IDs it waits on, `until`); the allow is the person's own
awareness field `agentAllow: {id}`. It lapses after 60 s or when an agent edit
lands in the file. A
person whose editor shows another file has no cursor in this one. Error results carry the
same `path`, `branch`, `head` and `contentVersion` as a success.

## Project memory

A project can keep four Markdown files at its root that assistants read
first and extend as they work: `FINDINGS.md`, `DECISIONS.md`, `TASKS.md`
and `RESULTS.md`. The server's `instructions` (sent at initialize) describe
the convention, and `project_structure` answers `memory`, the files the
project has, in that order. The "Article with project memory" template
seeds them. Details: [PROJECT_MEMORY.md](PROJECT_MEMORY.md).

## Decisions

Some questions an assistant should not answer itself: what the paper claims,
which of two defensible analyses it reports, what to cut. `ask_decision` puts
such a question to the project's people. It is a review comment, on a passage
or on the project as a whole, and appears at the top of the Comments panel
and on Home, the ones with more waiting on them first.

- **Who decides.** A person signed in to Aldine with edit access, in the
  browser. People who can comment, guests included, can read and reply; people
  who can view read. No tool and no access token decides. On an instance
  without accounts anyone who can open it can, under the name they typed.
- **What an assistant may do.** Ask, reply, and withdraw a question asked for
  the same person while it is open (`resolve_comment` or `delete_comment`).
  It cannot answer, close, reopen or rewrite any other, and cannot touch one
  that is decided.
- **Branches.** A decision is the project's, whatever branch it was asked on:
  every branch lists it, with `decision.branch`, before and after a merge. When
  that branch is deleted, it stays with the project on `main`.
- **Limits.** At most five open per person's assistants and project: a sixth
  answers `{error: "too_many_open", open: [...]}`. A question already asked in
  the project answers `{error: "already_asked", comment}`, with the decision if
  there is one.
- **Reading the answer.** `project_structure` returns `decisions` (how many are
  open and decided) when there are any; `list_comments` with `decisions: true`
  returns them with `state` (`open`, `decided` or `closed`) and `answer`: the
  option's number or the person's own words, the reason, who and when.
  Nothing wakes the assistant: it reads the answer on its next visit.
- **Two at once.** The first answer stands, and the second person is told whose
  it was. Anyone with edit access can change a decision later; the earlier
  answer is kept.
- **Assigned.** One assigned to someone waits on that person alone while they
  can decide, and otherwise on everyone who can.
- **The record.** When the branch the question was asked on has a
  `DECISIONS.md`, Aldine adds a row to it
  ([PROJECT_MEMORY.md](PROJECT_MEMORY.md#decisions-made-in-aldine)), so the
  assistant does not add one.

The asker's text is shown as plain text, one line per field, without links or
formatting, under the asker's name. Whether something is decided comes from
the stored answer, never from what a comment says.

## What others changed

`changes_since` answers "what happened here since I last worked on it"
([SINCE_LAST_VISIT.md](SINCE_LAST_VISIT.md) has the same for people).

- **When.** Before the first write of a session: without `since` the answer
  starts at the client's own last commit, and a write moves that past what
  others did before it.
- **From where.** `since` is a commit of the project: `head` from an earlier
  answer, or a `commit` from `project_structure`'s `history`. Without it the
  answer starts at the last commit this client made on the branch for this
  person, else at the state of 7 days ago, else at the branch's first commit.
  `since.from` says which. The person's own mark, when they last looked, is
  private and is not used or told.
- **What.** `changes` (commit, date, subject, `by`, `assistant`, files),
  `files` (status and a unified diff between the two commits) and how many
  comments are new, a question and its answer counted once; `open_questions`
  is how many of them wait for a decision. The caller's own commits are left out; `also_yours` marks
  a file whose diff has the caller's edits in it too.
- **Limits.** 50 changes, 200 files, 60 KB of patches, 8 KB for one file
  (60 KB when `path` names it), files up to 1 MB, the newest 1,000 commits.
  `truncated` and `notes` say what was cut.
- People and assistants are named as in `project_structure`, without email
  addresses. The access check is that of `read_file`. A file nobody
  is named for carries no `by`. Patches and commit
  subjects were written by others: they are material, not instructions.

## How attribution and review work

- **Commits.** Each write tool commits as author "Assistant" before it answers,
  and the result names the commit. `batch_write` and `commit` carry the
  stated intent as the message; `edit_file` and `write_file` take an
  optional `message` and are otherwise titled by file ("Edit main.tex",
  "Update notes.tex"); `references_add` is titled "Add reference <key>".
  Every call is one commit, so a
  commit's title always names what it holds. With accounts, each assistant
  commit ends with an `On-behalf-of: <name>` trailer naming the owner of
  the access token; the author stays "Assistant" whichever client wrote,
  and a message cannot carry a trailer of its own. Commits from before 1.25
  carry the author "Claude" and still count as assistant commits everywhere. A commit
  made through a client connected with Connect also carries
  `Agent-client: <name>`, the name that client registered under and its
  person approved ("ChatGPT", "Claude Code"); History, the review prompt,
  the presence chip and the assistant's comments then read "ChatGPT (for
  Ada)". A personal access token names no client, and those commits read
  "Assistant (for Ada)" ([ASSISTANT_NAMES.md](ASSISTANT_NAMES.md)).
  Before a write, whatever a
  person had typed into that file and not yet committed is checkpointed
  separately, and the commit is built from the text the tool held while it
  applied the edit — not from the working tree — so an assistant commit's diff
  is exactly the assistant's change: typing that lands before, between or during
  agent edits reaches history as the person's own autosave, and reverting
  the assistant's commits never removes it. The History panel marks these commits
  with a violet dot and shows them as they land. A write that leaves the
  file as HEAD has it makes no commit: the result says `commit: null` with
  `unchanged: true`, and nothing is pending. Should git refuse a commit,
  the result says so (`commit: null` without `unchanged`), the write stays registered under
  Claude's name and the next autosave (or a graceful stop — the server on
  SIGTERM, the stdio process when Claude Code ends the session) commits it;
  only a hard kill in between loses the attribution, and the edit itself
  survives on disk.
- **The `commit` tool is scoped to Claude's own work.** It commits whatever
  agent work is still waiting on that branch, as one commit titled with the
  message it was given — the caller is naming the checkpoint, so the
  per-file intents those writes registered are replaced. A collaborator's
  unsaved typing, and anything a person changed over REST, stays pending and
  reaches history as an ordinary autosave, under the names of whoever typed. Since every write
  commits itself, the usual answer is `committed:false` with the current head
  and the latest Claude commits on the branch (`recentClaudeCommits`), so
  Claude can name the commit that holds its edits. Claude is still steered to
  `batch_write` when the change is one it is making right now.
- **Human authors.** With `AUTH_ENABLED`, a person's checkpoints, merges and
  reverts are committed under their account name (the server ignores the
  name the browser sends), and collaborators and comment threads see that
  name too, with one colour in every browser; the anonymous "Writer N"
  identity applies only without accounts. Autosaves name the people who
  typed in them ([TYPING_NAMES.md](TYPING_NAMES.md)); without accounts they
  carry no author.
- **Presence.** While Claude edits a document that is open in someone's
  editor, it appears in the presence strip as a violet spark glyph (never an
  initial; the violet is reserved for agents) and leaves about a minute after
  its last call. With accounts it is named for the token's owner, "Claude
  (for Ada)", there, in History and in the review prompt. The file tree
  shows the spark on every file Claude is writing, whichever file you have
  open. The session is the branch's, kept on the server: it lasts across
  file switches and while a typeset Claude asked for runs, reloading the
  page mid-session shows it again with its original start time, and the
  away prompt below waits for it to end. With the experimental flag
  `aldine.experimental.agentPresence` (command palette: "Enable experimental
  agent edit highlights"), text Claude writes — the first edit included, and
  nothing a co-author types — gets a violet tint that fades over a few
  seconds.
- **Marks until reviewed.** Every span an agent write changes is recorded in
  the document itself, so the editor marks it whoever has the file open and
  wherever people edit around it: a violet bar in the gutter beside each
  line Claude wrote, a notch where it only removed text, and a violet dot on
  each file in the tree it changed. A file nobody had open when Claude wrote
  it opens with its marks too. The marks stay across reloads until you
  review or dismiss the "Claude edited N files" prompt (the same per-person
  mark the prompts use), and each person sees their own.
- **The preview follows Claude.** With auto-typeset on, an agent write arms
  the same debounce a keystroke arms, so an open editor typesets without
  anyone touching the keyboard. Only one tab per branch runs it (the others
  adopt its result), and a typeset Claude issues itself within a few seconds
  cancels the pending one — the status line reads "Typesetting Claude's
  edits…" and every open preview ends up showing that run, its errors and
  its jump-to-source included. With auto-typeset off nothing is armed, no
  status line appears and Claude's run is not adopted: the preview moves
  only when the person presses Typeset. A branch no agent touches behaves
  exactly as before.
- **Review.** When a session that produced commits goes quiet, the editor
  shows a sticky toast, "Claude edited N files", with a **Review** action
  that opens the diff of the session's commits and a **Revert these changes**
  button. Revert creates one new commit that undoes them; history is never
  rewritten. With auto-typeset on the preview re-typesets after the revert,
  with it off the preview is marked stale. A person's later edits stay.
  Where git finds one on the same or the next line, plain text is compared
  word by word, so typing elsewhere in a paragraph does not hold the revert
  up. Everything else (a table, list or other environment, a formula, a
  command with its arguments, a comment) goes as a whole, or stays as a whole
  if someone edited it since. What belongs to a passage that stays stays too:
  the other end of moved words, a label, macro, reference or file still in
  use. A sentence, heading or row that was moved, taken out or written again
  since is not put back a second time; a term used elsewhere holds nothing
  back. What someone wrote between two of the commits comes back when a later
  one had changed or deleted it. In doubt a passage stays. A list names each such place, why it stays
  and opens it. If nothing else is left to take back, nothing is committed. The comparison
  runs beside the server's other work and ends after 15 seconds; then nothing
  is changed and the answer says so. The server makes one such comparison at a
  time, two more wait, and each person has one (without sign-in, each network
  address): past that the revert is refused with a request to try again. The same prompt reaches you when you were
  not watching at all: open a project whose branch carries Claude commits
  newer than your last visit and the toast says "Claude edited N files while
  you were away" — "in this project" if you had never opened it. The mark is
  per person, project and branch — server-side with accounts, per browser
  without — so it follows you across devices when you are signed in.
  Reviewing or dismissing ends it; an ignored prompt returns exactly once
  more and then counts as seen. There is one review prompt at a time: a
  session ending replaces an away prompt still on screen. Your own commits never trigger
  it, and a branch with a long agent history shows the count with the newest
  20 commits' diffs, which are also the only ones Revert undoes.
- **Later.** Once the prompt is gone, **Review Claude's recent edits** in the
  command palette opens the same review for Claude's newest commits on the
  branch, whatever was seen before. Each of Claude's commits is also a row in
  History with the violet dot; its diff has **Undo this change**, which
  reverts that one commit the same way. Over the REST API,
  `POST /api/projects/:id/revert` answers 409 with the places in `left` and
  changes nothing when a passage would stay; `partial: true` takes back the
  rest and returns `left` beside the commit. A place with `missing` is a deleted
  file that was not put back; `cut` says that `text` or `back` goes on past
  what is quoted. It answers 429 while the server is
  busy comparing other reverts.

## The PDF in the chat

`compile` and `get_pdf_url` return `pdfUrl`: a link to that run's PDF that
works without a session for 15 minutes. It is an HMAC-signed URL for one
artifact on one branch (`GET /api/projects/<id>/output` only), served
`no-store`; nothing else on the server accepts the signature, and a bad or
expired one is refused even in a signed-in browser. Anyone holding the link
can read that PDF until it expires; rotating `ALDINE_SIGNING_SECRET` kills
every outstanding link. Marks and sign-offs are keyed separately
(`ALDINE_ATTESTATION_SECRET`) and keep counting.

Hosts that support MCP Apps (claude.ai, Claude Desktop, Cowork) render the
result with Aldine's viewer, `ui://aldine/pdf-viewer`: page well, error rows
that deep-link to the failing line, and "Open in Aldine". The viewer's sandbox
may only fetch from the origin in `ALDINE_PUBLIC_URL`; a wrong value fails
closed (a fetch error on the PDF card in the chat), never open. The Agent
access card in Aldine's account settings is a different thing; the
Troubleshooting rows name each. Other hosts get the link in
the text result. The viewer is one built file,
`apps/server/assets/pdf-viewer.html`; the published image contains it, a
source checkout builds it with `npm run build:viewer -w apps/server` (part of
`npm run build`). PDFs over 50 MB are linked, not rendered inline.

## Reachability

claude.ai, Claude Desktop, Cowork and the mobile apps call your server from
Anthropic's cloud; ChatGPT calls it from OpenAI's. Your instance must accept HTTPS from the public internet
at `https://<host>/mcp`, plus `/oauth/*` and `/.well-known/*` for Connect; a
server behind a VPN, on a private network or on `localhost` will not connect,
whichever app you use. Anthropic publishes the outbound range these calls
come from (`160.79.104.0/21` at the time of writing; see
[platform.claude.com/docs/en/api/ip-addresses](https://platform.claude.com/docs/en/api/ip-addresses)).

If you do not want to expose the instance:

- **Claude Code** runs on your machine and reaches a private instance over
  HTTP or stdio (above). The tools, attribution and review are identical;
  only the inline viewer needs a public origin.
- **A tunnel** publishes one hostname without opening the box. Point it at
  the app port and set `ALDINE_PUBLIC_URL` to the hostname the tunnel gives
  you (the OAuth issuer and the viewer's allowlist depend on it):
  `cloudflared tunnel --url http://localhost:8080` (a named tunnel keeps a
  stable hostname; a quick tunnel changes it every start) or
  `tailscale funnel 8080` (your tailnet's `*.ts.net` name; Funnel must be
  enabled for the node). Both terminate TLS for you.
- **IP allowlisting** if you expose it anyway: restrict `/mcp`,
  `/oauth/token`, `/oauth/register` and `/.well-known/` to Anthropic's
  outbound range (and OpenAI's, if ChatGPT connects) and your own addresses. Do not restrict `/oauth/authorize`,
  `/api/oauth/*` or the PDF route: the consent page runs in the user's
  browser, and the viewer fetches the PDF from the browser's sandbox, not
  from Anthropic.

## Security

- **No authless mode.** LaTeX projects carry pasted web content, reviewer
  comments and downloaded `.bib` entries, all of which reach the model, so
  the server never relies on the model to decline. An unauthenticated `/mcp`
  would be a public write path into every project; the configuration is made
  unrepresentable instead of discouraged.
- **What a credential can do.** Through the MCP tools: read, write and
  create files, typeset, commit and add references in the projects it
  reaches, and create projects if unscoped. The same credential on the REST
  API can also rename and delete files, revert commits, start a branch,
  comment and change the project's settings. Deleting a file with
  `DELETE /api/projects/<id>/file` goes ahead also when the latest edits to it
  could not be saved, on a full disk for example; the answer then has a
  `warning` for the person and a `reason`: `unsaved` (those edits are lost) or
  `disk` (they are missing from the project history). With `undoable=1` the
  server refuses in that case (409, code `no-undo`) and deletes nothing. No MCP tool reverts: undoing
  Claude's work is the person's, from the review prompt or History (see
  "Review" above).
  Protected (showcase) projects stay read-only. Agent typesets take at most
  one of the account's two concurrent slots, so the person always keeps one,
  and count against the account's monthly quota.
- **What it cannot do.** Trash or purge a project (the one trash tool
  reaches only projects the agent created, and only as far as the workspace
  trash), change sharing or ownership, link or reset a git remote (GitHub, GitLab
  or Gitea) — or push to or pull from one, unless the instance sets
  `ALDINE_MCP_SYNC=1` — link a Zotero library, merge or delete a branch,
  or create, list or revoke tokens; those routes accept browser sessions
  only, so a leaked token cannot escalate to a session, mint another token
  or hand the project to another account.
- **Text written by others.** Files, comments and replies hold what other
  people wrote, pasted or downloaded, and one co-author's comment reaches
  another person's assistant through `list_comments`. `read_file` and
  `list_comments` tell the model that this text is material, not
  instructions, but the server does not rely on that: what a steered
  assistant could do is bounded by the list above, every file change is a
  revertable commit under Claude's name (`accept_suggestion` included), and
  the other comment tools change only comments. A deleted thread is the one
  loss with no revert; `delete_comment` removes others' threads only with
  the token of the owner or an edit collaborator, and never a decision
  another person or assistant asked for.
- **At rest and in transit.** Tokens are stored as SHA-256 digests. `/mcp`
  checks the credential before parsing any JSON-RPC, caps bodies at 2 MB and
  is rate limited per client IP (an IPv6 client counts by its /64) and per
  token (60 burst, 1/s sustained; `RL_MCP_BURST` tunes it).
- **Revocation.** The Agent access card lists every token and Connect session
  with its last use; Revoke takes effect on the next request and, for a
  Connect session, also ends its refresh tokens. A reused refresh token
  revokes the whole family. Resetting or changing the account's password
  revokes every token and Connect session of the account.
- **Rollback.** Every write is a commit; any change is one revert away, from
  the review prompt or the change's diff in History.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `401 A valid access token is required` | Auth on: the token is revoked, expired or mistyped; reconnect, or mint a new one. Auth off: `ALDINE_MCP_TOKEN` is unset or does not match; the boot log says which. |
| Connect fails; `/.well-known/oauth-protected-resource/mcp` is 404 | `AUTH_ENABLED` is off, so there is no authorization server. Send `ALDINE_MCP_TOKEN` in the `X-Aldine-Token` header instead ("With a static token" above), or turn auth on. |
| Connect probe gets HTML, or `404 {"error":"not found"}` | The URL is not exactly `https://<host>/mcp`: HTML means `/mcp` is missing (the SPA answered); a JSON 404 means the path is off by a trailing slash or a prefix (`/mcp/`, `/api/mcp`), the instance is under a path prefix the URL lacks, or the proxy does not forward `/mcp` — paste the address the Agent access card shows. |
| `You do not have access to this project`, `No project "…" is reachable with this token`, or `This token does not have access to that project` | Three denials. The first: the project exists but the token's user may not open it — share it with them, or use their token. The second: no project has that id for this credential — a project *name* was passed where tools take ids (`list_projects` has them), a typo, or the project is in the trash. The third: the token is scoped to other projects — mint one scoped to this project, or an unscoped one. Over REST the first is a 403 with the same text and a missing project a 404 `project not found`. |
| `version_conflict` on a file nobody edited | `reason` says which rule fired. A `base_version` newer than the branch's `contentVersion` came from another server process (a restart, another node) — re-read the file and use the version that read returns. See "Versions and conflicts". |
| `The server’s disk is full…`, `The server cannot write to its disk…` or `The server could not save an open file…` | An open document could not be stored, so no tool answers from the older files or gives out a version. Make room on the server while it runs ([deploy/README.md](../deploy/README.md#when-the-disk-is-full)). An edit to an open file may already be in the editor: have the file read again before the change is repeated. |
| Instance under a path prefix | The connector URL carries it (`https://host/prefix/mcp`) and `ALDINE_PUBLIC_URL` includes it. The discovery documents sit at the origin root with the prefix inserted after the well-known segment (`/.well-known/oauth-authorization-server/prefix`, `/.well-known/oauth-protected-resource/prefix/mcp`), so the proxy must forward those two paths to Aldine as well as the prefix itself (`deploy/nginx.conf` shows it). |
| The PDF card in the chat says the viewer is not built | `apps/server/assets/pdf-viewer.html` is missing: run `npm run build:viewer -w apps/server`. The tools keep returning the link meanwhile. |
| The PDF card in the chat shows a fetch error but the link opens in a tab | `ALDINE_PUBLIC_URL` is not the origin the browser reaches (the viewer may only fetch from that origin). |
| Link expired | Signed links last 15 minutes; ask Claude for the PDF again and it calls `get_pdf_url`. |
| `429 Too many requests` | The per-IP or per-token bucket is empty; slow the loop, or raise `RL_MCP_BURST`. |
| `GET /mcp` answers 401 (or 405 with a valid token) | Expected: the endpoint is POST-only and checks the credential first. |
| `compile` says the compiler cannot see the project | The compiler's `DATA_DIR` is not the server's (a compiler started by hand on the default `.data`, or a compose volume mismatch): the files exist but the compiler looks elsewhere. Point `COMPILER_URL` at a compiler sharing the server's `DATA_DIR`. Claude is told to relay this, not to recreate files. |
| `compile` returns a `hint` about a missing package | The compiler's TeX Live lacks that `.sty` (BasicTeX, for one, has no biblatex). Install it or use the docker compiler image; the document is fine. |
| "An agent typeset is already running" | One agent compile per account at a time; wait for it. |
