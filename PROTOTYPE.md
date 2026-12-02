# Prototype D: strands

The backlog is drawn as strands: one thread per home, one bead per open bead, and a yellow field that holds everything whose next move is yours. Yellow means "your move" wherever it appears, so the page answers "what waits on me" before you read a word, and the 250 open beads take one screen instead of 250 rows.

## Where the look came from

The taste brief (`pnpm run brief` in uncharted), not a house style. From the pages rated love: colour that means something and runs edge to edge, tape labels and hard offset shadows (the sorting wall), and zones side by side under one plain sentence that states the live condition (home base, the hub). The palette follows the notes on other pages: purples and yellow were the colours called out as liked, lime as getting old, black text on white as nothing special. Drawing each item as a dot that carries real state comes from the one triage page that worked. Display face is Stack Sans Notch (a love in font tinder), body is Figtree at 435, mono only for ids. No cards, no all-caps labels, no departure board.

## What it shows

- **Yours** (yellow, left): search, a hung count, then four groups. Answer and Replies in full; Ready to try and Talk it through fold to four rows each. Every row leads with the first sentence of the bead's newest comment, which is its state.
- **Strands** (lilac): the board's lanes, a thread per home (epic). Left of the knot, filled, is yours; a ring is open; a ring with a centre is in motion; a small dot is a thought or snoozed. Hover a bead for its title, click to read it, click a home's name for its list.
- **List**: what moved (newest comment per bead, by day), one home's beads, the beads with pictures, or search results. On the ultrawide the strands keep their own zone beside it; at 1440 they share one zone behind three tabs.
- **Reader**: the standing sentence first (on yellow when it is your move), then pictures, the check for a try-it bead, the description folded, older comments as one-line headlines that open on click, and the note box.

Hidden by default: closed beads, thoughts and snoozed beads (dots on a strand, folded groups in a home), everything past the headline of a comment.

## Pictures

A bead's pictures are the image paths written in its description, notes and comments, the images inside markdown or html files it links, and the screenshots in a folder it links (those are marked as such). They show as a thumbnail on every row, inside the bead on its strand, as a contact sheet under Pictures (closed beads included), and beside the text in the reader with a full-size viewer. The server serves image files only, from the repo, its attic, `~/Pictures` and T3's attachments, after resolving symlinks and `..`.

## Cut, and why

- Inbox, board, stale and try tabs: one screen replaces them.
- Stale picks, keep, due re-dating, priority and label editing, pinning: agents do these; you asked for less.
- Quick capture: home base's capture line already does it.
- Hub asks, AgentsView sessions and memory lines in the detail: rarely read, always loading.
- Dark mode, font toggle, comment order toggle, key hint panel, the phone layout: out for the prototype. Keys left: `/` search, `j` `k` walk rows, `Esc`.
- Seen markers in `bd kv`: read from there, new ones stay in this browser.

Send note, Snooze, Close and the three try verdicts are real buttons that reach the server and come back "prototype: not saved".

## Run it

```
pnpm run proto
```

Builds, then serves http://127.0.0.1:4444/ over `/home/thatmike1/git/ccChat-general`, read-only: the bd client refuses everything except `export`, `show`, `history`, `kv list`, `events tail` and reading comments, before anything is spawned (`server/read-only.test.ts`). It does not touch the running board or its state file.

## If you pick it

1. Put the writes back behind the same client (note first, then the try verdicts), and decide whether Snooze and Close stay.
2. Thumbnails: pictures are served full size; a resized cache would make the contact sheet instant.
3. Dark palette and a phone layout, both missing here.
4. A motion pass: beads sliding along the thread when one becomes yours.
5. Let `.beadside.json` name the lane inks and the picture folders, so other repos get the look.
