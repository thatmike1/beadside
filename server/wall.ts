// the wall's data: every bead reduced to its latest word (the newest comment's headline, its
// live state), why it is yours if it is, its home and its lead picture. the ui only arranges.
import { agentReply, classifyAuthor, humanNoteAt, type Author, type HumanIdentity } from './authors'
import type { Comment, Issue, IssueWithComments, Status } from './bd'
import type { ResolvedBoardConfig } from './config'
import { picturesOf, type PictureIndex, type PictureRef } from './pictures'

export type YoursKind = 'reply' | 'decide' | 'due' | 'try' | 'quick' | 'talk' | 'thought'

export interface Word {
  /** the headline: first line of the newest comment, cut to its first sentence or two */
  text: string
  /** true when the comment goes on past the headline */
  more: boolean
  by: Author | null
  at: string
  /** where the word came from: the newest comment, or the description when nobody commented */
  source: 'comment' | 'description' | 'title'
}

export interface Lane {
  label: string
  glyph: string
  color: string
}

export interface Home {
  id: string
  title: string
}

export interface Picture {
  src: string
  ref: string
  from: string
  at: string
}

export interface Dispatch {
  id: string
  short: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  lane: Lane | null
  home: Home | null
  created_at: string
  updated_at: string
  closed_at: string | null
  close_reason: string | null
  due_at: string | null
  word: Word
  /** the newest reason it waits on the human, null when it does not */
  yours: { kind: YoursKind; since: string } | null
  /** set when an agent wrote after the human's latest note; the ui marks it read locally */
  reply: { at: string; name: string } | null
  /** the human's note is on the bead and no agent has read it yet */
  noteWaiting: boolean
  picture: Picture | null
  pictures: number
  missingPictures: number
  comments: number
  children: number
}

const QUICK_LABEL = 'quick-job'
const REPLY_WINDOW_DAYS = 21

