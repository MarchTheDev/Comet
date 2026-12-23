# How AFFiNE's cloud and sync work — and what Comet could take from it

_A study written 2026-12-23, from AFFiNE's public documentation and its
open-source code (`toeverything/AFFiNE`). AFFiNE is open source (MPL-2.0), so
its "internals" are not a mystery: the server, the sync protocol and the
storage layer are all readable. What is expensive is not understanding it —
it is running it._

## The one-sentence version

AFFiNE is **local-first with optional CRDT sync**: every workspace lives fully
on your device first (in the browser's IndexedDB, or the desktop app's local
store), and the cloud — AFFiNE Cloud, or your own server — is only ever a
peer that the local copy syncs with. Nothing has to reach a server for the
app to work, and the server is never the only copy of anything.

## What a document is, underneath

- A page is not a file. In AFFiNE's editor framework, **BlockSuite**, a page
  is a **Yjs document** (`Y.Doc`): a tree of blocks (text, headings, lists,
  tables, embeds…) whose every character and property is tracked by a CRDT
  (conflict-free replicated data type).
- Because it is a CRDT, two people — or one person on two devices, offline —
  can edit the same paragraph at the same time, and the results **merge
  mathematically**: operations commute, so applying them in any order gives
  the same document everywhere. There is no "last write wins" and there are
  no conflict dialogs. Deletions are kept as *tombstones* so a delete can
  still win correctly against a concurrent edit.
- Every edit produces a small **binary update**. Updates are the currency of
  the whole system: everything local, networked and stored is a stream of
  updates that can be merged, squashed into snapshots, or replayed as
  history.

## The local side: `nbstore`

AFFiNE wraps storage in a package called `@affine/nbstore` ("notebook
store"). Its important ideas:

- **Storage is an interface.** A `DocStorage` can be IndexedDB (browser
  local), a local SQLite/file store (desktop), or the server's database.
  The same code talks to all of them.
- **Sync is peer-to-peer in shape.** A `DocSyncPeer` connects one local
  storage to one remote storage for one document. To sync, the two sides
  exchange **state vectors** — compact summaries of "which operations have
  I seen?" — and each side computes only the updates the other is missing
  (`getDocDiff(stateVector)` → `diffUpdate`). Nothing is compared
  whole-file; only the missing operations travel.
- **Local work is never blocked.** Edits are written locally first and
  queued as updates. Offline editing just means the queue waits; on
  reconnect the same diff exchange happens and everything merges. The UI
  shows a simple syncing/synced/offline state.

## The server side (AFFiNE Cloud = the same code, hosted)

- A Node.js (NestJS) backend with **Socket.IO over WebSockets**. Clients
  join a workspace room (`space:join`), request a document
  (`space:load-doc`), push updates (`space:push-doc-update`), and the server
  broadcasts them to everyone else in the room
  (`space:broadcast-doc-update`). Presence (who is looking at which
  paragraph) rides the same socket via the Yjs awareness protocol.
- **PostgreSQL** holds, per document: an *updates* table (the incremental
  CRDT operations, not yet merged), a *snapshots* table (updates squashed
  into one merged state — this is what a fresh client loads), and a
  *history* table (for version history/restore). Files and images are
  **blobs**, stored separately from documents.
- A **Rust native module** (Y-Octo, part of their storage engine
  "OctoBase") does the heavy CRDT work on the server: merging huge update
  streams, computing diffs, and converting documents to Markdown for
  export/AI features. This exists because a busy server merges a lot.
- Accounts, workspaces and permissions (workspace-level and document-level
  roles) gate every socket event; an update from someone without edit
  rights is rejected.
- **Self-hosting** is the same stack in Docker Compose: the server,
  OctoBase, PostgreSQL, Redis and blob storage. AFFiNE Cloud is simply
  AFFiNE running that stack for you, with accounts on top.

## What this buys AFFiNE

- Real-time collaboration with cursors, offline editing that later merges
  cleanly, devices that can be weeks out of date and still converge, and
  per-document history — all from one mechanism (CRDT updates), with no
  locking and no conflict UI.
- The price: a document is a binary CRDT stream, not a readable file. Data
  outside AFFiNE comes from **export** (to Markdown/PDF), not from opening
  the store. And the cloud features need a server that is always on,
  accounts, and someone to operate the database.

## What Comet is, by contrast

Comet's source of truth is the opposite choice: **plain files in a folder**
(`.md`, images, boards as JSON…), readable by any program, owned by the
person, with no server and no accounts. Sync today is a local-network file
sync (`shared/sync/`). That buys independence and simplicity, and it costs
exactly the things CRDTs solve: two devices editing the same file offline
produce two different files that a human (or a conflict-copy rule) must
reconcile.

## So: could Comet "add AFFiNE's cloud"? Honestly assessed

Copying AFFiNE's cloud wholesale would mean replacing files with CRDT
documents as the source of truth, plus running (or becoming) a server with
accounts. That is not a feature; it is a different product. It would also
give up Comet's defining property — that the folder *is* the data. The
internals being open source removes the mystery, but not the operating
cost: a hosted sync service is a forever-commitment (uptime, backups,
abuse, accounts), and a self-hosted one is a second app to maintain.

The useful middle path is to borrow AFFiNE's **mechanisms** at file scale,
where they are cheap:

1. **State-vector-style diffing for LAN sync (recommended, small).** Today
   sync compares files by metadata. Borrow the peer idea: each file gets a
   content hash (and each workspace a simple vector: path → hash). Peers
   exchange vectors and send only what is missing or changed — the same
   "compute only the diff" shape as `DocSyncPeer`, without CRDTs. A file
   changed on both sides since the common vector is a *conflict*, handled
   the way file-sync tools handle it: keep both, mark one clearly.
2. **History as snapshots (small, partly already there).** AFFiNE's
   snapshot+history tables translate directly to "the engine keeps prior
   versions of files" — Comet already keeps things aside during sync;
   exposing a per-file *History… → restore* is the same idea at file level.
3. **An optional cloud companion later, file-based (medium).** If cloud
   sync is ever wanted, the proportionate version is syncing *files* to a
   dumb endpoint the person controls — WebDAV, S3-compatible storage, or a
   git remote (Comet's files are already git-friendly Markdown). No Comet
   server, no accounts of our own, no CRDT. Conflicts stay file conflicts.
4. **Real-time multi-user editing (large — only if ever a goal).** That is
   the one thing files genuinely cannot do, and it is the one thing that
   would justify Yjs inside the editor (CRDT in memory, `.md` written on
   save). It is a research project, not an afternoon, and nothing in
   Comet's current direction asks for it.

## Bottom line

AFFiNE's sync is excellent engineering for a collaborative, server-backed
workspace, and it is open enough to study line by line. For Comet, the
right inheritance is its *diffing and history* ideas applied to files —
not its CRDT document store and not its cloud. Comet's folder stays the
truth; sync gets smarter about moving differences, and if a cloud is ever
added it should be a place files are copied to, never the place they live.
