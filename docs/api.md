# beadside API contract

The server is the only thing that runs `bd`. The UI talks to it over HTTP on the same origin (in dev, Vite proxies `/api` to the server port). This file is the contract both sides build against.

## Conventions

- JSON everywhere. Errors: status 4xx or 5xx with body `{ "error": "<message>" }`.
- A board started with `--read-only` refuses every write before `bd` runs: 403 with `{ "error": "not saved: this board is read-only (started with --read-only)", "readOnly": true }`. Reads work as usual; `/api/session` and `/api/board` carry `readOnly: true`.
- Every POST and DELETE needs the header `x-bd-token: <token>` where the token comes from `GET /api/session`. The server binds to `127.0.0.1` only.
- Every request, reads and the static ui included, needs a `Host` naming the board: `127.0.0.1`, `localhost` or `[::1]` on any port, or an entry of `hosts` in the config (`name` for any port, `name:port` for one). Anything else is 403, so a rebound DNS name cannot read `/api/session`. A POST or DELETE that carries an `Origin` must have it on an allowed host over http or https (`null` is refused); a request with no `Origin`, a server forwarding a write, needs only the token.
- Issue ids are full ids (`demo-9fz`). The UI shortens for display.
- Timestamps are ISO strings as `bd` emits them.

## Types

