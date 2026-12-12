// the board's wire types, shared by the server (server/board.ts, server/app.ts) and the ui

export type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'

/** why a bead waits on you, strongest first; one kind per bead */
export type WaitKind = 'decide' | 'ask' | 'reply' | 'quick' | 'try' | 'talk'

/**
 * what `waitAt` really is: `asked` the newest comment not his (the one that asked), `answered` an
 * agent's reply to his note, `shipped` the check's ship date, `filed` the day the bead was written
 * down, when nothing later says when it started to wait
 */
export type WaitFrom = 'asked' | 'answered' | 'shipped' | 'filed'

export type Who = 'you' | 'agent' | 'other'

/**
 * who wrote a bead down. `you`: typed by you. `via`: your own capture, written up by
 * the assistant you dictated it to (an author named in `capture.via`). `agent`: an agent filed it
 * from a conversation or its own work. `unsure`: the shared git name, with a written description
 */
export interface FiledBy {
  kind: 'you' | 'via' | 'agent' | 'unsure'
  /** Claude, Codex, ChatGPT; empty for you */
  name: string
}

/** one picture a bead points at, served by key from /api/pictures/<key> */
export interface PictureRef {
  key: string
  /** the file name, for alt text and captions */
  name: string
  /** where the bead mentions it: description, notes, a comment, or a file the bead links */
  from: string
  /** when the mention was written */
  at: string
}

/** a comment cut to the one sentence you read first */
export interface StateLine {
  who: Who
  /** display name: You, Claude, Codex… */
  name: string
  at: string
  headline: string
  /** true when the comment has more than its headline */
  more: boolean
}

/** the agent comment that answered the human's latest note */
export interface ReplyMark {
  at: string
  /** the agent's display name */
  name: string
}

export interface BeadSummary {
  id: string
  /** the id without the repo prefix, `1x78.1` */
  short: string
  title: string
  status: Status
  /** 0 is highest */
  priority: number
  type: string
  labels: string[]
  /** bd's due date, ISO, or null */
  due: string | null
  /** bd's defer date, ISO, or null: a snooze ends then */
  defer: string | null
  /** who holds the bead (bd's assignee), or null. a close from the board drops another holder's claim, and its undo puts it back */
  assignee: string | null
  /** the day a stale bead was last kept (`kept_at` metadata), or null */
  kept: string | null
  /** the money-proximity lane label, own or the parent's */
  lane: string | null
  parent: string | null
  created: string
  updated: string
  closed: string | null
  /** the newest comment: the bead's live state */
  latest: StateLine | null
  /** the description's first sentence, for beads with no comments yet */
  lead: string
  /** the description's size, for the reader's placeholder while the detail loads */
  descSize: { chars: number; blocks: number }
  /** the open ask and the check to try, as the detail has them, for a bead with either; null otherwise */
  cards: { tryKit: TryView | null; ask: AskView | null; clearable: string[] } | null
  wait: WaitKind | null
  /**
   * the newest agent comment after the human's latest note, seen or not. `wait` is `reply` only
   * while it is unseen; opening the bead marks it seen with `markSeen(id, reply.at)`
   */
  reply: ReplyMark | null
  /** true once any device marked `reply` seen */
  replySeen: boolean
  /** when it started waiting, as far as the data says: a moment no edit moves. `waitFrom` says which */
  waitAt: string | null
  waitFrom: WaitFrom | null
  /** for an ask, the question */
  question: string | null
  thought: boolean
  /** open and carrying the try-it label, snoozed or not; `wait` says whether it waits now */
  readyToTry: boolean
  /**
   * snoozed: bd's deferred status, or a defer date still ahead. a snoozed bead waits on nobody and
   * is not ready to try until it wakes, as on master
   */
  snoozed: boolean
  /** for a bead ready to try, when its check shipped (ISO), read from the kit; null when it says nothing a date can be read from */
  shipped: string | null
  /** for a bead ready to try, the check's own title from its kit, so a heading never swaps when the kit loads */
  tryTitle: string | null
  /** the version of the check displayed, sent back with a verdict */
  tryRevision: string | null
  /** who wrote the bead down, from created_by and, when that is a shared name, the text */
  filedBy: FiledBy
  /** your note an agent has not read yet (it carries note.addLabel) */
  unreadNote: boolean
  pictures: PictureRef[]
  pictureTotal: number
  children: number
  openChildren: number
  comments: number
}

export interface LaneInfo {
  label: string
  note: string
  glyph: string
  color: string
}

export interface BoardPayload {
  generated: string
  repo: string
  /** the human's display name */
  human: string
  /** true when the server refuses every write (`--read-only`) */
  readOnly: boolean
  /** true while the server follows the store's journal and pushes changes on /api/events */
  live: boolean
  lanes: LaneInfo[]
  beads: BeadSummary[]
}

