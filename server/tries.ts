// checks waiting on the human: a bead labelled tryIt.label carries a kit under tryIt.key in its
// metadata (what to try, where, what success looks like). the human gives one of three verdicts
// and each has fixed effects on the bead; see "ready to try" in the README. the kit is read
// leniently, since agents write it by hand
import { createHash } from 'node:crypto'
import { BdError, type Comment, type Issue, type IssueWithComments } from './bd'

export const VERDICTS = ['works', 'broken', 'cant'] as const
export type Verdict = (typeof VERDICTS)[number]

/** one kit primitive, as the quick-job kit defines them; unknown fields are kept */
export type KitItem =
  | { type: 'spec'; label: string; value: string }
  | { type: 'copy'; label: string; text: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'path'; label: string; path: string; href: string | null }
  | { type: 'qr'; label: string; text: string }
  | { type: 'image'; src: string; alt: string }

export interface TryStep {
  id: string
  title: string
  note: string | null
}

export interface TryLast {
  result: Verdict
  at: string
  note: string | null
}

export interface TryKit {
  title: string
  app: string | null
  where: string | null
  why: string | null
  verified: string | null
  expect: string | null
  shipped: string | null
  minutes: number | null
  kit: KitItem[]
  steps: TryStep[]
  /** the last verdict, written by the verdict route */
  last: TryLast | null
}

/** one bead's check as `/api/tries` lists it */
export interface TryEntry {
  revision: string
  id: string
  title: string
  status: Issue['status']
  /** the bead's labels, so a reader can apply the contract's own filters (a couldn't-check still flagged for agents) */
  labels: string[]
  /** null when the bead carries the label but no kit the board can read */
  try: TryKit | null
}

/** the stored note is cut here; the comment carries the whole of it */
export const MAX_NOTE_TEXT = 500

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function parseKitItem(value: unknown): KitItem | null {
  const r = record(value)
  if (!r) return null
  const label = str(r['label'])
  switch (r['type']) {
    case 'spec': {
      const v = str(r['value'])
      return label && v ? { type: 'spec', label, value: v } : null
    }
    case 'copy': {
      const text = str(r['text'])
      return text ? { type: 'copy', label: label ?? text, text } : null
    }
    case 'link': {
      const href = str(r['href'])
      return href ? { type: 'link', label: label ?? href, href } : null
    }
    case 'path': {
      const path = str(r['path'])
      return path ? { type: 'path', label: label ?? path, path, href: str(r['href']) } : null
    }
    case 'qr': {
      const text = str(r['text'])
      return text ? { type: 'qr', label: label ?? text, text } : null
    }
    case 'image': {
      const src = str(r['src'])
      return src ? { type: 'image', src, alt: str(r['alt']) ?? '' } : null
    }
    default:
      return null
  }
}

function parseLast(value: unknown): TryLast | null {
  const r = record(value)
  if (!r) return null
  const result = r['result']
  const at = str(r['at'])
  if (!at || typeof result !== 'string' || !(VERDICTS as readonly string[]).includes(result)) return null
  return { result: result as Verdict, at, note: str(r['note']) }
}

/** the raw stored kit under `key`, as an object to merge a verdict into */
export function rawTry(metadata: unknown, key: string): Record<string, unknown> | null {
  const meta = record(metadata)
  return meta ? record(meta[key]) : null
}

/** the kit stored under `key` in a bead's metadata, or null when there is none it can read */
export function parseTry(metadata: unknown, key: string): TryKit | null {
  const r = rawTry(metadata, key)
  if (!r) return null
  const title = str(r['title'])
  if (!title) return null
  const steps: TryStep[] = []
  const rawSteps = Array.isArray(r['steps']) ? r['steps'] : []
  rawSteps.forEach((item, i) => {
    if (typeof item === 'string' && item.trim()) {
      steps.push({ id: String(i + 1), title: item.trim(), note: null })
      return
    }
    const s = record(item)
    const stepTitle = s ? str(s['title']) : null
    if (s && stepTitle) steps.push({ id: str(s['id']) ?? String(i + 1), title: stepTitle, note: str(s['note']) })
  })
  const minutes = r['minutes']
  return {
    title,
    app: str(r['app']),
    where: str(r['where']),
    why: str(r['why']),
    verified: str(r['verified']),
    expect: str(r['expect']),
    shipped: str(r['shipped']),
    minutes: typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes : null,
    kit: (Array.isArray(r['kit']) ? r['kit'] : []).map(parseKitItem).filter((k): k is KitItem => k !== null),
    steps,
    last: parseLast(r['last']),
  }
}

// Hash the normalized instructions, independent of JSON key order and our own verdict bookkeeping.
export function tryRevision(issue: Pick<Issue, 'id' | 'title'>, kit: TryKit | null): string {
  const check = kit ? { ...kit, last: undefined } : null
  return createHash('sha256').update(JSON.stringify([issue.id, issue.title, check])).digest('hex')
}

/** throws unless `value` is one of the three verdicts */
export function assertVerdict(value: unknown): Verdict {
  if (typeof value !== 'string' || !(VERDICTS as readonly string[]).includes(value)) {
    throw new BdError(`verdict must be one of ${VERDICTS.join(', ')}`)
  }
  return value as Verdict
}

/** the note, trimmed; broken and cant need one, works takes one optionally */
export function assertVerdictNote(verdict: Verdict, value: unknown): string | null {
  if (value !== undefined && value !== null && typeof value !== 'string') throw new BdError('note must be a string')
  const note = typeof value === 'string' && value.trim() ? value.trim() : null
  if (!note && verdict !== 'works') {
    throw new BdError(
      verdict === 'broken' ? 'a broken verdict needs a note: what you saw' : "a couldn't-check verdict needs a note: what stopped you",
    )
  }
  return note
}

