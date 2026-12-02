// what the prototype ui reads: one light record per bead for the whole wall (its home, what it
// wants from the human, the headline of its newest comment, its pictures), and one full record
// for the bead being read. both come out of the cached `bd export`, so opening a bead spawns
// nothing.
import { agentReply, classifyAuthor, type AgentReply, type Author, type HumanIdentity } from './authors'
import type { Dependency, Issue, IssueWithComments, Status } from './bd'
import type { ResolvedBoardConfig } from './config'
import { picturesIn, type Picture, type PictureRoots, type PictureText } from './pictures'
import { parseTry, rawTry, type TryKit } from './tries'

/** what a bead wants from the human, from its labels: an answer, a talk, or a check on the real thing */
export type Flag = 'answer' | 'talk' | 'try'

export interface Latest {
  /** the newest comment's opening sentence */
  headline: string
  at: string
  by: Author
}

export interface WallBead {
  id: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  /** the money-proximity lane label, or null */
  lane: string | null
  /** the epic this bead lives under, or null */
  home: string | null
  flag: Flag | null
  /** an idea parked under the thoughts label: not backlog */
  thought: boolean
  /** the newest agent comment after the human's latest note */
  reply: AgentReply | null
  latest: Latest | null
  /** the description's opening sentence, for a bead nobody has commented on */
  lead: string
  comments: number
  created_at: string
  updated_at: string
  closed_at: string | null
  /** the first picture's path and how many there are */
  pic: string | null
  pics: number
}

export interface Wall {
  beads: WallBead[]
  /** replies already opened on the real board, bead id to the reply's time, read from bd kv */
  seen: Record<string, string>
  fetchedAt: string
}

const MAX_HEADLINE = 240

