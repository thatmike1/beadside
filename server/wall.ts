// the wall: one read of the ledger turned into the few things the page shows. a bead is reduced
// to its title and its live state, which is the headline of its newest comment.
import { classifyAuthor, type HumanIdentity } from './authors'
import type { Comment, Issue, IssueWithComments, Status } from './bd'
import type { ResolvedBoardConfig } from './config'
import type { BeadPictures, PictureFinder, TextPart } from './pictures'

export interface State {
  /** one sentence: the newest comment's headline, the close reason, or the description's lead */
  text: string
  at: string
  /** who said it, for display: Mike, Claude, Codex… */
  by: string
  kind: 'human' | 'agent' | 'unknown'
  source: 'comment' | 'closed' | 'description' | 'none'
}

export interface Card {
  id: string
  short: string
  title: string
  status: Status
  type: string
  /** the money-proximity lane label, or null */
  lane: string | null
  /** the epic this bead lives under */
  home: string | null
  /** flags the wall reads: needs-mike, from-mike, try-it, talk-first, queue, quick-job, random-thought */
  flags: string[]
  state: State
  /** when anything last happened: newest comment, close, or creation */
  moved: string
  comments: number
  /** the newest picture, already allowed, and how many there are */
  thumb: string | null
  pictures: number
  due: string | null
  deferUntil: string | null
  /** an agent answered the human's latest note, and when */
  reply: { at: string; by: string } | null
  /** the try kit's app and what to expect, on a try-it bead */
  tryApp: string | null
  tryExpect: string | null
  /** `explore`, `decide` or `grill`, from a talk-first bead's `shape:` line */
  shape: string | null
  /** a hub decision stored on the bead */
  ask: { question: string; lean: string | null; options: { k: string; sub: string }[]; why: string | null } | null
}

export interface Home {
  id: string
  title: string
  lane: string | null
  open: number
  moving: number
  closed: number
  moved: string
  /** up to four pictures from its beads, newest first */
  faces: { path: string; bead: string }[]
}

export interface WallPicture {
  path: string
  name: string
  at: string
  bead: string
  /** the bead's title, since a finished bead is not among the cards */
  title: string
}

export interface Wall {
  generatedAt: string
  repo: string
  human: string
  lanes: { label: string; note: string; color: string }[]
  /** every bead that is not closed, plus closed ones that moved in the last two weeks */
  cards: Card[]
  homes: Home[]
  /** the newest pictures across the whole ledger, closed beads included */
  pictures: WallPicture[]
  counts: { open: number; closed: number; total: number }
}

export interface Indexed {
  wall: Wall
  byId: Map<string, IssueWithComments>
  cards: Map<string, Card>
  pictures: Map<string, BeadPictures>
  parent: Map<string, string>
  children: Map<string, string[]>
}

const FLAG_LABELS = ['needs-mike', 'from-mike', 'try-it', 'talk-first', 'queue', 'quick-job', 'random-thought', 'quick-capture']
const RECENT_CLOSED_MS = 14 * 24 * 3600 * 1000

/** the id without its repo prefix: `ccChat-general-1x78.1` gives `1x78.1` */
export function shortId(id: string): string {
  const base = id.replace(/(\.\d+)+$/, '')
  const cut = base.lastIndexOf('-')
  return cut > 0 ? id.slice(cut + 1) : id
}

