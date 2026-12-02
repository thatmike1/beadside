// the prototype's wire types, shared by the server (server/proto) and the ui

export type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'

/** why a bead waits on Mike, strongest first; one kind per bead */
export type WaitKind = 'decide' | 'ask' | 'reply' | 'quick' | 'try' | 'talk'

export type Who = 'mike' | 'agent' | 'other'

/**
 * who wrote a bead down. `you`: typed by Mike himself. `via`: Mike's own capture, written up by
 * the assistant he dictated it to (ChatGPT through the everything app). `agent`: an agent filed it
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

/** a comment cut to the one sentence Mike reads first */
export interface StateLine {
  who: Who
  /** display name: Mike, Claude, Codex… */
  name: string
  at: string
  headline: string
  /** true when the comment has more than its headline */
  more: boolean
}

export interface BeadSummary {
  id: string
  /** the id without the repo prefix, `1x78.1` */
  short: string
  title: string
  status: Status
  type: string
  labels: string[]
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
  wait: WaitKind | null
  /** when it started waiting, as far as the data says */
  waitAt: string | null
  /** for an ask, the question */
  question: string | null
  thought: boolean
  /** who wrote the bead down, from created_by and, when that is a shared name, the text */
  filedBy: FiledBy
  /** Mike's note an agent has not read yet (from-mike) */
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
  human: string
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

export interface KitItem {
  type: string
  label: string
  value: string
  href: string | null
}

export interface TryView {
  title: string
  app: string | null
  expect: string | null
  steps: KitStep[]
  kit: KitItem[]
}

export interface AskView {
  question: string
  options: { k: string; sub: string | null }[]
  lean: string | null
  why: string | null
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
}

export interface SearchHitView {
  id: string
  field: 'id' | 'title' | 'description' | 'notes' | 'comment'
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

/** what a write answers in the prototype */
export interface NotSaved {
  error: string
  prototype: true
}
