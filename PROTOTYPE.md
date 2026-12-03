# Round 3

This branch replaces master's inbox-and-index layout with a front page built around one question: what waits on you. It reads and writes the same beads store as master, through the same server, guard and `bd` calls.

## What is on screen

- **Front page.** A sentence that counts what waits on you, with a chart beside it on a wide screen: every waiting bead as one tile in its lane's colour, piled by how long it has waited (days this week, weeks before it, today on the right). A wait is dated by something no edit moves: the comment that asked, the reply, the ship date; a bead with none of those is dated by the day it was filed, and the chart says filed. Then three lanes: **Decide** (calls only you can make, open asks and quick jobs), **Replies** (an agent answered your note) and **Talk first** (the waiting labels that open with a conversation). Beside them, one column switches between **Strands**, every open bead drawn as one thread per home and grouped by lane, and **What moved**, the week's activity by day. Any lane or the column can be maximized to fill the window. The lane's columns and text size then grow to use the room.
- **Reader.** It opens beside whatever you are looking at, in this order: latest update, what it is, pictures, asks, the note box, earlier updates. Manage (status, priority, due, labels) sits behind the gear in its top bar. While the rest of the bead loads, the reader already has its final shape: what the board knows (why it waits, the latest update, an open question, a check to try) shows at once, and grey blocks the size of the description and the note box hold the rest, so nothing moves when it arrives.
- **Ready to try** (`#/try`, the green mark in the masthead): one check at a time with Works, Still broken, Couldn't check and Skip. Keys `1` `2` `3` `s` `j` `k`.
- **Thoughts**: open thoughts in two columns, what you wrote or dictated, and what an agent filed.
- **Pictures**: every picture the beads point at, newest first.
- **Loose ends** (linked under the statement): what is due this week and the day's three stale beads, each settled in one click (re-date, keep, snooze 4w, close).
- **Search**: start typing anywhere. `/` focuses the box and `Esc` clears it.
- **Keys**: `Esc` closes the topmost thing only, in one order: the lightbox, the settings panel, the reader, the search words, a maximized panel. A view's own keys stay quiet while any of those sits over it.
- **Old links**: `#<short id>` and `#<full id>`, the forms master writes, open the bead in the reader.

Every write shows a toast, with undo where an inverse exists. It refreshes the board, which a live stream also keeps current when the beads store has the events journal on.

## Run

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm exec tsx server/main.ts --repo /path/to/beads-repo --port 4447 --no-open
```

Add `--read-only` to show a real backlog safely: every write is refused before `bd` runs. `pnpm run e2e` presses every write against a fresh store under `~/.cache/beadside-e2e`.

## Settings

The sliders button in the masthead's far corner opens per-browser settings, stored under the localStorage key `beadside.settings`:

- **Paper**: Light, Dark or System (follows the system's setting), grain (0 to 100), an optional colour field behind the page (peach, lime, cobalt, overprint) and its strength.
- **Front page**: how long things have waited, the chart beside the headline: Show or Hide. It shows only where the headline leaves it room to read.
- **Motion**: Full, Calm (fades only, nothing travels) or Off. When the system asks for reduced motion, Full acts as Calm.

## Config added this round

Beside master's `.beadside.json` keys:

```json
"pictures": { "roots": ["~/Pictures"], "bases": ["~/Pictures"] },
"quickJobs": { "label": "quick-job" },
"capture": { "labels": ["idea"], "via": { "agent:pocket": "Pocket" } }
```

- `pictures`: folders outside the repo that beads may point at. Relative paths are read against `bases` after the repo. Thumbnails need ImageMagick.
- `quickJobs`: beads carrying this label join Decide. Without the block, nothing is treated as a quick job.
- `capture.via`: assistants that file thoughts you dictated under their own author id. Their beads count as yours, with the assistant's name beside them.

## Not built

- Master's font switch.
- Master's list keys (`j`/`k` on the board, `c`, `n`, `m`, `h`/`l`, `?`). Only search, `Esc` and the run-through keys remain.
- Configured home icons. A home's icon comes from generic words in its title, or from a spare set in a stable order.
- A setup wizard for a backlog without labels.
- Squircle corners in Firefox under a 6px radius, on circles and pills, on the strand tooltip (a clip would cut its soft shadow), and on a plain list row's hover tint. Those keep plain corners.
