// turns one `bd export` into what the board shows: a summary per bead (its live state as a
// headline, why it waits on the human, its home and its pictures) and, on demand, the full detail
import { agentReply, classifyAuthor, type HumanIdentity } from './authors'
import type { Comment, Issue, IssueWithComments } from './bd'
import type { ResolvedBoardConfig } from './config'
import { parseAsk } from './asks'
import { isDeferred, parseTry, tryRevision, unfinishedWorks } from './tries'
import type {
  AskView,
  BeadDetail,
  BeadSummary,
  CommentView,
  FiledBy,
  KitItem,
  LinkView,
  PictureRef,
  StateLine,
  TryView,
  WaitFrom,
  WaitKind,
  Who,
} from '../ui/src/board-types'
import type { PictureIndex, PictureText } from './pictures'

const SUMMARY_PICTURES = 6

/** the id without its repo prefix: `my-repo-1x78.1` gives `1x78.1` */
export function shortOf(id: string): string {
  const base = id.replace(/(\.\d+)+$/, '')
  const cut = base.lastIndexOf('-')
  return cut > 0 ? id.slice(cut + 1) : id
}

/** markdown markers off one line, so a headline reads as a sentence */
function plain(line: string): string {
  return line
    .replace(/^\s{0,3}(#{1,6}\s+|[-*+]\s+|>\s*|\d+\.\s+)/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim()
}

/**
 * the headline of a comment: its first non-empty line, or the first sentence of it when that
 * line runs long, and the rest as markdown
 */
export function splitHeadline(text: string): { headline: string; rest: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let index = lines.findIndex((line) => plain(line))
  if (index < 0) return { headline: '', rest: '' }
  let headline = plain(lines[index]!)
  let rest = lines.slice(index + 1).join('\n').trim()
  if (headline.length > 260) {
    const cut = /^(.{40,260}?[.!?])\s/.exec(headline)
    if (cut) {
      const tail = headline.slice(cut[1]!.length).trim()
      headline = cut[1]!
      rest = `${tail}${rest ? `\n\n${rest}` : ''}`
    } else {
      const space = headline.lastIndexOf(' ', 240)
      const tail = headline.slice(space).trim()
      headline = `${headline.slice(0, space)}…`
      rest = `…${tail}${rest ? `\n\n${rest}` : ''}`
    }
  }
  return { headline, rest }
}

function whoOf(author: string, human: HumanIdentity): { who: Who; name: string } {
  const by = classifyAuthor(author, human)
  if (by.self) return { who: 'you', name: 'You' }
  if (by.kind === 'agent') return { who: 'agent', name: by.name }
  // the shared git name older comments carry cannot say who wrote it
  return { who: 'other', name: by.kind === 'human' ? by.name : 'someone' }
}

/**
 * who filed a bead. `agent:*` authors are certain; an assistant named in `capture.via` wrote down
 * your own dictated words. a missing author is a bead typed into a capture box. bare git names
 * (on older beads) may have been shared by you and agents alike, so there the text decides:
 * beads you type carry no description, agents always write one
 */
export function filedByOf(
  issue: Pick<Issue, 'created_by' | 'description'>,
  human: HumanIdentity,
  via: Record<string, string> = {},
): FiledBy {
  const author = (issue.created_by ?? '').trim()
  if (via[author]) return { kind: 'via', name: via[author]! }
  if (!author || author === human.id) return { kind: 'you', name: '' }
  const by = classifyAuthor(author, human)
  if (by.kind === 'agent') return { kind: 'agent', name: by.name }
  return (issue.description ?? '').trim() ? { kind: 'unsure', name: '' } : { kind: 'you', name: '' }
}

function stateLine(comment: Comment, human: HumanIdentity): StateLine {
  const { headline, rest } = splitHeadline(comment.text)
  return { ...whoOf(comment.author, human), at: comment.created_at, headline, more: rest.length > 0 }
}

function parentOf(issue: Issue): string | null {
  const edge = issue.dependencies?.find((dep) => dep.type === 'parent-child' && dep.issue_id === issue.id)
  return edge?.depends_on_id ?? null
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** the texts a bead's pictures can come from, each with where and when it was written */
function textsOf(entry: IssueWithComments): PictureText[] {
  const { issue, comments } = entry
  const texts: PictureText[] = [
    { from: 'description', at: issue.created_at, text: issue.description },
    { from: 'notes', at: issue.updated_at, text: str(issue.notes) },
    { from: 'design', at: issue.created_at, text: str(issue['design']) },
    { from: 'acceptance', at: issue.created_at, text: str(issue['acceptance_criteria']) },
  ]
  for (const comment of comments) texts.push({ from: 'comment', at: comment.created_at, text: comment.text })
  const metadata = issue['metadata']
  if (metadata && typeof metadata === 'object') {
    texts.push({ from: 'check kit', at: issue.updated_at, text: JSON.stringify(metadata) })
  }
  return texts.filter((t) => t.text)
}

interface Built {
  summary: BeadSummary
  entry: IssueWithComments
  refs: Record<string, string>
  pictures: PictureRef[]
  missing: string[]
}

export interface BoardModel {
  beads: BeadSummary[]
  byId: Map<string, Built>
}


/**
 * when a check shipped, as an ISO time, from what kits really store: a date (`2026-11-27`), a date
 * and a time, or either followed by a commit (`2026-11-27 f6cf4dfad`). null when it starts with
 * nothing a date can be read from
 */
export function shippedAt(value: string | null): string | null {
  if (!value) return null
  const match = /^\s*(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)(Z|[+-]\d{2}:?\d{2})?)?(?=\s|$)/.exec(value)
  if (!match) return null
  const [, date, time, zone] = match
  const iso = time ? `${date}T${time}${zone ?? ''}` : `${date}T00:00:00`
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

/** what follows the date in a kit's shipped value, usually the commit it shipped in */
export function shippedNote(value: string | null): string | null {
  if (!value || !shippedAt(value)) return null
  const rest = value.trim().replace(/^\S+(?:[T ]\d{2}:\d{2}\S*)?\s*/, '').trim()
  return rest || null
}

const timeOf = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : Number.NaN
  return Number.isNaN(t) ? Number.NaN : t
}

/**
 * @param seen per bead, the newest reply any device marked seen (`seenMarkers` over `bd kv`)
 * @param pictures the picture index, or null to find none
 */
export function buildBoard(
  corpus: IssueWithComments[],
  config: ResolvedBoardConfig,
  human: HumanIdentity,
  pictures: PictureIndex | null,
  seen: Record<string, string>,
  now = new Date(),
): BoardModel {
  const laneLabels = config.lanes.map((lane) => lane.label)
  // a call only the human can make: the inbox labels (by default the ones a note offers to clear)
  const decideLabels = new Set(config.inbox.labels)
  const waitingLabels = new Set(config.waiting.labels)
  const thoughtLabel = config.thoughts?.label ?? null
  const tryLabel = config.tryIt?.label ?? null
  const tryKey = config.tryIt?.key ?? 'try'
  const quickLabel = config.quickJobs?.label ?? null
  const askKey = config.asks?.key ?? null
  const noteLabel = config.note.addLabel

  const parents = new Map<string, string | null>()
  const childCount = new Map<string, number>()
  const openChildCount = new Map<string, number>()
  for (const { issue } of corpus) {
    const parent = parentOf(issue)
    parents.set(issue.id, parent)
    if (parent) {
      childCount.set(parent, (childCount.get(parent) ?? 0) + 1)
      if (issue.status !== 'closed') openChildCount.set(parent, (openChildCount.get(parent) ?? 0) + 1)
    }
  }
  const ownLane = new Map<string, string | null>()
  for (const { issue } of corpus) ownLane.set(issue.id, issue.labels.find((label) => laneLabels.includes(label)) ?? null)
  const laneOf = (id: string): string | null => {
    let at: string | null = id
    for (let hops = 0; at && hops < 6; hops++) {
      const lane = ownLane.get(at)
      if (lane) return lane
      at = parents.get(at) ?? null
    }
    return null
  }

  const byId = new Map<string, Built>()
  const beads: BeadSummary[] = []
  for (const entry of corpus) {
    const { issue, comments } = entry
    const sorted = [...comments].sort((a, b) => a.created_at.localeCompare(b.created_at))
    const newest = sorted.at(-1)
    const labels = issue.labels
    const open = issue.status !== 'closed'

    const readyToTry = open && tryLabel !== null && labels.includes(tryLabel)
    // a snoozed bead waits on nobody until its date passes, whatever else it carries (master's inbox rule)
    const snoozed = open && isDeferred(issue, now)
    const kit = readyToTry ? parseTry(issue['metadata'], tryKey) : null
    const shipped = shippedAt(kit?.shipped ?? null)
    // the same reading as the inbox's replies: the newest agent comment after the human's note
    const reply = open ? agentReply(comments, human) : null
    const seenAt = timeOf(seen[issue.id])
    const replySeen = reply !== null && !Number.isNaN(seenAt) && seenAt >= timeOf(reply.at)

    // why it waits, strongest first. since when: a moment no edit can move (a priority change and
    // its undo move updated_at, and an old talk would come in today). the comment that asked, the
    // reply's own time, the ship date, a question's raise; with none of those, the day it was filed,
    // and `waitFrom` says so, so the chart words it as the bead's age
    let wait: WaitKind | null = null
    let waitAt: string | null = null
    let waitFrom: WaitFrom | null = null
    let question: string | null = null
    const asked = [...sorted].reverse().find((c) => !classifyAuthor(c.author, human).self)
    const since = (...moments: [string | null | undefined, WaitFrom][]) => {
      for (const [at, from] of moments) {
        if (at && Number.isFinite(Date.parse(at))) {
          waitAt = at
          waitFrom = from
          return
        }
      }
      waitAt = issue.created_at
      waitFrom = 'filed'
    }
    if (open && !snoozed) {
      const ask = askKey ? parseAsk(issue['metadata'], askKey) : null
      if (labels.some((label) => decideLabels.has(label))) {
        wait = 'decide'
        since([asked?.created_at, 'asked'])
      } else if (ask && !ask.answered) {
        wait = 'ask'
        since([ask.last_raised, 'asked'], [asked?.created_at, 'asked'])
      } else if (reply && !replySeen) {
        wait = 'reply'
        since([reply.at, 'answered'])
      } else if (quickLabel !== null && labels.includes(quickLabel)) {
        wait = 'quick'
        since([asked?.created_at, 'asked'])
      } else if (readyToTry) {
        wait = 'try'
        since([shipped, 'shipped'], [asked?.created_at, 'asked'])
      } else if (labels.some((label) => waitingLabels.has(label) && !decideLabels.has(label))) {
        wait = 'talk'
        since([asked?.created_at, 'asked'])
      }
      if (ask && !ask.answered) question = ask.question
    }
    const metadata = issue['metadata']
    const kept = metadata && typeof metadata === 'object' ? str((metadata as Record<string, unknown>)['kept_at']) || null : null

    const found = pictures ? pictures.collect(textsOf(entry)) : { pictures: [], missing: [], refs: {} }
    // pictures written into the bead lead; ones from files it links follow, and stay off its rows
    const all: PictureRef[] = found.pictures.map(({ key, name, from, at }) => ({ key, name, from, at }))
    const direct = all.filter((p) => !p.from.startsWith('linked file'))
    const refs = [...direct, ...all.filter((p) => p.from.startsWith('linked file'))]

    const summary: BeadSummary = {
      id: issue.id,
      short: shortOf(issue.id),
      title: issue.title,
      status: issue.status,
      priority: issue.priority,
      type: issue.issue_type,
      labels,
      due: str(issue.due_at) || null,
      defer: str(issue['defer_until']) || null,
      assignee: str(issue['assignee']) || null,
      kept,
      lane: laneOf(issue.id),
      parent: parents.get(issue.id) ?? null,
      created: issue.created_at,
      updated: issue.updated_at,
      closed: issue.closed_at ?? null,
      latest: newest ? stateLine(newest, human) : null,
      lead: splitHeadline(issue.description).headline,
      descSize: descSize(issue.description),
      cards: readerCards(issue, config, readyToTry, question !== null),
      wait,
      waitAt,
      waitFrom,
      reply,
      replySeen,
      question,
      thought: thoughtLabel !== null && labels.includes(thoughtLabel),
      readyToTry,
      snoozed,
      shipped,
      tryRevision: readyToTry ? tryRevision(issue, kit) : null,
      tryTitle: kit?.title || null,
      filedBy: filedByOf(issue, human, config.capture.via),
      unreadNote: noteLabel !== null && labels.includes(noteLabel),
      pictures: direct.slice(0, SUMMARY_PICTURES),
      pictureTotal: direct.length,
      children: childCount.get(issue.id) ?? 0,
      openChildren: openChildCount.get(issue.id) ?? 0,
      comments: comments.length,
    }
    beads.push(summary)
    byId.set(issue.id, { summary, entry, refs: found.refs, pictures: refs, missing: found.missing })
  }
  return { beads, byId }
}

const LINK_NAMES: Record<string, [string, string]> = {
  // type: [as seen from the bead that depends, as seen from the other side]
  'parent-child': ['part of', 'contains'],
  blocks: ['blocked by', 'blocks'],
  'discovered-from': ['found while working on', 'led to'],
  'relates-to': ['related', 'related'],
  related: ['related', 'related'],
  duplicates: ['duplicate of', 'duplicated by'],
  supersedes: ['supersedes', 'superseded by'],
}

const isWeb = (href: string) => /^https?:\/\//i.test(href)

/**
 * the check as the reader and the run-through show it. `live` only on an open bead that carries
 * the try-it label: only then are the verdicts offered. a check that came back (closed, or handed
 * back to agents) shows read-only, with its last verdict; one with neither is not shown
 */
export function tryView(issue: Issue, label: string, key: string): TryView | null {
  const kit = parseTry(issue['metadata'], key)
  if (!kit) return null
  const live = issue.status !== 'closed' && issue.labels.includes(label)
  // a works verdict between its close and its label coming off reads as the works it is, so the
  // card never drops out mid-verdict
  const finishing = unfinishedWorks(issue, label, key)
  if (!live && !kit.last && !finishing) return null
  let image = 0
  const items: KitItem[] = kit.kit.map((item) => {
    switch (item.type) {
      case 'link':
        return { type: 'link', label: item.label, value: item.href, href: item.href }
      case 'copy':
        return { type: 'copy', label: item.label, value: item.text, href: null }
      case 'path':
        return { type: 'path', label: item.label, value: item.path, href: item.href && isWeb(item.href) ? item.href : null }
      case 'spec':
        return { type: 'spec', label: item.label, value: item.value, href: null }
      case 'qr':
        return { type: 'qr', label: item.label, value: item.text, href: null }
      case 'image': {
        // the server numbers images among image items only; a local file is served only while live
        const n = image++
        const href = isWeb(item.src) ? item.src : live ? `/api/tries/${encodeURIComponent(issue.id)}/image/${n}` : null
        return { type: 'image', label: item.alt, value: item.src, href }
      }
    }
  })
  return {
    live,
    title: kit.title,
    app: kit.app,
    why: kit.why,
    verified: kit.verified,
    expect: kit.expect,
    shipped: shippedAt(kit.shipped),
    commit: shippedNote(kit.shipped),
    steps: kit.steps,
    kit: items,
    last: finishing ?? kit.last,
  }
}

/**
 * the stored question. `live` while the bead is open and nobody answered it: only then is an
 * answer offered. an answered one shows what was decided; one on a closed bead says so
 */
export function askView(issue: Issue, key: string): AskView | null {
  const ask = parseAsk(issue['metadata'], key)
  if (!ask) return null
  const closed = issue.status === 'closed'
  return {
    live: !closed && !ask.answered,
    closed,
    question: ask.question,
    options: ask.options,
    lean: ask.lean,
    why: ask.why,
    answered: ask.answered ? { text: ask.answered.text, at: ask.answered.at, by: ask.answered.by } : null,
  }
}

/** a bead's thread as the reader shows it, oldest first */
export function commentViews(comments: Comment[], human: HumanIdentity): CommentView[] {
  return [...comments]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((comment) => {
      const { headline, rest } = splitHeadline(comment.text)
      return { id: comment.id, ...whoOf(comment.author, human), at: comment.created_at, headline, rest, text: comment.text }
    })
}

/** what a detail adds beyond the export: the joins and the read marker, filled by the app */
export type DetailJoins = 'noteRead' | 'sessions' | 'noteLines'

export function detailOf(
  model: BoardModel,
  id: string,
  config: ResolvedBoardConfig,
  human: HumanIdentity,
): Omit<BeadDetail, DetailJoins> | null {
  const built = model.byId.get(id)
  if (!built) return null
  const { issue, comments } = built.entry
  const views = commentViews(comments, human)

  const links: LinkView[] = []
  const push = (kind: string, otherId: string) => {
    const other = model.byId.get(otherId)?.summary
    if (!other || links.some((l) => l.id === otherId && l.kind === kind)) return
    links.push({ kind, id: otherId, title: other.title, status: other.status })
  }
  for (const dep of issue.dependencies ?? []) {
    if (dep.issue_id !== id) continue
    push(LINK_NAMES[dep.type]?.[0] ?? dep.type, dep.depends_on_id)
  }
  for (const other of model.byId.values()) {
    for (const dep of other.entry.issue.dependencies ?? []) {
      if (dep.depends_on_id !== id || dep.issue_id === id) continue
      push(LINK_NAMES[dep.type]?.[1] ?? dep.type, dep.issue_id)
    }
  }

  return {
    summary: built.summary,
    description: issue.description,
    notes: str(issue.notes),
    design: str(issue['design']),
    acceptance: str(issue['acceptance_criteria']),
    closeReason: str(issue.close_reason),
    comments: views,
    links,
    pictures: built.pictures,
    missing: built.missing,
    refs: built.refs,
    tryKit: config.tryIt ? tryView(issue, config.tryIt.label, config.tryIt.key) : null,
    ask: config.asks ? askView(issue, config.asks.key) : null,
    clearable: config.note.offerToClear.filter((label) => issue.labels.includes(label)),
  }
}

/**
 * how much description a bead has, so the reader can hold a block of its height while the detail
 * loads: its characters and its blocks (paragraphs, list items, headings), each of which starts a
 * line of its own
 */
export function descSize(description: string | undefined | null): { chars: number; blocks: number } {
  const text = (description ?? '').trim()
  if (!text) return { chars: 0, blocks: 0 }
  const blocks = text.split('\n').filter((line) => line.trim() !== '').length
  return { chars: text.length, blocks }
}

/**
 * the filled cards a bead's reader draws (its open ask, its check to try), for the beads that
 * have one, so the reader can draw them at their size while the rest of the detail loads. read
 * from the bead's metadata as the detail reads them
 */
function readerCards(issue: Issue, config: ResolvedBoardConfig, readyToTry: boolean, asking: boolean): BeadSummary['cards'] {
  if (!readyToTry && !asking) return null
  return {
    tryKit: readyToTry && config.tryIt ? tryView(issue, config.tryIt.label, config.tryIt.key) : null,
    ask: asking && config.asks ? askView(issue, config.asks.key) : null,
    clearable: config.note.offerToClear.filter((label) => issue.labels.includes(label)),
  }
}