/** first sentence-ish of the first meaningful line, markdown stripped */
export function headline(text: string): { text: string; more: boolean } {
  const lines = text.split('\n').map((line) => line.trim())
  let index = lines.findIndex((line) => {
    if (!line) return false
    // a bare session id or a lone "Round 2:" style lead-in carries nothing
    if (/^[0-9a-f-]{20,}:?$/i.test(line)) return false
    if (/^#+\s*$/.test(line) || /^-{3,}$/.test(line)) return false
    return true
  })
  if (index < 0) return { text: '', more: false }
  let line = plain(lines[index]!)
  // a heading-only first line ("## Round 3") reads better with the line after it
  if (/^#{1,6}\s/.test(lines[index]!) && line.length < 40) {
    const next = lines.slice(index + 1).find((l) => l && !/^-{3,}$/.test(l))
    if (next) {
      line = `${line}: ${plain(next)}`
      index = lines.indexOf(next)
    }
  }
  let cut = line
  // a sentence ends at . ! ? followed by a space and a capital or digit, so `michal.psencik`
  // and `notes.md — all` stay whole
  const sentences = line.split(/(?<=[.!?])\s+(?=[A-Z0-9"'“(\[])/)
  if (sentences.length > 1) {
    cut = sentences[0]!.trim()
    // a very short first sentence ("Done.") takes the next one along
    if (cut.length < 50 && sentences[1]) cut = `${cut} ${sentences[1].trim()}`
  }
  if (cut.length > 240) cut = `${cut.slice(0, 236).replace(/\s+\S*$/, '')}…`
  const rest = lines.slice(index + 1).some((l) => l.length > 0)
  return { text: cut, more: rest || cut.length < line.length }
}

/** inline markdown to plain text */
export function plain(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\W)\*([^*]+)\*(?=\W|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

export function shortId(id: string): string {
  const base = id.replace(/(\.\d+)+$/, '')
  const cut = base.lastIndexOf('-')
  return cut > 0 ? id.slice(cut + 1) : id
}

function parentOf(issue: Issue): string | null {
  const edge = issue.dependencies?.find((dep) => dep.type === 'parent-child' && dep.issue_id === issue.id)
  return edge ? edge.depends_on_id : null
}

/** the corpus indexed for the wall: lookups the dispatch builder and the detail route share */
export class Wall {
  readonly byId = new Map<string, IssueWithComments>()
  readonly children = new Map<string, string[]>()
  private readonly pictureCache = new Map<string, PictureRef[]>()

  constructor(
    readonly corpus: IssueWithComments[],
    readonly config: ResolvedBoardConfig,
    readonly human: HumanIdentity,
    readonly pictures: PictureIndex,
    readonly now: Date = new Date(),
  ) {
    for (const entry of corpus) this.byId.set(entry.issue.id, entry)
    for (const entry of corpus) {
      const parent = parentOf(entry.issue)
      if (!parent) continue
      const list = this.children.get(parent) ?? []
      list.push(entry.issue.id)
      this.children.set(parent, list)
    }
  }

  /** the nearest epic above a bead: the home Mike knows it by */
  homeOf(issue: Issue): Home | null {
    let current: string | null = parentOf(issue)
    for (let hops = 0; current && hops < 8; hops++) {
      const parent = this.byId.get(current)
      if (!parent) return null
      if (parent.issue.issue_type === 'epic') return { id: parent.issue.id, title: parent.issue.title }
      current = parentOf(parent.issue)
    }
    return null
  }

  laneOf(issue: Issue): Lane | null {
    const lane = this.config.lanes.find((l) => issue.labels.includes(l.label))
    return lane ? { label: lane.label, glyph: lane.glyph ?? '', color: lane.color } : null
  }

  picturesFor(entry: IssueWithComments): PictureRef[] {
    const key = `${entry.issue.id}@${entry.issue.updated_at}@${entry.comments.length}`
    const cached = this.pictureCache.get(key)
    if (cached) return cached
    const refs = picturesOf(
      {
        description: entry.issue.description ?? '',
        notes: typeof entry.issue.notes === 'string' ? entry.issue.notes : '',
        created_at: entry.issue.created_at,
        comments: entry.comments,
      },
      this.pictures,
    )
    this.pictureCache.set(key, refs)
    return refs
  }

  word(entry: IssueWithComments): Word {
    const newest = newestComment(entry.comments)
    if (newest) {
      const h = headline(newest.text)
      if (h.text) return { ...h, by: classifyAuthor(newest.author, this.human), at: newest.created_at, source: 'comment' }
    }
    const fromDescription = headline(entry.issue.description ?? '')
    if (fromDescription.text) {
      return { ...fromDescription, by: null, at: entry.issue.created_at, source: 'description' }
    }
    return { text: entry.issue.title, more: false, by: null, at: entry.issue.created_at, source: 'title' }
  }

  yours(entry: IssueWithComments, reply: { at: string } | null): Dispatch['yours'] {
    const { issue } = entry
    const labels = issue.labels
    if (issue.status === 'closed') return reply ? { kind: 'reply', since: reply.at } : null
    if (reply) return { kind: 'reply', since: reply.at }
    if (this.config.inbox.labels.some((l) => labels.includes(l))) return { kind: 'decide', since: issue.updated_at }
    const due = typeof issue['due_at'] === 'string' ? (issue['due_at'] as string) : null
    if (due && issue.status !== 'deferred') {
      const days = (Date.parse(due) - this.now.getTime()) / 86_400_000
      if (days < 7) return { kind: 'due', since: due }
    }
    if (this.config.thoughts && labels.includes(this.config.thoughts.label)) return { kind: 'thought', since: issue.created_at }
    if (this.config.tryIt && labels.includes(this.config.tryIt.label) && issue.status !== 'deferred') {
      return { kind: 'try', since: issue.updated_at }
    }
    if (labels.includes(QUICK_LABEL)) return { kind: 'quick', since: issue.updated_at }
    if (this.config.waiting.labels.some((l) => labels.includes(l))) return { kind: 'talk', since: issue.updated_at }
    return null
  }

  dispatch(entry: IssueWithComments): Dispatch {
    const { issue, comments } = entry
    let reply = agentReply(comments, this.human)
    if (reply) {
      const age = (this.now.getTime() - Date.parse(reply.at)) / 86_400_000
      if (age > REPLY_WINDOW_DAYS) reply = null
    }
    const refs = this.picturesFor(entry)
    const found = refs.filter((r) => r.path)
    const lead = found[0]
    const noteAt = humanNoteAt(comments, this.human)
    return {
      id: issue.id,
      short: shortId(issue.id),
      title: issue.title,
      status: issue.status,
      type: issue.issue_type,
      priority: issue.priority,
      labels: issue.labels,
      lane: this.laneOf(issue),
      home: this.homeOf(issue),
      created_at: issue.created_at,
      updated_at: issue.updated_at,
      closed_at: issue.closed_at ?? null,
      close_reason: issue.close_reason ?? null,
      due_at: typeof issue['due_at'] === 'string' ? (issue['due_at'] as string) : null,
      word: this.word(entry),
      yours: this.yours(entry, reply),
      reply,
      noteWaiting: !!noteAt && issue.labels.includes(this.config.note.addLabel ?? 'from-mike'),
      picture: lead ? toPicture(lead) : null,
      pictures: found.length,
      missingPictures: refs.length - found.length,
      comments: comments.length,
      children: this.children.get(issue.id)?.length ?? 0,
    }
  }

  /** what the wall shows: everything open plus whatever closed in the last fortnight */
  wall(): Dispatch[] {
    const cutoff = this.now.getTime() - 14 * 86_400_000
    return this.corpus
      .filter(({ issue }) => issue.status !== 'closed' || Date.parse(issue.closed_at ?? issue.updated_at) >= cutoff)
      .map((entry) => this.dispatch(entry))
  }

  /** a bead in full, for the reading sheet */
  detail(id: string) {
    const entry = this.byId.get(id)
    if (!entry) return null
    const { issue, comments } = entry
    const refs = this.picturesFor(entry)
    const metadata = parseMetadata(issue['metadata'])
    const links = (issue.dependencies ?? [])
      .filter((dep) => dep.type !== 'parent-child')
      .map((dep) => {
        const outgoing = dep.issue_id === issue.id
        const other = outgoing ? dep.depends_on_id : dep.issue_id
        const target = this.byId.get(other)?.issue
        return { type: dep.type, outgoing, id: other, title: target?.title ?? other, status: target?.status ?? null }
      })
    // edges point one way in the export; incoming ones live on the other bead
    for (const other of this.corpus) {
      for (const dep of other.issue.dependencies ?? []) {
        if (dep.depends_on_id !== issue.id || dep.type === 'parent-child' || dep.issue_id === issue.id) continue
        if (links.some((l) => l.id === other.issue.id && l.type === dep.type)) continue
        links.push({ type: dep.type, outgoing: false, id: other.issue.id, title: other.issue.title, status: other.issue.status })
      }
    }
    return {
      dispatch: this.dispatch(entry),
      description: issue.description ?? '',
      notes: typeof issue.notes === 'string' ? issue.notes : '',
      acceptance: typeof issue['acceptance_criteria'] === 'string' ? (issue['acceptance_criteria'] as string) : '',
      comments: [...comments]
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .map((c) => ({ id: c.id, text: c.text, at: c.created_at, by: classifyAuthor(c.author, this.human) })),
      pictures: refs.filter((r) => r.path).map(toPicture),
      missing: refs.filter((r) => !r.path).map((r) => r.ref),
      children: (this.children.get(issue.id) ?? [])
        .map((child) => this.byId.get(child))
        .filter((e): e is IssueWithComments => !!e)
        .map((e) => this.dispatch(e)),
      links,
      tryKit: metadata['try'] ?? null,
      quickKit: metadata['quick'] ?? null,
    }
  }

  /** every picture across the backlog, newest mention first */
  allPictures() {
    const out: { picture: Picture; id: string; short: string; title: string; status: Status; home: Home | null }[] = []
    const seen = new Set<string>()
    for (const entry of this.corpus) {
      for (const ref of this.picturesFor(entry)) {
        if (!ref.path || seen.has(ref.path)) continue
        seen.add(ref.path)
        out.push({
          picture: toPicture(ref),
          id: entry.issue.id,
          short: shortId(entry.issue.id),
          title: entry.issue.title,
          status: entry.issue.status,
          home: this.homeOf(entry.issue),
        })
      }
    }
    return out.sort((a, b) => (a.picture.at < b.picture.at ? 1 : -1))
  }
}

function newestComment(comments: Comment[]): Comment | null {
  let best: Comment | null = null
  for (const c of comments) if (!best || c.created_at > best.created_at) best = c
  return best
}

function toPicture(ref: PictureRef): Picture {
  return { src: `/api/img?p=${encodeURIComponent(ref.path!)}`, ref: ref.ref, from: ref.from, at: ref.at }
}

function parseMetadata(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}
