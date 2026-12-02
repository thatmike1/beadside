# Prototype A: the wall

**The idea.** The backlog is a wall of full-height lanes, each one an answer to a question you bring to it: what wants me, what can I try, what needs a talk, what moved, where does it live. A bead is never a row of fields: it is its title plus the one sentence that says where it stands (the headline of its newest comment), and it opens on a sheet that slides out right beside the lane you picked it from.

Run it from the worktree root: `pnpm run proto`, then open http://127.0.0.1:4441/ (loopback only, read-only, over `/home/thatmike1/git/ccChat-general`).

## What it shows

- **wants you** (coloured): a stored decision with its answer chips, beads flagged `needs-mike`, anything due within a week, and agent replies to your notes from the last 7 days. The number in the header is the whole answer to "what waits on me".
- **ready to try** and **to talk through** (coloured): `try-it` beads grouped by app, `talk-first` beads grouped by shape. Titles only. On a narrow window they fold to spines.
- **what moved** (grey): beads that moved in the last three days, newest first, each row leading with the sentence, the title under it. Finished beads appear here too, marked done.
- **homes** (grey): the epics, grouped by money lane, with an open count and when each last moved. Picking one lays it out on the stage: moving now, open, parked and done.
- **the stage**: until a home is picked it is a picture wall, the newest pictures any bead points at.
- **search**: top left, key `/`. It searches every bead, closed ones too; arrow keys walk the results and the bead previews live beside them. With an empty box it lists what you opened lately.

Colour means a lane wants you; grey lanes only inform.

## What it hides

Closed beads (search, a home's "done" fold and the moved lane are the ways in), deferred beads (a "parked" fold), random thoughts (one line under homes), priorities, types, assignees, dependency counts and most labels (one muted line at the foot of a bead), and the epics as rows of their own.

## Grouping

Homes (epics) are the only place hierarchy shows. The money lanes are a small coloured dot and a heading in the homes lane, not a level you click through. Everything a flag says about whose move it is became a lane.

## Pictures

The server reads image paths out of descriptions, notes, comments, check kits and the markdown or html files a bead links, and tries them against the repo, the attic beside it, `~/Pictures` and the T3 attachments folder (relative paths also against folders the bead names). They show as a thumbnail on the row, a rail beside the bead's text, a strip under the comment that named them, faces on a home, and the picture wall. A click opens the full image; arrow keys move between a bead's pictures. Paths that do not resolve are counted and listed under a fold, never hidden silently. Thumbnails are made with ImageMagick into `~/.cache/beadside-proto-a/thumbs`.

## Read-only

`BeadsClient` takes `readOnly`. Each write method refuses on its first line, `run()` lets through only an allowlist of exact read shapes, the spawn wrapper checks the same list again and passes bd's own `--readonly`. Note, verdict, answer, close and park stay clickable and answer "prototype: not saved". Seen markers and recents live in the browser's localStorage, so nothing touches `bd kv`. `server/readonly.test.ts` proves it, with the picture path checks.

## Cut, and why

- Inbox, board and stale tabs: replaced by the lanes. The stale picks, keep and snooze verbs went with them; they were a second triage job on top of the first.
- Seen markers and stale picks in `bd kv`: writes. Seen state is per browser here.
- Live push over the events journal: the page asks again every 20 s and the server re-reads only when the store changed.
- Editing priority, labels, pins and due dates; quick capture; AgentsView sessions and memory lines on a bead; the "read by" marker; dark mode; the font switch; the phone layout; the CLI (`beadside search`, start, stop) and systemd units.

## If you pick it

Wire the writes back (note, verdict, answer, close, park), then seen markers through `bd kv`. Bring back dark mode and live push. Link bead ids inside text. Let a lane be reordered or hidden for good. Decide whether the picture wall earns the stage or the stage should open on the home that moved last.
