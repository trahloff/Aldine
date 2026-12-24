# Scaling Aldine

Aldine is built to run two ways from one codebase:

- **Solo / self-host** — one box, `docker compose up`, flat-JSON datastore. The
  default, and the thing you give a colleague to run tonight.
- **Cloud / multi-tenant** — Postgres-backed, built toward horizontal scale.
  One app node is still the only supported topology (see the walls below).

The two share all product code (editor, Yjs collaboration, git versioning, the
TeX Live compile pipeline, plugins). Only the **persistence and topology glue**
differs, and it sits behind interfaces so moving between them is configuration
and infrastructure, not a rewrite.

## What's where

| Concern | Storage | Seam |
|---|---|---|
| Project files, branches, history | git repos + worktrees on disk | `store.ts` |
| Users, sessions, reset tokens | DataStore | `db/` (`SqliteStore` \| `JsonStore` \| `PgStore`) |
| Project metadata, sharing | DataStore | `db/` |
| Review comments | DataStore | `db/` |
| Rate-limit counters | in-memory per process, or Redis when `REDIS_URL` is set | `ratelimit.ts` |
| Compile-quota counters | DataStore (monthly seconds per user) | `usage.ts` |
| Storage per owner | counted from disk, cached per process | `storage.ts` |
| Live collaboration state (Yjs CRDT) | in-process (Hocuspocus) | `collab.ts` |

Switch the datastore with an env var:

```bash
DATABASE_URL=postgres://…    # unset = SQLite (or JSON files with ALDINE_DATASTORE=json)
```

## The scaling walls (in the order they bite)

The single-box default tops out at "vertical scale." Past that, four structural
limits appear. They're at the persistence/topology layer — the product core is
unaffected.

1. **Flat-JSON stores + in-memory rate/quota state** — per-process, so two app
   nodes can't share them. *Blocks running more than one app node.*
   → **Done for the datastore:** Postgres (`DATABASE_URL`) covers users,
   sessions, tokens, OAuth clients, project metadata, comments, connections
   and usage/quotas; Redis (`REDIS_URL`)
   shares the rate limiters across nodes. The compile concurrency gate stays
   per-node by design (it protects each node's compiler; the shared ceiling is
   the per-user compile quota).
   **Honest caveat:** several per-process caches survive this migration —
   `lastWritten` (collab write-skip hashes), `tombstoned` (delete guards),
   `lastPushedHead` (remote push dedup — self-healing, benign), the autopush
   debounce/backoff timers (two nodes each push after their own autosave;
   git tolerates the duplicate push — benign), autopull's rounds (a node looks
   at the git host for the projects open on it, and now and then for those it
   believes nobody has open; on Postgres a node claims a project with a session
   advisory lock before it looks, on one connection of its own, and keeps the
   claim while the project is open on it, so one node at a time pulls by
   itself. A new tab is noticed within 5 seconds, a person's own Pull does not
   ask for the claim, and why autopull paused is known only to the node that
   looked), the lock files a killed git left (a node that starts removes those
   from before its start unless a git runs in the project, and it cannot see a
   git of another node), the bib/label index caches,
   and `compileChain` (serializes latexmk per branch; with two nodes sharing
   one volume that serialization is gone and aux-file corruption becomes
   reachable; deleting a project forever or deleting a branch waits only for
   the typesets of the node handling the request, so one running on another
   node can still fail the removal or leave its `.aldine-out` behind), OAuth
   authorization codes (a Connect whose token exchange lands on another node
   than its consent fails), and the per-branch
   `contentVersion` counters behind the Agent API's conflict checks (a
   write answered by another node can be refused as `version_conflict`), and
   the project list's activity overlay (each project's last edit and last
   typeset per branch, held per node and stored at most once per autosave
   window: until then another node's list shows an older last edit or
   typeset, and collab updates relayed from a peer node are not recorded on
   the node that receives them, nor named in its autosaves), and the per-project storage counts behind
   `ALDINE_STORAGE_QUOTA_MB` (a write on another node is seen here at the
   next hourly recount, so a node can let an owner past the limit by what
   the other node wrote since). The datastore is multi-node-ready; these
   caches are not yet.
2. **Single-process Hocuspocus** — each Yjs document's CRDT state lives in one
   process's memory. → **Partially built, not yet a supported topology.** What
   exists: the Redis collab extension (`REDIS_URL`) syncs awareness across
   nodes and hands a document off on failover, and access revocation
   (share changes, delete, claim) fans out over the `aldine:project-events`
   channel so a revoked user's live session ends on every node. What does NOT
   exist: document-affinity routing (the AWS deploy's ALB stickiness is
   client-cookie-based — two collaborators on one project can land on
   different nodes, which dual-seeds the doc), and the flush/refresh/evict
   helpers that run before every compile/commit/merge only see the local
   node's documents. **Until those exist, run one app node.** Splitting collab
   into its own service remains the eventual path.
3. **One shared compiler on one volume** — compiles are the cost driver. → a job
   queue + a fleet of stateless workers, autoscaled, with **per-compile
   isolation** (ephemeral containers / gVisor / Firecracker; today a run is
   confined to its project by Landlock, [SANDBOX.md](SANDBOX.md)) for true
   multi-tenancy. The metering hook (`usage.ts`) and concurrency gate already
   anticipate this.
4. **Git-repos-on-local-disk** — the deepest coupling and the one most in
   tension with a stateless tier. → back git with object storage (S3/R2) and
   treat local disk as a cache, or use networked storage.

## Principle

Don't build the 10k-user architecture before the users exist. Do keep the seams
(datastore, rate/session store, collab-service boundary, compile dispatcher) so
each wall becomes "swap the implementation + add the infra" exactly when load
justifies it. The datastore seam (wall 1) is done and the cross-node event
channel (wall 2's revocation piece) exists; the rest are scoped, not built.
**The supported production topology today is one app node** — scale it
vertically first.

## Cost & hosting

Compiles (CPU/RAM bursts) dominate resource usage, so if you host Aldine for a
lab, class, or team, cheap dedicated compute (a Hetzner CCX-class box, EU for
data residency) goes a lot further than hyperscaler instances. If you need to
keep a shared box fair, cap compile-minutes per user
(`ALDINE_COMPILE_QUOTA_MIN`) and storage per project owner
(`ALDINE_STORAGE_QUOTA_MB`); `/api/usage` reports both. See
[../deploy/README.md](../deploy/README.md) for the single-VPS runbook.