```ts
type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'

interface Issue {            // one record of `bd export` (JSONL, `_type === 'issue'`), `_type` dropped
  id: string
  title: string
  description: string
  status: Status
  priority: 0 | 1 | 2 | 3 | 4  // 0 highest
  issue_type: string           // task | epic | bug | feature | chore | decision
  labels: string[]
  owner?: string
  created_by?: string
  created_at: string
  updated_at: string
  closed_at?: string | null
  close_reason?: string
  notes?: string
  comment_count: number
  dependency_count: number
  dependent_count: number
  due_at?: string | null
  dependencies?: Dependency[]  // outgoing edges; `bd show`'s shape is rewritten to this one on the way out
  agent_reply?: AgentReply | null   // GET /api/issues only, see below
  note_at?: string | null          // GET /api/issues only: created_at of the human's own latest comment
}

interface Dependency {       // issue_id depends on depends_on_id, as `bd export` writes it
  issue_id: string
  depends_on_id: string
  type: string               // parent-child | blocks | related | relates-to | discovered-from | supersedes | ...
}

interface AgentReply {       // the newest agent comment written after the board human's latest comment
  at: string
  name: string               // Claude, Codex, Gemini, Agent
}

interface Author {           // the server's reading of a stored author string
  kind: 'human' | 'agent' | 'unknown'
  name: string               // the human's name, Claude, Codex, Gemini, Agent, or the raw string when unknown
  self: boolean              // true only for the board's configured human; the ui shows "You"
}

interface Comment {
  id: string
  issue_id: string
  author: string             // canonical, as bd stores it: human:alice, agent:claude, agent:codex, agent:gemini
  text: string               // markdown
  created_at: string
  by: Author
}

type SearchScope = 'all' | 'open' | 'closed'   // open = everything not closed, deferred and parked ideas included
type SearchField = 'id' | 'title' | 'description' | 'notes' | 'comment'

interface SearchHit {
  id: string
  title: string
  status: Status
  priority: number
  labels: string[]
  updated_at: string
  field: SearchField         // where the strongest match is
  excerpt: string            // text around the match; the description lead for id and title hits
  comment: { id: string; author: string; by: Author; created_at: string } | null   // set for comment hits
  fields: SearchField[]      // every field any term was found in
  score: number
}

interface SearchResult { query: string; scope: SearchScope; terms: string[]; total: number; hits: SearchHit[] }

interface SessionHit {       // from AgentsView /api/v1/search?q=<id>&limit=<n>
  session_id: string
  title: string              // T3 thread title when matched, otherwise session name (first prompt)
  prompt?: string            // first prompt when title was replaced by T3 thread title
  day: string                // YYYY-MM-DD
  modified: string
  agent: string              // claude, codex, etc.
  url: string                // per-session deep link: {base}/sessions/{id}?msg={ordinal}
}

interface NoteHit { file: string; line: number; excerpt: string }   // recursive scan of <notesDir>/*.md for the id

interface IssueDetail {
  issue: Issue               // from `bd show <id> --json`; includes `notes` when present
  comments: Comment[]        // `bd comments <id> --json`
  sessions: SessionHit[] | null   // null when AgentsView is off or not reachable
  notes: NoteHit[]
  note_read: NoteRead | null // when the human's latest note was read; see below
  waits: WaitFields | null   // why the bead waits now, read the way the board reads it
  views: CommentView[]       // the thread as the reader shows it, oldest first
}

// when a session read the human's latest note. null while the bead carries `note.addLabel`, when
// the human never commented, or when nothing says it was read.
// source `label`: the earliest removal of `note.addLabel` at or after the note, from
// `bd history <id> --events --json` (bd's audit events table; actor and time). that table is
// local to the clone that made the change and does not travel with `bd sync`.
// source `reply`: without such a row, the first agent comment after the note.
interface NoteRead {
  at: string
  actor: string              // the audit actor or the reply's stored author
  by: Author
  source: 'label' | 'reply'
}

interface LaneConfig { label: string; note: string | null; glyph: string; color: string }
interface UnlanedConfig { title: string; note: string | null }
interface WaitingConfig { labels: string[]; title: string; note: string | null }
interface NoteConfig { addLabel: string | null; offerToClear: string[] }
interface InboxConfig { labels: string[] }   // defaults to note.offerToClear when the config has no inbox block
interface ThoughtsConfig { label: string; title: string; note: string | null }
interface CaptureConfig { labels: string[]; via: Record<string, string> }   // via: author id to name, beads counted as your words
interface AsksConfig { key: string; title: string; note: string | null }
interface TryItConfig { label: string; key: string; title: string; note: string | null }   // label in derived.allFlags
interface DerivedConfig { allFlags: string[]; hotChips: string[] }

interface BoardConfig {
  human: { id: string; name: string } | null   // in /api/session always the identity in use
  agentsview: string | null
  notesDir: string | null
  lanes: LaneConfig[]
  unlaned: UnlanedConfig
  subLabels: string[]
  waiting: WaitingConfig
  note: NoteConfig
  inbox: InboxConfig
  thoughts: ThoughtsConfig | null
  flags: string[]
  capture: CaptureConfig
  asks: AsksConfig | null    // null without an `asks` block
  tryIt: TryItConfig | null  // null without a `tryIt` block: the try routes 404 and the ui hides the view
  quickJobs: { label: string } | null   // null without a `quickJobs` block: no bead waits as `quick`
  hosts: string[]
  pictures: { roots: string[]; bases: string[] }   // as written; see Pictures
  derived: DerivedConfig
}

// a check waiting on the human, stored under `tryIt.key` in the bead's metadata. read leniently:
// unknown kit types are dropped, a bare string step becomes { id: '<n>', title }
interface TryKit {
  title: string              // the action, concrete
  app: string | null         // groups the list
  where: string | null       // phone | desk | camera | ...
  why: string | null         // why only the human can check it
  verified: string | null    // what the agent checked
  expect: string | null      // what success looks like
  shipped: string | null     // when the tested change went live
  minutes: number | null
  kit: KitItem[]             // spec | copy | link | path | qr | image, as the quick-job kit defines them
  steps: { id: string; title: string; note: string | null }[]
  last: TryLast | null       // written by the verdict route only
}

interface TryLast { result: 'works' | 'broken' | 'cant'; at: string; note: string | null }

interface TryEntry { revision: string; id: string; title: string; status: Status; try: TryKit | null }   // try null: label but no readable kit

interface StalePicks { day: string; ids: string[] }

interface InboxState {
  device: string                   // the name this board's kv keys carry, from the hostname
  seen: Record<string, string>     // bead id -> the newest answer time any device opened it at
  picks: StalePicks | null         // the day's picks of the device that drew first; null when none has
}

interface SessionInfo {
  token: string
  repo: { name: string; path: string }
  agentsview: string | null
  me: string                 // the author id board comments are written as
  human: { id: string; name: string }
  readOnly: boolean          // started with --read-only: every write answers the refusal above
  device: string             // the name this board's kv keys carry
  config: BoardConfig
}
```

