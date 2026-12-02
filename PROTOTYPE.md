# Prototype C: the wall of latest words

**The idea.** A bead is shown by its newest headline, the one-sentence state every agent comment opens with, instead of its title; the title drops to small print underneath. You read the backlog like a week of news: what wants you first, then what moved each day, newest first, and it ends ("that is the week") instead of listing all 271 open beads.

## What it shows and what it hides

- **Want you**: answers to your notes you have not opened, `needs-mike` calls and anything due within a week. The newest nine are tiles; the rest sit under them one line each. Opening a bead marks its answer read (in this browser's localStorage, never in bd).
- **The week**, one band per day: open beads that moved that day as tiles, closed ones folded to one line each under them.
- **Hidden from the wall**: every open bead that did not move in seven days (149 today), epics, random thoughts. They are one click away by home, by picture or by search, never deleted from view.
- The shelves that wait on you but are not today's job (ready to try, talks to have, random thoughts, answered and closed) and the two pinned beads are one line of links under "want you".

## Grouping

By **time** on the wall, by **home** (the epic a bead lives under, found by walking up `parent-child` edges) on the Homes page, which lists the 26 homes busiest first with each one's latest word and a strip of its pictures. Money lanes stay only as a small coloured glyph from `.beadside.json`.

## Pictures

The server reads image paths out of descriptions, notes and comments (markdown images and bare paths), resolves them against ccChat-general, ccChat-attic, `~/Pictures` and the T3 attachments folder, and also by folders the bead names and a basename index of those roots. 141 pictures resolve today. A bead's newest picture leads its tile; the reading sheet shows all of them, the first large, with a lightbox; a **Pictures** page is a contact sheet of all 141 by month, so a bead can be found by the screenshot you remember. Thumbnails are made with `sharp` (phone photos are 6-8 MB). Paths that do not resolve are listed as "not on this machine".

## The reading sheet

Slides over the page (`j`/`k` step through the page's order, `esc` closes): latest word in big type, the rest of that comment, pictures, then the earlier thread newest first, each folded to its first line, and the description last under "what it was filed as". Note, close, snooze and the try-it verdicts are on the right; in the prototype each answers "prototype: not saved".

## Cut

The lane board, the inbox as a separate view, stale picks (they wrote `bd kv`), due re-dating, priority and label editing, AgentsView sessions and memory-note joins in the detail, the read-by marker from `bd history`, dark mode and the font toggle, the live events follower (the wall re-reads `bd export` at most every 20 s and refetches every minute), the phone layout beyond a basic one-column fallback. They are noise for the four daily jobs (find, see what waits, read the state, leave a note) or need writes.

## Read-only

`BeadsClient.run` refuses any `bd` call outside a read allowlist (`export`, `show`, `list`, `search`, `history`, `comments <id>`, `kv get|list`, `events tail` without `--follow`, ...) before it spawns, when built with `readOnly: true`; the prototype server will not start without it. Write routes call the real client methods, so the guard is what stops them. Proof: `server/readonly.test.ts`, and a note sent from the browser came back "refused: bd comments add" with no comment on the bead.

## Run

```
pnpm run proto        # builds the ui, serves http://127.0.0.1:4443/ over ~/git/ccChat-general
```

Screenshots stay off this public repo (they show the real backlog): `/home/thatmike1/git/beadside-proto/c-shots/` on the desktop.

## If Mike picks it

Put the writes back behind the same routes and store "read" markers in `bd kv` as today; decide whether 21 things wanting him is honest or whether old `needs-mike` labels need a sweep (some are stale); add a per-home "since you last looked" count; dark mode; the phone layout; a way to pin a quiet bead onto the wall.
