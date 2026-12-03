// what waits on you, by how long it has waited, on a scale with two speeds: one column per day
// for this week, today on the right, then one column per week back to seven weeks and more. the
// front page draws it beside the statement
import type { BeadSummary } from './board-types'
import type { Model } from './model'

export type WaitKind = 'call' | 'reply' | 'talk'

export interface Waiting {
  bead: BeadSummary
  kind: WaitKind
}

/**
 * every bead that waits on you, as the lanes hold them, less the pinned ones: a bead he pinned is
 * parked by his own choice (a collector nobody answers), so it never counts as having waited
 */
export function waitingOf(model: Pick<Model, 'wall'>): Waiting[] {
  const as = (kind: WaitKind) => (bead: BeadSummary) => ({ bead, kind })
  return [
    ...[...model.wall.decide, ...model.wall.ask, ...model.wall.quick].map(as('call')),
    ...model.wall.reply.map(as('reply')),
    ...model.wall.talk.map(as('talk')),
  ].filter((item) => item.bead.status !== 'pinned')
}

/** weeks drawn one by one before this week's days; older waits share the leftmost column */
export const SPAN_WEEKS = 7
/** the columns, oldest first: 7w+, 6w … 1w, then 6d … 1d, today */
export const COLUMN_LABELS = [
  ...Array.from({ length: SPAN_WEEKS }, (_, i) => `${SPAN_WEEKS - i}w${i === 0 ? '+' : ''}`),
  ...Array.from({ length: 6 }, (_, i) => `${6 - i}d`),
  'today',
]
const COLUMNS = COLUMN_LABELS.length

const DAY = 86_400_000
const KIND_ORDER: WaitKind[] = ['call', 'reply', 'talk']

const startOfDay = (t: number) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * since when a bead has waited on you: a moment no edit moves (the server's `waitAt`), else the
 * day it was filed. never its last update: a priority change and its undo would make an old wait
 * come in today
 */
export const waitedSince = (bead: BeadSummary): string => bead.waitAt ?? bead.created

/** true when the only date for a wait is the day the bead was filed: the chart says filed, not waited */
export const datedByFiling = (bead: BeadSummary): boolean => !bead.waitAt || bead.waitFrom === 'filed'

/** whole days a bead has waited, counted in calendar days: 0 is today */
export function daysWaited(bead: BeadSummary, now: number): number {
  const t = Date.parse(waitedSince(bead))
  if (!Number.isFinite(t)) return SPAN_WEEKS * 7
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(t)) / DAY))
}

/** the column a wait of so many days falls in: today is the last, a week or more counts in weeks */
export function columnOf(days: number): number {
  if (days < 7) return COLUMNS - 1 - days
  return SPAN_WEEKS - Math.min(Math.floor(days / 7), SPAN_WEEKS)
}

/**
 * the columns, oldest first (see COLUMN_LABELS). inside a column calls come first, then replies,
 * then talks, the longest waiting first within each
 */
export function waitColumns(waiting: Waiting[], now: number): Waiting[][] {
  const columns: Waiting[][] = Array.from({ length: COLUMNS }, () => [])
  for (const item of waiting) columns[columnOf(daysWaited(item.bead, now))]!.push(item)
  for (const column of columns)
    column.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || waitedSince(a.bead).localeCompare(waitedSince(b.bead)))
  return columns
}

/** the sentence over the chart: what came in today, and what has waited longest */
export function waitTakeaway(waiting: Waiting[], now: number): string {
  if (!waiting.length) return 'Nothing waits on you.'
  const today = waiting.filter((w) => daysWaited(w.bead, now) === 0).length
  const oldest = waiting.reduce((a, b) => (daysWaited(b.bead, now) > daysWaited(a.bead, now) ? b : a))
  const days = daysWaited(oldest.bead, now)
  const what = oldest.kind === 'call' ? 'call' : oldest.kind === 'reply' ? 'reply' : 'talk'
  const first = today === 0 ? 'Nothing new today' : `${today} came in today`
  if (days === 0) return `${first}.`
  const span = spanWords(days)
  // a wait dated only by its filing: say how old the bead is, which is what the date really is
  if (datedByFiling(oldest.bead)) return `${first}; the oldest ${what} was filed ${span} ago.`
  return `${first}; the oldest ${what} has waited ${span}.`
}

/** a span of whole days in words: a day, 3 days, a week, 3 weeks */
export function spanWords(days: number): string {
  const weeks = Math.floor(days / 7)
  return weeks >= 1 ? (weeks === 1 ? 'a week' : `${weeks} weeks`) : days === 1 ? 'a day' : `${days} days`
}

/** a tile's own words for its date: how long it has waited, or when it was filed */
export function waitWords(bead: BeadSummary, now: number): string {
  const days = daysWaited(bead, now)
  if (datedByFiling(bead)) return days === 0 ? 'filed today' : `filed ${spanWords(days)} ago`
  return days === 0 ? 'came in today' : `waiting ${spanWords(days)}`
}
