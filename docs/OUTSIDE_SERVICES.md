# Outside services

Which other servers Aldine talks to, and how to keep it from doing so. All
requests go out from the server: the services see its address, never a
person's. Pages load nothing from elsewhere.

## Off with one setting

```dotenv
ALDINE_OUTSIDE_SERVICES=off
```

After a restart, the server asks none of the services in the first table. What
needs one is taken off the page: the paper search and the look-up in the
References panel, the Zotero panel, publishers' templates, the AI fix, public
git hosts. **Check references** still finds missing keys, duplicates and
uncited entries. Existing projects stay as they are; one that is linked to a
public git host or a Zotero library stops syncing and says why.

`on` or nothing is the default. Any other value counts as `off`, and the log at
start says so. The setting wins over the ones in the last column below, except
that a git host in `ALDINE_PRIVATE_GIT_HOSTS` and an AI service in
`ALDINE_AI_BASE_URL` stay.

## What is asked, and by what

| Function | What is sent | When | Host | Off alone with |
|---|---|---|---|---|
| Paper search in References | The words typed | Someone searches | `api.openalex.org` | – |
| Add by DOI | The DOI | Someone adds one | `doi.org`, which sends on to the registry of that DOI: `*.crossref.org`, `*.crosscite.org`, `*.datacite.org`, `*.medra.org`, `*.japanlinkcenter.org` | – |
| Add by arXiv id | The id | Someone adds one | `export.arxiv.org` | – |
| Check references | Titles, DOIs and arXiv ids of the bibliography | After a member agreed for the project | `api.crossref.org`, `api.openalex.org`, `dblp.org`, `doi.org`, `export.arxiv.org` | `ALDINE_REFERENCE_CHECK=off` |
| Zotero | The person's key, their searches | Someone connects it | `api.zotero.org`, `www.zotero.org` | – |
| Profile pictures | A request for the picture | Sign-in with a provider that names one | The host the provider names, for example `lh3.googleusercontent.com` | `ALDINE_AVATARS=0` |
| Publishers' templates | Nothing about people | A new project from one | [The publishers' hosts](#publishers-hosts) | – |
| AI error fix | The errors, the end of the log, up to 40,000 characters of the document | Someone asks; on each failed typeset with `ALDINE_AI_AUTOFIX=1` | `openrouter.ai`, `api.openai.com`, `api.anthropic.com` or `ALDINE_AI_BASE_URL` | Set no key |
| Public git hosts | The project with its history and the authors' names | Someone connects one, clones, or links a project; then at each sync | `github.com`, `api.github.com`, `gitlab.com`, and any host people type in, such as `codeberg.org` | `REMOTE_PROVIDERS`, for whole providers |
| Personal template repositories | A git fetch | Someone adds one, then regularly | The host of the address | `ALDINE_PERSONAL_TEMPLATE_REPOS=0` |
| Assistants that connect by address | A request for the assistant's own description | Someone connects one (`ALDINE_MCP=1`) | The host of the assistant, for example `claude.ai` | `ALDINE_OAUTH_REGISTRATION=closed` |

With `off`, an assistant registers itself or gets a client ID from you
([AGENT_API.md](AGENT_API.md)).

### Publishers' hosts

`aaai.org`, `aistats.org`, `authors.wiley.com`, `cdn.elifesciences.org`,
`cms-resources.apps.public.k8s.springernature.io`, `codeload.github.com`,
`coling2025.org`, `files.taylorandfrancis.com`, `ijcai.org`, `mdpi-res.com`,
`media.eventhosts.cc`, `media.iclr.cc`, `media.icml.cc`, `media.neurips.cc`,
`opg.optica.org`, `publications.copernicus.org`,
`publishingsupport.iopscience.iop.org`, `www.frontiersin.org`,
`www.usenix.org`

## What you name yourself

These stay with `ALDINE_OUTSIDE_SERVICES=off`, because each one is off until
you set it up:

| What | Setting |
|---|---|
| Single sign-on | `OIDC_ISSUER`, or the client of Google (`accounts.google.com`, `oauth2.googleapis.com`, `openidconnect.googleapis.com`), GitHub (`github.com`, `api.github.com`) or ORCID (`orcid.org`, `pub.orcid.org`), or your own directory: `LDAP_URL`, or `SAML_IDP_METADATA` where it is an address |
| Mail | `SMTP_HOST`, or `SES_FROM` |
| Your own git host | `ALDINE_PRIVATE_GIT_HOSTS`, or your own instance in `GITLAB_URL`, `GITHUB_URL`, `GITEA_URL`. To keep a public one, name it in the first: `ALDINE_PRIVATE_GIT_HOSTS=gitlab.com` |
| [Your own AI service](#your-own-ai-service) | `ALDINE_AI_BASE_URL` |
| Template repositories of the server | `TEMPLATE_REPOS` |
| Error reports | `SENTRY_DSN` |
| Postgres, Redis | `DATABASE_URL`, `REDIS_URL` |

### Your own AI service

A language model on a server of your own can go on explaining failed typesets,
if it speaks the format of OpenAI's chat completions (vLLM, Ollama and many
gateways do):

```dotenv
ALDINE_OUTSIDE_SERVICES=off
ALDINE_AI_BASE_URL=https://ai.example.org/v1
ALDINE_AI_MODEL=the-name-of-your-model
OPENAI_API_KEY=its-key
```

`OPENAI_API_KEY` has to hold something, also when the service asks for no key.
The log at start names the host. **Whatever address you put there is asked**,
so check that a gateway does not pass the text on to a provider outside. OpenAI,
OpenRouter and Anthropic stay off, also with their address in this setting, and
the service cannot redirect to another address. `ANTHROPIC_API_KEY` alone keeps
the AI fix off, because Aldine asks Anthropic with it.

Nothing goes to Aldine's maintainer: no usage figures, no look for updates.
The typesetter has no way out at all: its network is internal in every compose
file ([SANDBOX.md](SANDBOX.md)).

What an assistant reads is not a request of this server: the assistant comes in,
with the rights a person gave it, and passes what it reads to its provider. That
is off until you set `ALDINE_MCP=1`.

## Firewall

The setting is checked in the program; a firewall rule on top holds whatever
the program does. With `off`, let the `app` container out only to the hosts
of the second table that you use.

`apps/server/test/outside-services.test.mjs` uses each function of the first
table once and counts what goes out: with the setting on each one is seen, with
`off` there is not one request.
