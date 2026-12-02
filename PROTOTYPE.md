# Prototype B: the front page

**The idea.** Beadside opens on one page that answers three questions in order: what waits on you, what moved, and where everything lives. Every bead is shown by its live state (the headline of its newest comment, the sentence agents already write for you), not by its title alone, so you can skim the backlog without opening anything.

## What it shows and what it hides

- **A one-line statement** on top: "9 calls and 11 replies wait on you", the counts in their lane colours, the quieter counts under it.
- **The wall**: pastel lanes edge to edge, colour meaning "this wants you". Decide (`needs-mike` and open asks) and Replies (an agent answered your note, minus the ones your boards already marked seen in `bd kv`) are loud. Ready to try and Talk first sit beside them, a shade quieter, as the contract asks. Each lane shows 7, then "Show all".
- **Moved lately**: the newest update on each bead in the last five days, by day, in the agent's own words, your own notes left out.
- **Homes**: the 25 epics in their money lanes (income, job-hunt, infra, fun, life), each with its open count, its latest headline, how many want you, and small pictures. A home page splits its beads into Wants you, Being worked on, Open, When you have a minute, Parked, and Done this month (folded), with a picture grid beside them. Any bead with children opens as a home.
- **Search** is the masthead: press `/` or just start typing anywhere. Results come back as two columns, Open and Done, with the matched words marked and where they matched ("in a comment by Claude, 16 Nov"). It uses the same ranking as `beadside search`.
- **The reader** slides in from the right (beside the page on the ultrawide, over it at 1440): latest update first and big, pictures, the ask or the try-it checklist with its verdict buttons, the note box, then "What it is" and earlier updates folded to their headlines.

Hidden: priority numbers, issue types, label chips (labels are one line of small print in the reader), status and priority controls, the stale filter and keep, due re-dating, sessions from AgentsView, memory lines, the comment-order and font toggles, dark mode.

## Pictures

The server finds every image path a bead's description, notes, comments and kit name: absolute, `~/`, relative to ccChat-general, moved to ccChat-attic at the same path, or a bare file name that one file under a folder the bead mentions answers to. It follows markdown and html files the bead links one level deep. 150 pictures across 36 beads resolve today (plus linked-file ones in the reader). Pictures written into the bead show as a thumbnail on its row and in its home; linked-file pictures appear only in the reader, since they are often loosely related. There is a Pictures tab that lays every one out newest first, so a bead can be found by what it looked like. Files are served by opaque key only, image extensions only, real paths under the four allowed roots, through cached WebP thumbnails made with ImageMagick.

## Cut, and why

Stale picks and keep (they wrote to kv and moved `updated_at`, and the five-day feed plus homes sorted by activity show what is going quiet), due-date re-dating (20 beads have a due date), priority and label editing (agents own those), sessions and memory joins (noise in the reading pane), the separate inbox/board/stale/try tabs (one page now), the capture box on the main page (it lives on the Thoughts tab), the dark theme and font switch (time).

## Writes

`BeadsClient` takes `readOnly: true` and refuses every bd subcommand outside a read allowlist before anything spawns (`server/readonly.test.ts`). The prototype server will not start without it. Note, verdict, ask answer, snooze, close and capture stay clickable and answer "Prototype: not saved. The board is read-only."

## Run

```bash
pnpm run proto        # builds the ui, serves it read-only over ~/git/ccChat-general
```

Then open http://127.0.0.1:4442/ . `pnpm run proto:server` skips the build.

## If Mike picks it

Write the note, verdict and capture routes for real (they exist in today's server), bring dark mode back, mark replies seen when opened, add keyboard movement through the wall, and decide whether linked-file pictures belong on rows too.