/** markdown marks off one line: heading and list markers, emphasis, code ticks, link targets */
function plain(line: string): string {
  return line
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * the opening of a text as one plain sentence: its first line with the markdown taken off, cut at
 * a sentence end when the line runs long. comments open with a headline for the human by
 * convention, so this is the bead's state in his words
 */
export function headline(text: string): string {
  const first = text.split('\n').map(plain).find((line) => line.length > 0) ?? ''
  if (first.length <= MAX_HEADLINE) return first
  const window = first.slice(0, MAX_HEADLINE)
  const stop = Math.max(window.lastIndexOf('. '), window.lastIndexOf('? '), window.lastIndexOf('! '), window.lastIndexOf('; '))
  if (stop >= 60) return window.slice(0, stop + 1)
  const space = window.lastIndexOf(' ')
  return `${window.slice(0, space > 60 ? space : MAX_HEADLINE)}…`
}

/** whether the text says more than its headline */
export function hasMore(text: string): boolean {
  const head = headline(text).replace(/…$/, '')
  return plain(text.replace(/\n/g, ' ')).length > head.length + 8
}

/** the epic a bead sits under: the target of its parent-child edge */
export function homeOf(issue: Issue): string | null {
  for (const edge of issue.dependencies ?? []) {
    if (edge.type === 'parent-child' && edge.issue_id === issue.id) return edge.depends_on_id
  }
  return null
}

function flagOf(labels: readonly string[], config: ResolvedBoardConfig): Flag | null {
  if (config.inbox.labels.some((label) => labels.includes(label))) return 'answer'
  if (config.tryIt && labels.includes(config.tryIt.label)) return 'try'
  if (config.waiting.labels.some((label) => labels.includes(label))) return 'talk'
  return null
}

const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** the bead's texts, newest first, so its first picture is the one nearest its latest state */
function pictureTexts(entry: IssueWithComments, config: ResolvedBoardConfig): PictureText[] {
  const { issue, comments } = entry
  const texts: PictureText[] = [...comments]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((comment) => ({ text: comment.text, source: { kind: 'comment' as const, at: comment.created_at } }))
  texts.push({ text: issue.description, source: { kind: 'description' } })
  texts.push({ text: [str(issue.notes), str(issue['design']), str(issue['acceptance_criteria'])].join('\n'), source: { kind: 'notes' } })
  const kit = config.tryIt ? rawTry(issue['metadata'], config.tryIt.key) : null
  if (kit) texts.push({ text: JSON.stringify(kit).replace(/\\\//g, '/'), source: { kind: 'check' } })
  return texts
}

/** pictures per bead, kept until the bead changes: scanning linked files and folders touches the disk */
export class PictureIndex {
  private readonly cache = new Map<string, { key: string; pictures: Picture[] }>()
  private readonly roots: PictureRoots
  private readonly config: ResolvedBoardConfig

  constructor(roots: PictureRoots, config: ResolvedBoardConfig) {
    this.roots = roots
    this.config = config
  }

  get allowed(): readonly string[] {
    return this.roots.all
  }

  of(entry: IssueWithComments): Picture[] {
    const key = `${entry.issue.updated_at}/${entry.comments.length}`
    const hit = this.cache.get(entry.issue.id)
    if (hit && hit.key === key) return hit.pictures
    const pictures = picturesIn(pictureTexts(entry, this.config), this.roots)
    this.cache.set(entry.issue.id, { key, pictures })
    return pictures
  }
}

/** one record per bead, closed ones included: the whole wall in one read */
export function buildWall(
  corpus: readonly IssueWithComments[],
  options: { human: HumanIdentity; config: ResolvedBoardConfig; pictures: PictureIndex },
): WallBead[] {
  const { human, config, pictures } = options
  const lanes = new Set(config.lanes.map((lane) => lane.label))
  return corpus.map((entry) => {
    const { issue, comments } = entry
    let newest: (typeof comments)[number] | null = null
    for (const comment of comments) if (!newest || comment.created_at > newest.created_at) newest = comment
    const pics = pictures.of(entry)
    return {
      id: issue.id,
      title: issue.title,
      status: issue.status,
      type: issue.issue_type,
      priority: issue.priority,
      labels: issue.labels,
      lane: issue.labels.find((label) => lanes.has(label)) ?? null,
      home: homeOf(issue),
      flag: issue.status === 'closed' ? null : flagOf(issue.labels, config),
      thought: config.thoughts ? issue.labels.includes(config.thoughts.label) : false,
      reply: issue.status === 'closed' ? null : agentReply(comments, human),
      latest: newest
        ? { headline: headline(newest.text), at: newest.created_at, by: classifyAuthor(newest.author, human) }
        : null,
      lead: headline(issue.description),
      comments: comments.length,
      created_at: issue.created_at,
      updated_at: issue.updated_at,
      closed_at: typeof issue.closed_at === 'string' ? issue.closed_at : null,
      pic: pics[0]?.path ?? null,
      pics: pics.length,
    }
  })
}

export interface BeadComment {
  id: string
  text: string
  created_at: string
  by: Author
  headline: string
  /** false when the headline is all the comment says */
  more: boolean
}

/** another bead this one is tied to, read from either end of the edge */
export interface BeadLink {
  id: string
  title: string
  status: Status
  /** how the other bead relates to this one, in words */
  relation: string
}

export interface BeadDetail {
  id: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  description: string
  notes: string
  close_reason: string
  created_at: string
  updated_at: string
  closed_at: string | null
  defer_until: string | null
  due_at: string | null
  /** newest first */
  comments: BeadComment[]
  pictures: Picture[]
  links: BeadLink[]
  try: TryKit | null
}

// the same edge read from the bead that holds it and from the bead it points at
const RELATIONS: Record<string, [string, string]> = {
  blocks: ['waits on', 'holds up'],
  related: ['related to', 'related to'],
  'relates-to': ['related to', 'related to'],
  'discovered-from': ['found while working on', 'led to'],
  supersedes: ['replaces', 'replaced by'],
  duplicates: ['duplicate of', 'duplicated by'],
}

function linksOf(id: string, corpus: readonly IssueWithComments[]): BeadLink[] {
  const byId = new Map(corpus.map((entry) => [entry.issue.id, entry.issue]))
  const out: BeadLink[] = []
  const push = (other: string, edge: Dependency, outgoing: boolean) => {
    if (edge.type === 'parent-child') return
    const issue = byId.get(other)
    if (!issue) return
    const words = RELATIONS[edge.type]
    out.push({ id: other, title: issue.title, status: issue.status, relation: words ? words[outgoing ? 0 : 1] : edge.type })
  }
  for (const { issue } of corpus) {
    for (const edge of issue.dependencies ?? []) {
      if (edge.issue_id === id && edge.depends_on_id !== id) push(edge.depends_on_id, edge, true)
      else if (edge.depends_on_id === id && edge.issue_id !== id) push(edge.issue_id, edge, false)
    }
  }
  return out
}

/** everything the reader shows for one bead, or null when the corpus has no such bead */
export function buildDetail(
  id: string,
  corpus: readonly IssueWithComments[],
  options: { human: HumanIdentity; config: ResolvedBoardConfig; pictures: PictureIndex },
): BeadDetail | null {
  const entry = corpus.find((candidate) => candidate.issue.id === id)
  if (!entry) return null
  const { issue, comments } = entry
  const { human, config, pictures } = options
  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    type: issue.issue_type,
    priority: issue.priority,
    labels: issue.labels,
    description: issue.description,
    notes: [str(issue.notes), str(issue['design']), str(issue['acceptance_criteria'])].filter(Boolean).join('\n\n'),
    close_reason: str(issue.close_reason),
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    closed_at: typeof issue.closed_at === 'string' ? issue.closed_at : null,
    defer_until: str(issue['defer_until']) || null,
    due_at: str(issue['due_at']) || null,
    comments: [...comments]
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((comment) => ({
        id: comment.id,
        text: comment.text,
        created_at: comment.created_at,
        by: classifyAuthor(comment.author, human),
        headline: headline(comment.text),
        more: hasMore(comment.text),
      })),
    pictures: pictures.of(entry),
    links: linksOf(id, corpus),
    try: config.tryIt && issue.labels.includes(config.tryIt.label) ? parseTry(issue['metadata'], config.tryIt.key) : null,
  }
}