The board's own reads (`/api/board`, `/api/beads/:id`) answer `BoardPayload` and `BeadDetail`, defined with their parts in `ui/src/board-types.ts`, which the server and the ui share.

## Endpoints

| method | path | body | returns |
|---|---|---|---|
| GET | `/api/session` | | `SessionInfo` |
| GET | `/api/board` | | `BoardPayload`: every bead as a `BeadSummary` (its newest comment as a headline, why it waits on the human, priority, due and defer dates, `kept`, the agent `reply` to the human's latest note and whether any device marked it seen, its lane, parent and pictures), plus the lanes, `readOnly` and `live`. Built from the same cached export as `/api/issues`, so a write or a `changed` event refreshes it; a `/seen` write refreshes the waits. `wait` is the strongest of `decide` (an `inbox.labels` label), `ask` (an unanswered question under `asks.key`), `reply` (unseen), `quick` (`quickJobs.label`), `try` (`tryIt.label`, not snoozed), `talk` (another `waiting.labels` label) |
| GET | `/api/beads/:id` | | `BeadDetail`: the summary, the texts, the thread with a headline per comment, links both ways, pictures, the check kit and the question, `clearable` (the `note.offerToClear` labels it carries), `noteRead` (see `note_read` on `IssueDetail`), `sessions` and `noteLines` (the two joins). 404 for an unknown id |
| GET | `/api/pictures/:key?w=240\|480\|960` | | the picture behind a key `/api/board` or `/api/beads/:id` handed out, or a cached webp thumbnail at most `w` wide (made with ImageMagick's `magick`; the original when it cannot be made). 404 for any other key. See Pictures |
| GET | `/api/issues` | | `{ issues: Issue[], fetchedAt: string }` all statuses, the UI filters. Each issue carries `agent_reply`, null unless an agent commented after the human's latest comment; a bead the human never commented on has none. `note_at` is that latest comment's time, null when there is none; the inbox reads a close after it as an answer too |
| GET | `/api/issue-ids` | | `{ ids: string[] }` all statuses; readable cross-origin from the T3 Code renderer and loopback pages, which link short ids in chat |
| GET | `/api/issues/:id` | | `IssueDetail` |
| GET | `/api/inbox-state?day=<YYYY-MM-DD>` | | `InboxState`: the seen markers merged over every device and the day's stale picks. See Inbox state |
| GET | `/api/search?q=<words>&scope=all\|open\|closed&limit=<1-500>` | | `SearchResult`, the same ranking `beadside search` prints |
| GET | `/api/events` | | Server-sent events, same-origin only. `state` (`{ live: boolean }`) on connect and whenever live updates start or stop; `changed` (`{}`) when the ledger moved and lists should be refetched. See Live updates |
| GET | `/api/asks?ids=<id,id>` | | `{ key: string, asks: AskEntry[] }`: every bead that is not closed and carries a question under `asks.key`, plus each id in `ids` (full or short, at most 200) whatever its state, so a page that raised a question can tell it closed. `AskEntry` is `{ id, title, status, closed_at, ask: Ask \| null }`, `Ask` as in `server/asks.ts`. 404 without an `asks` block in the config |
| GET | `/api/tries` | | `{ label: string, key: string, tries: TryEntry[] }`: every bead that is not closed or deferred (status `deferred`, or `defer_until` still ahead; a snooze past its date counts as awake) and carries `tryIt.label`, sorted by `try.app` (none last), then title. 404 without a `tryIt` block |
| GET | `/api/tries/:id/image/:n` | | the bytes of the `n`-th `image` item (counting images only) in the bead's kit, when its `src` is an absolute local path to a regular png, jpg, jpeg, gif, webp or avif file within the configured picture roots after resolving symlinks, at most 60 MiB and the bead still carries the label; 404 otherwise. Served with `content-security-policy: default-src 'none'`. A web `src` is used by the page directly |
| POST | `/api/issues/:id/try/verdict` | `{ revision: string, verdict: 'works' \| 'broken' \| 'cant', note?: string }` | `IssueDetail & { verdict: TryLast }`; see Try verdicts. 400 for an unknown verdict or a `broken`/`cant` with no note, 409 for a missing or stale revision, when the bead no longer carries `tryIt.label` (already settled) or is closed (except finishing a `works`, see Try verdicts), 404 without a `tryIt` block, 502 with `{ error, commented: true }` when the verdict comment landed but a later step failed |
| POST | `/api/issues/:id/comment` | `{ text: string, clear?: boolean, submission?: string }` | `IssueDetail`, with `waits`: why the bead waits now, read the way the board reads it (the board lays it over the bead at once), and `views`: the thread as `CommentView`s, so the reader shows the note at the top before its next read |
| POST | `/api/issues/:id/ask/answer` | `{ text: string, via?: 'beadside' \| 'hub', clear?: boolean, raised?: string, reviseAt?: string }` | `IssueDetail`; answers the stored question. An identical completed answer is a no-op. To revise one, send its exact `answered.at` as `reviseAt`. 409 for conflicting answers or when the bead has no question, 404 without an `asks` block, 412 when `raised` (the day the page showed the question) is older than the question's `last_raised`. A retry finds the human's identical note from the last 15 minutes and finishes the labels and question stamp without adding another comment |
| POST | `/api/issues/:id/status` | `{ status: Status, reason?: string, until?: string, assignee?: string \| null }` | `{ issue, waits }` (`waits` as for a comment); `assignee`, when given, is the holder the bead ends with (`null` for none): the board's undo of a close sends the holder the close dropped. A close bd refuses (open children, an open blocker, a pin) answers 409 with a sentence saying what stops it and what to do, never bd's `--force` hint |
| POST | `/api/issues/:id/priority` | `{ priority: number }` | `{ issue }` |
| POST | `/api/issues/:id/labels` | `{ add?: string[], remove?: string[] }` | `{ issue, waits }`; `waits` as for a comment |
| POST | `/api/issues/:id/keep` | `{}` | `{ issue }`; a stale bead stays as it is and leaves the stale filter |
| POST | `/api/issues/:id/due` | `{ due: string \| null }` | `{ issue }`; `due` is anything bd's `--due` reads: `+1w`, `next monday`, `2026-10-20`, an ISO timestamp. `null` or an empty string takes the date off |
| POST | `/api/issues/:id/seen` | `{ at: string }` | `{ id, at }`; marks the bead's answer seen. `at` is the answer's own time, an ISO timestamp: `agent_reply.at`, or on a closed bead the later of that and `closed_at` |
| POST | `/api/stale-picks` | `{ day: string, ids: string[] }` | `InboxState`; stores this device's picks for `day` (at most 10 ids) and answers with the picks that hold, another device's when it drew first |
| POST | `/api/issues` | `{ title: string, labels?: string[] }` | `{ issue }` quick capture via `bd q` |

## Live updates

With the beads events journal on (`bd config set events-journal true`, bd 1.3.0 or newer), the server reads the journal with a one-shot `bd events tail --since <n>`. With an embedded Dolt store it first looks at the store's files once a second (the manifest's content and the size of every file under `noms`, which reads leave alone and every write changes) and runs the tail only when they moved, at most once every 3 seconds, so an idle board spawns no `bd`; without an embedded store it reads every 3 seconds. Not `--follow`: that child holds the embedded Dolt lock almost without a break and starves `bd sync`. A burst of journal records triggers one `bd export`, and `/api/events` sends `changed`. Records are only a trigger: they carry no comment or dependency counts, so the export stays the one source of truth. While live, `/api/issues`, `/api/search` and `/api/issue-ids` read that cached export instead of exporting per request.

The journal does not see rows that arrive by `bd dolt pull` or `bd sync`, so a live server also reconciles every 30 seconds: it re-exports only when the store's files moved since the last export, and sends `changed` only when the export differs from the last one it announced.

With the journal off, a bd without it, or a follower that keeps exiting, `state` reports `live: false`, lists re-export on every read, and the UI polls every 30 seconds.

## Server behaviour per write

- comment: `bd comments add <id> --author=<human id> -- <text>`, with `BEADS_ACTOR` pinned to the same id so an inherited agent actor never leaks in; if `config.note.addLabel` is configured, runs `bd label add <id> <addLabel>`; if `clear` is true, removes any `config.note.offerToClear` labels the issue carries.
- status: `closed` runs `bd close <id> --reason <reason|"closed from beadside">`; `deferred` runs `bd defer <id> [--until <until>]`; `open` from `closed` runs `bd reopen <id>`; `open` from `deferred` runs `bd undefer <id>`; anything else runs `bd update <id> --status <status>`.
- priority: `bd update <id> --priority <n>`.
- labels: one `bd update <id> --add-label a --remove-label b` call. Labels: 1 to 128 chars, no whitespace.
- keep: `bd update <id> --set-metadata kept_at=<local YYYY-MM-DD>`. bd merges the key into the bead's metadata and moves `updated_at`, which is what takes the bead out of the stale filter; nothing else changes.
- due: `bd update <id> --due=<due>`, the value validated against `^[A-Za-z0-9 +:._-]{1,64}$` (the same check `until` gets).
- create: `bd q <title> -l <label>...`; defaults to `config.capture.labels` when none given.
- ask answer: reads the bead's metadata fresh, then the comment write above (author, `note.addLabel`, and `note.offerToClear` removed unless `clear` is false), then `bd update <id> --metadata={"<asks.key>": {...}}` with the stored question as it was plus `answered: { at, by, via, text }`, `text` cut at 500 characters. bd merges metadata at the top level, so the question key is replaced whole and every other key stays.

- try verdict: see Try verdicts below.

The server never accepts a raw argument list from the client. Every route maps to a fixed argument shape; ids are validated against `^[A-Za-z0-9_-]+(\.[0-9]+)?$` before use. Every `bd` call runs with `cwd` set to the repo path and `--no-color` where supported; output is parsed, never echoed to the client on success.

For notes, send a unique `submission` per draft and reuse it on retry. The board remembers the last 1024 submissions in memory. A 502 after the comment means the note was saved. A retry finishes missing labels without another comment. After a server restart, check the thread before retrying.

## Try verdicts

Send the `revision` from the displayed entry in `/api/tries` or `summary.tryRevision` from the bead detail. Missing or changed revisions return 409 before any write. Refresh the check and review it again.

`POST /api/issues/:id/try/verdict` is the one write path for a ready-to-try check; home base forwards to it. It runs in the board's write queue, reads the bead fresh, and refuses with 409 when the bead no longer carries `tryIt.label`, so a double click or an old tab never settles a bead twice. Then, by verdict:

| verdict | comment, as the configured human | `<key>.last` | labels | status |
|---|---|---|---|---|
| `works` | `You tried <title>: it works.`, a blank line, `Expected: <expect>`, then the note if any | `{ result, at, note }` | `tryIt.label` removed | closed, reason `tried on the real thing: it works` |
| `broken` | `You tried <title>: still broken.`, a blank line, the note (required) | same | `note.addLabel` added, `tryIt.label` removed | unchanged |
| `cant` | `You couldn't check <title>.`, a blank line, the note (required) | same | `note.addLabel` added, `tryIt.label` kept | unchanged |

`<title>` is the kit's title, the bead's when it has no kit. `last.note` is cut at 500 characters; the comment carries the whole note. Order of writes: first the kit with a `pending` marker (`{ result, at, note }`, the verdict being written), then the comment, then for `broken`/`cant` one `bd update` with the labels and the metadata, for `works` `bd close` and then one `bd update` removing the label with the metadata. That last metadata is the kit as stored plus `last`, with `pending` gone; every other key stays. `last.at` is the marker's time.

If a write after the comment fails, the answer is 502 `{ error, commented: true }`, the error saying the comment is saved and what state the bead is in. Sending the same verdict and note again, at any later time, finds the `pending` marker and the human's comment with that text written since it, skips the comment and finishes the rest. A pending marker whose comment never landed gets its comment on the retry. A second identical verdict after a finished one (a double click, a resent `cant`) adds no comment while the first one is still the newest comment on the bead; once anyone comments after it, the same verdict is a new round with its own comment.

A `works` that closed the bead and failed to remove the label leaves a closed bead that no list shows. Every export the server takes (any read of the list, search or `/api/tries`) looks for closed beads that still carry `tryIt.label` with a `works` marker (`pending`, or `last` from before the marker existed), reads each fresh and finishes it: the label off, `last` from the marker, the marker gone. Each bead is tried at most once a minute. A retry of `works` on such a bead does the same and answers 200; any other verdict on a closed bead is 409.

```bash
curl -s -X POST http://127.0.0.1:1338/api/issues/<id>/try/verdict \
  -H "x-bd-token: $(curl -s http://127.0.0.1:1338/api/session | jq -r .token)" \
  -H 'content-type: application/json' -d '{"revision":"<displayed revision>","verdict":"cant","note":"the release link 404s"}'
```

## Inbox state

What the inbox remembers lives in bd's key-value store (`bd kv`), which sits in the Dolt database, so it travels with `bd sync` between clones and never writes to a bead (a bead write would move `updated_at` and break the stale filter). Each board writes only keys that carry its own device name, the hostname lowercased to `[a-z0-9-]`:

- `beadside.seen.<device>.<bead id>` = the answer time the bead was opened at (`agent_reply.at`, or on a closed bead the later of that and `closed_at`)
- `beadside.picks.<device>` = `{"day":"2026-10-13","ids":[...],"at":"<ISO time of the draw>"}`

Two clones that set the same key to different values between syncs make `bd sync` halt with a merge conflict that needs a hand to resolve; keys per device never collide. Reading merges them: a bead is seen at the newest marker any device wrote, and a day's picks are the ones with the earliest `at` for that day, so every board settles on the same three once the syncs meet. A board draws and stores picks only when no device has any for the day yet.

- seen: `bd kv set -- beadside.seen.<device>.<id> <at>`, the id validated like every other, `at` an ISO timestamp.
- stale picks: `bd kv set -- beadside.picks.<device> <json>`, `day` as `YYYY-MM-DD`, each id validated.
- inbox state: one `bd kv list --json`, keys outside `beadside.` ignored.

These writes go through the same one-at-a-time queue as the others but keep the cached export, since no issue changed. kv writes are not in the events journal, so another device's markers show on the next read of `/api/inbox-state`; the UI rereads it when the window regains focus.

## Comment authors

bd stores whatever author a comment is written with. The board writes as its configured human (`"human": { "id": "human:alice", "name": "Alice" }` in `.beadside.json`; without it, `human:<git user.name>`). Agents write as `agent:<provider>` by running bd with `BEADS_ACTOR` set, which bd uses as the default comment author. Reading an author:

- the configured human id: human, `self`, shown as You
- `agent:<provider>`, or a bare `Claude` / `Codex` / `Gemini`: agent, named after the provider; plain `agent` is Agent
- `human:<name>`: another human
- anything else, including the shared git username older comments carry: unknown. It is never guessed to be the human.

When the note label is on a bead, the pinned note is the newest comment from the board's human, falling back to the newest unknown-author comment; an agent reply is never shown as the note.

## Search

One implementation, `server/search.ts`, serves both the http route and the CLI. Each export includes closed, deferred and parked beads and all their comments. Searches reuse text with whitespace, case and accents normalized for the lifetime of that export. The live feed and board writes invalidate the export. Without a live feed the route reuses it for at most five seconds.

The CLI can read a running board's snapshot over loopback. It sends a digest of the local store stamp, repo path and configured human in `x-beadside-search-snapshot`. The board echoes the digest only for a matching export, otherwise returning 409. If the store changed during the request, the stamp is unavailable, the board did not confirm a match, or the CLI uses an explicit config or a limit above 500, the CLI runs its own export. This keeps edits visible even before the next journal poll.

- terms are split on whitespace, `"quoted words"` stay one term; matching ignores case and diacritics
- a bead matches when every term appears somewhere in it
- ranking: exact id (full or short) first, then the whole query in the title, all terms in the title, an id containing the term, the phrase or all terms in one body field, and last terms spread across fields; ties go to the most recently updated bead
- a comment hit points at the newest matching comment

For agents, no server or browser needed:

```bash
beadside search <words> [--scope all|open|closed] [--limit <n>] [--json] [--repo <path>] [--config <path>]
```

`--json` prints a `SearchResult`. Without it, one block per hit: id, status, priority and title, then where it matched and the excerpt. Exit code 0 with or without matches, 2 for bad arguments, 1 when bd fails.

## Pictures

A bead's pictures are the image paths written in its description, notes, design, acceptance, comments and metadata: absolute, `~/…`, relative to a base, or a bare file name that one file under a folder the bead mentions answers to. Markdown and html files the bead links are read one level deep for their own images. A file is served only when, after symlinks, it is an image (png, jpg, jpeg, webp, gif, avif, at most 60 MB) under one of the roots; the page only ever sees an opaque key.

The roots are the repo plus `pictures.roots` in the config; relative references are tried against the repo, then each of `pictures.bases`, and a picture moved from one base to another at the same relative path is still found. `~/` is the home folder and a relative entry sits in the repo. Without a `pictures` block the board reads pictures from the repo alone:

```json
"pictures": {
  "roots": ["~/Pictures", "/srv/screenshots"],
  "bases": ["/srv/screenshots"]
}
```

The roots are indexed once at start (file names only, for bare-name references). Thumbnails are cached in `$XDG_CACHE_HOME/beadside/thumbs`, else `~/.cache/beadside/thumbs`.

## Config and launch

`beadside [--repo <path>] [--port <n>] [--config <path>] [--agentsview <url>|--no-agentsview] [--no-open] [--read-only]`

`--read-only` keeps every write from reaching `bd` (an allowlist of read subcommands in `server/bd.ts`), so a board can be shown over a backlog nobody should change from it.

Defaults: repo = cwd, port = the first free port from 1338 up (an explicit `--port` fails if taken), agentsview = from config or off (`null`), opens the browser. Repo name = the `bd` issue prefix (derived from the first exported id, or the folder name when the export is empty). `bd` is taken from PATH; on Windows an npm `bd.cmd` shim is followed to the `bd.exe` it wraps, and `BD_BOARD_BD=<path>` overrides the lookup on every platform.

`beadside start [same flags]` runs the board detached and returns once it listens; if one already runs for the repo it prints that url instead. `beadside stop [--repo <path>]` sends SIGTERM to the board for the repo, whether it was started with `start` or in the foreground (on Windows this ends the process outright and `stop` removes the state file). `beadside status [--repo <path>]` prints the url, exit 1 when none runs. A running board writes `{ pid, port, url, repo }` to `$XDG_RUNTIME_DIR/beadside/<sha1(repo)[:12]>.json` (`%LOCALAPPDATA%` on Windows, tmpdir when neither is set; the repo path is matched case-insensitively on Windows) and removes it on exit; a detached board logs to the matching `.log`.
