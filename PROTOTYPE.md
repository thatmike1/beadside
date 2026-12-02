# Prototype E: round 2

**The idea.** B's calm front page stays the base. What waits on you is three lanes. Beside them, one column switches between the strands (everything open, one thread per home) and What moved (this week's motion). Ready to try leaves the wall: it has a quiet mark in the masthead and a run-through view for clearing the pile in one sitting.

## What came from where

- **B (base):** the pastel palette, spacing, search, the reader, home pages, the Pictures tab, the read-only server and its guard.
- **D:** the strands, now in B's right column. They are grouped by money lane and drawn one per home. Unparented beads form one strand at the end, so B's "elsewhere" lane and the homes grid are gone, and a home's name opens its page. The Strands / What moved toggle follows D's moves/pictures toggle. What moved starts from D's feed: day groups, clock times for today and yesterday.
- **C:** an icon and a colour per home. C actually used the money-lane glyph, so these are new. Each home's colour sits inside its lane's hue, so the double taxonomy still reads, and the icon tells homes apart within a lane. They appear on strands, rows, moved entries, pictures, the reader and home pages.
- **A:** Parkinsans, used for headings, counts and every pressable control. Body text stays Figtree: at 13-15px, Parkinsans runs wide and heavy in two-line state text.

## What changed from B

- **The wall** is Decide (with asks and any quick jobs), Replies and Talk first, five rows each, then "Show all".
- **Ready to try** is a green mark in the masthead ("27 ready to try") that opens `#/try`. That view lists every try-it bead on the left and shows one on the right: its check kit, steps you can tick, its pictures, and Works / Still broken / Couldn't check / Skip. Keys: 1, 2, 3, s, j, k. A verdict moves on to the next one. On the strands, try-it beads are green diamonds just right of the knot, apart from what waits on you.
- **What moved** gives each entry a home icon, its headline as the main line, then home and title in quieter text. The time and who said it sit on the right, with a tag for done, your call, reply, ready to try, talk or in progress. Rules separate entries, no hover needed.
- **Thoughts** come in two columns: "In your words" and "Written down by an agent", each with its own icon. The rule: an `agent:*` author means an agent filed it. ChatGPT captures count as yours, since he dictated them. No author means typed by you. For the shared git names on older beads (plain git user names, which agents also used), an empty description means typed by you, and a written one counts as likely an agent. Comment authors were not used: some agent reports are stored as `human:mike`. No open thought carries `quick-capture` today.
- **Pressables** (tabs, the toggle, Show all, verdicts, chips, Send, Close) have a hard 2-3px shadow. A press moves the control into its shadow; hover only tints the face. The current page and a toggle that is on are filled and stay raised on a pale shadow, so they keep the size of their neighbours and never look pressed. The shadow is its own layer that stays still while the control moves, so only transforms animate. Under reduced motion the shadow just goes while pressed. Rows and text blocks have no card look; the reader's latest update is a passage with a rule, not a card.
- **Fonts** are self-hosted with `@fontsource-variable`. There are no CDN links left.

## Round 2.1 (after the first try)

- **Masthead:** the wordmark is gone; the front page tab is labelled "beadside". Tabs come first, counts lead ("39 Thoughts", "27 ready to try"), every control is 38px tall on whole pixels, and the search box shares their border and corner without a shadow.
- **Front page, wide:** from 1880px of view width the page fits the screen. The strands or What moved scroll inside their column, and each lane fills the same height with as many whole rows as fit, Show all at its foot. Narrower, the three lanes share one height with five rows each.
- **Pictures:** home and time sit on one line above each picture, so pictures line up across a row.
- **Reader:** the order is latest update, What it is (open, long ones clamped with a fade and "Show all of it"), pictures, asks, the note box, then earlier updates. Anything that opens has a chevron and says how many more words it holds, and grows open instead of jumping.

## Cut

B's homes grid and its elsewhere lane (the strands do that job now), and the Ready to try lane on the wall.

## Writes

The guard is unchanged: `BeadsClient` with `readOnly: true` refuses every write before bd spawns (`server/readonly.test.ts`). Note, verdict, snooze, close and capture answer "Prototype: not saved".

## Run

```bash
pnpm run proto        # builds the ui, serves it read-only over ~/git/ccChat-general
```

Then open http://127.0.0.1:4445/ . `pnpm run proto:server` skips the build.

## Next

- Let `.beadside.json` name a home's icon, since the keyword rules are a guess.
- Store run-through verdicts for real, and mark a reply as seen when it is opened.
- Dark mode.