export interface CommentView {
  id: string
  who: Who
  name: string
  at: string
  headline: string
  /** the rest after the headline, markdown */
  rest: string
  text: string
}

export interface LinkView {
  /** how this bead relates: part of, contains, blocks, blocked by, related, superseded by… */
  kind: string
  id: string
  title: string
  status: Status
}

export interface KitStep {
  id: string
  title: string
  note: string | null
}

/**
 * one thing a check hands you. link: `href` opens. copy and path: `value` is what the copy button
 * copies (a path's `href` is a web address beside it, when the kit gives one). spec: a fact.
 * qr: `value` is the text the code carries. image: `value` is the kit's src, `href` what the page
 * can load (a web address, or the server's /api/tries/:id/image/:n), null when it cannot
 */
export interface KitItem {
  type: 'link' | 'copy' | 'path' | 'spec' | 'qr' | 'image'
  label: string
  value: string
  href: string | null
}

/** the last verdict a check got, as the verdict route stores it */
export interface TryLastView {
  result: 'works' | 'broken' | 'cant'
  at: string
  note: string | null
}

export interface TryView {
  /** open and carrying the try-it label: the verdicts are offered. otherwise read-only, with `last` */
  live: boolean
  title: string
  app: string | null
  /** why the check matters */
  why: string | null
  /** what the agent already checked itself */
  verified: string | null
  expect: string | null
  /** when it shipped, ISO; null when the kit gives nothing a date can be read from */
  shipped: string | null
  /** what follows the date in the kit's shipped value, usually a commit */
  commit: string | null
  steps: KitStep[]
  kit: KitItem[]
  /** the verdict given last time, so a couldn't-check shows when you come back */
  last: TryLastView | null
}

export interface AskView {
  /** open and unanswered on an open bead: an answer is offered. otherwise read-only */
  live: boolean
  /** the bead is closed */
  closed: boolean
  question: string
  options: { k: string; sub: string | null }[]
  lean: string | null
  why: string | null
  /** what was decided, once answered */
  answered: { text: string; at: string; by: string } | null
}

/** when an agent session read the human's latest note: the note flag came off, or an agent replied */
export interface NoteReadView {
  at: string
  who: Who
  name: string
  /** label: the flag's removal in bd's audit events; reply: the first agent comment after the note */
  source: 'label' | 'reply'
}

/** an agent session that mentions the bead (AgentsView, when configured) */
export interface SessionView {
  session_id: string
  title: string
  prompt?: string
  day: string
  modified: string
  agent: string
  url: string
}

/** a line in the notes folder that mentions the bead */
export interface NoteLineView {
  file: string
  line: number
  excerpt: string
}

export interface BeadDetail {
  summary: BeadSummary
  description: string
  notes: string
  design: string
  acceptance: string
  closeReason: string
  comments: CommentView[]
  links: LinkView[]
  pictures: PictureRef[]
  /** picture references in the text that point at no file this machine can serve */
  missing: string[]
  /** raw reference as written in the text → picture key, for markdown images */
  refs: Record<string, string>
  tryKit: TryView | null
  ask: AskView | null
  /** labels a note offers to clear that this bead carries (`note.offerToClear`), for the note box's toggle */
  clearable: string[]
  /** when the human's latest note was read; null while it is unread or there is none */
  noteRead: NoteReadView | null
  /** null when no AgentsView is configured or it did not answer */
  sessions: SessionView[] | null
  /** lines in the notes folder (`notesDir`) that mention the bead */
  noteLines: NoteLineView[]
}

export interface SearchHitView {
  id: string
  title: string
  status: Status
  /** where the best match sits */
  field: 'id' | 'title' | 'description' | 'notes' | 'comment'
  /** every field that matched */
  fields: ('id' | 'title' | 'description' | 'notes' | 'comment')[]
  excerpt: string
  comment: { name: string; at: string } | null
  score: number
}

export interface SearchPayload {
  query: string
  terms: string[]
  total: number
  hits: SearchHitView[]
}

/** what a write answers on a board started with --read-only */
export interface WriteRefusal {
  error: string
  readOnly: true
}

/**
 * the fields of a bead's summary that the bead decides on its own (no parents, no lanes): what a
 * note, an answer or a verdict answers with as `waits`, so the board shows the outcome at once
 */
export type WaitFields = Pick<
  BeadSummary,
  'id' | 'status' | 'labels' | 'wait' | 'waitAt' | 'waitFrom' | 'question' | 'reply' | 'replySeen' | 'unreadNote' | 'readyToTry' | 'snoozed' | 'assignee'
>