/** the comment the verdict leaves, written as the human */
export function verdictComment(verdict: Verdict, title: string, note: string | null, expect: string | null): string {
  if (verdict === 'works') {
    const parts = [`You tried ${title}: it works.`]
    if (expect) parts.push(`Expected: ${expect}`)
    if (note) parts.push(note)
    return parts.join('\n\n')
  }
  if (verdict === 'broken') return `You tried ${title}: still broken.\n\n${note ?? ''}`.trim()
  return `You couldn't check ${title}.\n\n${note ?? ''}`.trim()
}

/** a note as `try.last` and `try.pending` store it, cut at MAX_NOTE_TEXT; the comment carries the whole of it */
export function storedNote(note: string | null): string | null {
  return note && note.length > MAX_NOTE_TEXT ? `${note.slice(0, MAX_NOTE_TEXT - 1)}…` : note
}

/** the stored kit with `last` set and any `pending` marker gone; every other field is kept as written */
export function withLast(
  raw: Record<string, unknown>,
  last: { result: Verdict; at: Date; note: string | null },
): Record<string, unknown> {
  const { pending: _pending, ...rest } = raw
  return { ...rest, last: { result: last.result, at: last.at.toISOString(), note: storedNote(last.note) } }
}

/**
 * the stored kit with a `pending` marker: a verdict whose comment is about to be written and whose
 * labels, status and `last` are not settled yet. written before the comment, so a retry at any
 * later time can tell that comment is its own and never posts it twice
 */
export function withPending(
  raw: Record<string, unknown>,
  pending: { result: Verdict; at: Date; note: string | null },
): Record<string, unknown> {
  return { ...raw, pending: { result: pending.result, at: pending.at.toISOString(), note: storedNote(pending.note) } }
}

/** the unfinished verdict a `pending` marker records, or null */
export function parsePending(raw: Record<string, unknown> | null): TryLast | null {
  return raw ? parseLast(raw['pending']) : null
}

// bd stores comment times to the second, the marker to the millisecond
const CLOCK_SLACK_MS = 1_000

const sameText = (a: string, b: string) => a.trim() === b.trim()
const notBefore = (iso: string, since: string) => {
  const at = Date.parse(iso)
  const from = Date.parse(since)
  return Number.isFinite(at) && Number.isFinite(from) && at >= from - CLOCK_SLACK_MS
}

/**
 * whether the comment for this verdict is already on the bead, so a retry finishes the rest
 * without a second one. two cases, neither with a time window:
 * - an unfinished verdict (`pending`) with the same result and note: its comment is any of the
 *   human's comments with this text written since the marker
 * - a finished one (`last`) with the same result and note, whose comment is still the newest on
 *   the bead: a double click or a resent cant. once anyone comments after it, it is a new round
 */
export function verdictPosted(
  raw: Record<string, unknown> | null,
  comments: Comment[],
  author: string,
  verdict: Verdict,
  note: string | null,
  text: string,
): { posted: boolean; at: string } | null {
  const matches = (mark: TryLast | null) => mark && mark.result === verdict && mark.note === storedNote(note)
  const pending = parsePending(raw)
  if (pending && matches(pending)) {
    const posted = comments.some((c) => c.author === author && sameText(c.text, text) && notBefore(c.created_at, pending.at))
    return { posted, at: pending.at }
  }
  const last = raw ? parseLast(raw['last']) : null
  const newest = comments[comments.length - 1]
  if (last && matches(last) && newest && newest.author === author && sameText(newest.text, text) && notBefore(newest.created_at, last.at)) {
    return { posted: true, at: last.at }
  }
  return null
}

/**
 * a Works verdict that closed its bead but did not get the label off: closed, still labelled, and
 * the kit says works (`pending`, or `last` as an earlier version left it). nothing lists a closed
 * bead, so the server finishes these itself
 */
export function unfinishedWorks(issue: Issue, label: string, key: string): TryLast | null {
  if (issue.status !== 'closed' || !issue.labels.includes(label)) return null
  const raw = rawTry(issue['metadata'], key)
  const pending = parsePending(raw)
  if (pending) return pending.result === 'works' ? pending : null
  const last = raw ? parseLast(raw['last']) : null
  return last?.result === 'works' ? last : null
}

/**
 * snoozed or iced: bd's deferred status, or a defer date still ahead. a snooze whose date has
 * passed counts as awake, as bd reopens it on its next ready read
 */
export function isDeferred(issue: Issue, now: Date): boolean {
  const until = typeof issue['defer_until'] === 'string' ? Date.parse(issue['defer_until'] as string) : Number.NaN
  if (Number.isFinite(until)) return until > now.getTime()
  return issue.status === 'deferred'
}

/** every bead that is not closed or deferred and carries the label, kit or not, sorted by app then title */
export function tryEntries(corpus: IssueWithComments[], label: string, key: string, now = new Date()): TryEntry[] {
  const out: TryEntry[] = []
  for (const { issue } of corpus) {
    if (issue.status === 'closed' || !issue.labels.includes(label) || isDeferred(issue, now)) continue
    const kit = parseTry(issue['metadata'], key)
    out.push({ id: issue.id, title: issue.title, status: issue.status, labels: [...issue.labels], try: kit, revision: tryRevision(issue, kit) })
  }
  const app = (e: TryEntry) => e.try?.app ?? '￿'
  return out.sort((a, b) => app(a).localeCompare(app(b)) || (a.try?.title ?? a.title).localeCompare(b.try?.title ?? b.title))
}