/** markdown markers off a line, so a headline reads as a sentence */
function plain(line: string): string {
  return line
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * the headline of a comment: its first line, which the repo's convention writes as one plain
 * sentence for the reader. a first line that runs on is cut at its first sentence end.
 */
export function headline(text: string, max = 260): string {
  const first = text.split('\n').find((line) => line.trim() && !/^[-=*_]{3,}\s*$/.test(line.trim())) ?? ''
  const line = plain(first)
  if (line.length <= max) return line
  const stop = line.slice(0, max).search(/[.!?](?=\s+[A-Z0-9"'(])/)
  if (stop > 60) return line.slice(0, stop + 1)
  return `${line.slice(0, max - 1).replace(/\s+\S*$/, '')}…`
}

/** what follows the headline, or '' when the comment is only its headline */
export function afterHeadline(text: string): string {
  const lines = text.split('\n')
  const first = lines.findIndex((line) => line.trim() && !/^[-=*_]{3,}\s*$/.test(line.trim()))
  if (first < 0) return ''
  const firstLine = plain(lines[first]!)
  const head = headline(text)
  const rest = lines.slice(first + 1).join('\n').trim()
  // a long first line was cut at its first sentence; the remainder of that line leads the rest
  if (head.endsWith('…')) return [lines[first]!.trim(), rest].filter(Boolean).join('\n\n')
  if (head.length < firstLine.length) return [firstLine.slice(head.length).trim(), rest].filter(Boolean).join('\n\n')
  return rest
}

function newest(comments: readonly Comment[]): Comment | null {
  let last: Comment | null = null
  for (const comment of comments) if (!last || comment.created_at >= last.created_at) last = comment
  return last
}

export function stateOf(entry: IssueWithComments, human: HumanIdentity): State {
  const { issue, comments } = entry
  const last = newest(comments)
  const closedAt = typeof issue.closed_at === 'string' ? issue.closed_at : null
  if (closedAt && issue.status === 'closed' && (!last || closedAt > last.created_at)) {
    const reason = (issue.close_reason ?? '').trim()
    // bd's default reason says nothing; the last comment says more when there is one
    if (reason && !/^closed$/i.test(reason)) {
      return { text: headline(reason), at: closedAt, by: 'closed', kind: 'unknown', source: 'closed' }
    }
    if (!last) return { text: 'Closed.', at: closedAt, by: 'closed', kind: 'unknown', source: 'closed' }
  }
  if (last) {
    const by = classifyAuthor(last.author, human)
    return { text: headline(last.text), at: last.created_at, by: by.name, kind: by.kind, source: 'comment' }
  }
  const lead = headline(issue.description.replace(/^(?:shape|prep|runs on):.*$/gim, ''))
  if (lead) return { text: lead, at: issue.created_at, by: '', kind: 'unknown', source: 'description' }
  return { text: '', at: issue.created_at, by: '', kind: 'unknown', source: 'none' }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

function askOf(issue: Issue, key: string | null): Card['ask'] {
  if (!key || issue.status === 'closed') return null
  const raw = record(record(issue['metadata'])?.[key])
  const question = text(raw?.['question'])
  if (!raw || !question || raw['answered'] || raw['answer']) return null
  const options = Array.isArray(raw['options'])
    ? raw['options'].flatMap((option) => {
        const k = text(record(option)?.['k'])
        return k ? [{ k, sub: text(record(option)?.['sub']) ?? '' }] : []
      })
    : []
  return { question, lean: text(raw['lean']), options, why: text(raw['why']) }
}

/** every piece of a bead's text that may name a picture, with when it was written */
export function textParts(entry: IssueWithComments): TextPart[] {
  const { issue, comments } = entry
  const parts: TextPart[] = [{ from: 'description', text: issue.description, at: issue.created_at }]
  for (const key of ['notes', 'design', 'acceptance_criteria']) {
    const value = issue[key]
    if (typeof value === 'string' && value) parts.push({ from: 'notes', text: value, at: issue.created_at })
  }
  const metadata = record(issue['metadata'])
  if (metadata) parts.push({ from: 'kit', text: JSON.stringify(metadata, null, 1), at: issue.updated_at })
  for (const comment of comments) parts.push({ from: 'comment', text: comment.text, at: comment.created_at, commentId: comment.id })
  return parts
}

export function buildWall(
  corpus: readonly IssueWithComments[],
  config: ResolvedBoardConfig,
  human: HumanIdentity,
  finder: PictureFinder,
  repoName: string,
  now = new Date(),
): Indexed {
  const byId = new Map<string, IssueWithComments>()
  const parent = new Map<string, string>()
  const children = new Map<string, string[]>()
  for (const entry of corpus) byId.set(entry.issue.id, entry)
  for (const { issue } of corpus) {
    for (const edge of issue.dependencies ?? []) {
      if (edge.type !== 'parent-child' || edge.issue_id !== issue.id || !byId.has(edge.depends_on_id)) continue
      parent.set(issue.id, edge.depends_on_id)
      const list = children.get(edge.depends_on_id) ?? []
      list.push(issue.id)
      children.set(edge.depends_on_id, list)
    }
  }

  const laneLabels = config.lanes.map((lane) => lane.label)
  const tryKey = config.tryIt?.key ?? null
  const askKey = config.asks?.key ?? null
  const pictures = new Map<string, BeadPictures>()
  const cards = new Map<string, Card>()
  const wallPictures: WallPicture[] = []

  /** the nearest ancestor that is an epic: a child of a child still lives in its epic's home */
  const homeOf = (id: string): string | null => {
    let at = parent.get(id)
    for (let hops = 0; at && hops < 6; hops += 1) {
      if (byId.get(at)?.issue.issue_type === 'epic') return at
      at = parent.get(at)
    }
    return parent.get(id) ?? null
  }

  for (const entry of corpus) {
    const { issue, comments } = entry
    const found = finder.find(textParts(entry))
    pictures.set(issue.id, found)
    for (const picture of found.pictures) wallPictures.push({ path: picture.path, name: picture.name, at: picture.at, bead: issue.id, title: issue.title })

    const state = stateOf(entry, human)
    const last = newest(comments)
    const closedAt = typeof issue.closed_at === 'string' ? issue.closed_at : ''
    const moved = [last?.created_at ?? '', closedAt, issue.created_at].sort().pop()!

    let mine = ''
    let reply: Card['reply'] = null
    for (const comment of comments) {
      const by = classifyAuthor(comment.author, human)
      if (by.self && comment.created_at > mine) mine = comment.created_at
      if (by.kind === 'agent' && (!reply || comment.created_at > reply.at)) reply = { at: comment.created_at, by: by.name }
    }
    if (!mine || !reply || reply.at <= mine || issue.status === 'closed') reply = null

    const kit = tryKey ? record(record(issue['metadata'])?.[tryKey]) : null
    const shape = /^shape:\s*([a-z-]+)/im.exec(issue.description)?.[1]?.toLowerCase() ?? null
    cards.set(issue.id, {
      id: issue.id,
      short: shortId(issue.id),
      title: issue.title,
      status: issue.status,
      type: issue.issue_type,
      lane: issue.labels.find((label) => laneLabels.includes(label)) ?? null,
      home: issue.issue_type === 'epic' ? null : homeOf(issue.id),
      flags: issue.labels.filter((label) => FLAG_LABELS.includes(label)),
      state,
      moved,
      comments: comments.length,
      thumb: found.pictures[0]?.path ?? null,
      pictures: found.pictures.length,
      due: text(issue['due_at']),
      deferUntil: text(issue['defer_until']),
      reply,
      tryApp: text(kit?.['app']),
      tryExpect: text(kit?.['expect']),
      shape: issue.labels.includes('talk-first') ? shape : null,
      ask: askOf(issue, askKey),
    })
  }

  const homes: Home[] = []
  for (const { issue } of corpus) {
    if (issue.issue_type !== 'epic' || issue.status === 'closed') continue
    const kids = (children.get(issue.id) ?? []).flatMap((id) => {
      const card = cards.get(id)
      return card ? [card] : []
    })
    const live = kids.filter((card) => card.status !== 'closed')
    const withPictures = [...kids].filter((card) => card.thumb).sort((a, b) => (a.moved < b.moved ? 1 : -1))
    // open beads show their face first; a home with none borrows from what it finished
    withPictures.sort((a, b) => Number(a.status === 'closed') - Number(b.status === 'closed'))
    homes.push({
      id: issue.id,
      title: issue.title,
      lane: cards.get(issue.id)?.lane ?? null,
      open: live.length,
      moving: live.filter((card) => card.status === 'in_progress').length,
      closed: kids.length - live.length,
      moved: [cards.get(issue.id)!.moved, ...kids.map((card) => card.moved)].sort().pop()!,
      faces: withPictures.slice(0, 4).map((card) => ({ path: card.thumb!, bead: card.id })),
    })
  }
  homes.sort((a, b) => laneLabels.indexOf(a.lane ?? '') - laneLabels.indexOf(b.lane ?? '') || b.open - a.open || a.title.localeCompare(b.title))

  wallPictures.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  const seenPictures = new Set<string>()
  // a bead with a dozen screenshots gets three places on the wall, not twelve
  const perBead = new Map<string, number>()
  const newestPictures = wallPictures
    .filter((picture) => {
      if (seenPictures.has(picture.path)) return false
      const used = perBead.get(picture.bead) ?? 0
      if (used >= 3) return false
      seenPictures.add(picture.path)
      perBead.set(picture.bead, used + 1)
      return true
    })
    .slice(0, 60)

  const cutoff = new Date(now.getTime() - RECENT_CLOSED_MS).toISOString()
  const shown = [...cards.values()].filter((card) => card.status !== 'closed' || card.moved >= cutoff)
  const open = [...cards.values()].filter((card) => card.status !== 'closed' && card.type !== 'epic').length
  const wall: Wall = {
    generatedAt: now.toISOString(),
    repo: repoName,
    human: human.name,
    lanes: config.lanes.map((lane) => ({ label: lane.label, note: lane.note ?? '', color: lane.color })),
    cards: shown,
    homes,
    pictures: newestPictures,
    counts: { open, closed: corpus.filter(({ issue }) => issue.status === 'closed').length, total: corpus.length },
  }
  return { wall, byId, cards, pictures, parent, children }
}

export interface Detail {
  card: Card
  description: string
  notes: string | null
  acceptance: string | null
  design: string | null
  labels: string[]
  priority: number
  assignee: string | null
  created: string
  updated: string
  closed: string | null
  closeReason: string | null
  homeTitle: string | null
  comments: {
    id: string
    by: string
    kind: 'human' | 'agent' | 'unknown'
    self: boolean
    at: string
    headline: string
    rest: string
    pictures: string[]
  }[]
  pictures: BeadPictures['pictures']
  missing: BeadPictures['missing']
  links: { kind: string; card: Card }[]
  children: Card[]
  /** the try kit as stored, for a try-it bead */
  tryKit: Record<string, unknown> | null
}

const LINK_NAMES: Record<string, [string, string]> = {
  blocks: ['blocked by', 'blocks'],
  'discovered-from': ['found while on', 'led to'],
  'relates-to': ['related', 'related'],
  related: ['related', 'related'],
  duplicates: ['duplicate of', 'duplicated by'],
  supersedes: ['supersedes', 'superseded by'],
}

export function detailOf(index: Indexed, id: string, human: HumanIdentity, tryKey: string | null): Detail | null {
  const entry = index.byId.get(id)
  const card = index.cards.get(id)
  if (!entry || !card) return null
  const { issue, comments } = entry
  const found = index.pictures.get(id) ?? { pictures: [], missing: [] }

  const links: Detail['links'] = []
  for (const edge of issue.dependencies ?? []) {
    if (edge.type === 'parent-child') continue
    const other = index.cards.get(edge.depends_on_id)
    if (other && edge.issue_id === id) links.push({ kind: LINK_NAMES[edge.type]?.[0] ?? edge.type, card: other })
  }
  for (const [otherId, other] of index.byId) {
    if (otherId === id) continue
    for (const edge of other.issue.dependencies ?? []) {
      if (edge.type === 'parent-child' || edge.depends_on_id !== id || edge.issue_id !== otherId) continue
      const otherCard = index.cards.get(otherId)
      if (otherCard) links.push({ kind: LINK_NAMES[edge.type]?.[1] ?? edge.type, card: otherCard })
    }
  }

  const ordered = [...comments].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
  const str = (key: string): string | null => text(issue[key])
  return {
    card,
    description: issue.description,
    notes: str('notes'),
    acceptance: str('acceptance_criteria'),
    design: str('design'),
    labels: issue.labels,
    priority: issue.priority,
    assignee: str('assignee'),
    created: issue.created_at,
    updated: issue.updated_at,
    closed: str('closed_at'),
    closeReason: str('close_reason'),
    homeTitle: card.home ? (index.byId.get(card.home)?.issue.title ?? null) : null,
    comments: ordered.map((comment) => {
      const by = classifyAuthor(comment.author, human)
      return {
        id: comment.id,
        by: by.name,
        kind: by.kind,
        self: by.self,
        at: comment.created_at,
        headline: headline(comment.text),
        rest: afterHeadline(comment.text),
        pictures: found.pictures.filter((picture) => picture.commentId === comment.id).map((picture) => picture.path),
      }
    }),
    pictures: found.pictures,
    missing: found.missing,
    links,
    children: (index.children.get(id) ?? []).flatMap((child) => {
      const childCard = index.cards.get(child)
      return childCard ? [childCard] : []
    }),
    tryKit: tryKey ? record(record(issue['metadata'])?.[tryKey]) : null,
  }
}
