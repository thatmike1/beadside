// what a "Loose ends" view lists: beads overdue or due within the week, and the day's three stale
// picks. the same rules as the inbox on master (ui/src/inbox.ts there), read off board summaries

import type { BeadSummary } from './board-types'

/** a bead untouched this many days is stale */
export const STALE_DAYS = 30
/** a due date before this many days from the start of today counts as due */
export const DUE_WITHIN_DAYS = 7
/** stale beads asked about each day */
export const STALE_PER_DAY = 3

const DAY_MS = 86_400_000

const time = (iso: string | null | undefined): number => {
  const t = iso ? Date.parse(iso) : Number.NaN
  return Number.isNaN(t) ? Number.NaN : t
}

/** the local calendar day, 2026-10-13 */
export function localDay(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function startOfDay(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

/** overdue once the due time has passed, soon when due before the same weekday next week */
export function dueState(bead: Pick<BeadSummary, 'status' | 'due'>, now: Date): 'overdue' | 'soon' | null {
  if (bead.status === 'closed') return null
  const due = time(bead.due)
  if (Number.isNaN(due)) return null
  if (due < now.getTime()) return 'overdue'
  return due < startOfDay(now) + DUE_WITHIN_DAYS * DAY_MS ? 'soon' : null
}

/**
 * open work nobody touched for STALE_DAYS. parked, pinned and snoozed beads never go stale, nor
 * do captured thoughts or a check waiting on the human, whose age means nothing
 */
export function isStale(bead: BeadSummary, now: Date): boolean {
  const workable = bead.status === 'open' || bead.status === 'in_progress' || bead.status === 'blocked'
  if (!workable || bead.thought || bead.readyToTry) return false
  const touched = time(bead.updated)
  return !Number.isNaN(touched) && now.getTime() - touched >= STALE_DAYS * DAY_MS
}

/** every stale bead, oldest touch first */
export function staleBeads(beads: BeadSummary[], now: Date): BeadSummary[] {
  return beads.filter((b) => isStale(b, now)).sort((a, b) => a.updated.localeCompare(b.updated) || a.id.localeCompare(b.id))
}

/** whole days since the bead was last touched */
export function daysUntouched(bead: Pick<BeadSummary, 'updated'>, now: Date): number {
  return Math.floor((now.getTime() - time(bead.updated)) / DAY_MS)
}

/** fnv-1a, enough to shuffle ids by day without a dependency */
function hash(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export interface StalePicks {
  day: string
  ids: string[]
}

/**
 * the day's stale picks. a pick stored for today holds, so a bead that leaves (kept, snoozed,
 * closed) is not replaced until tomorrow. a new day draws `count` beads in an order seeded by the
 * date, so one ignored bead does not come back every morning while older ones wait
 */
export function dailyPicks(stale: { id: string }[], day: string, stored: StalePicks | null, count = STALE_PER_DAY): StalePicks {
  if (stored && stored.day === day) return stored
  const ids = stale
    .map((b) => b.id)
    .sort((a, b) => hash(`${day}:${a}`) - hash(`${day}:${b}`) || a.localeCompare(b))
    .slice(0, count)
  return { day, ids }
}

export interface LooseEnds {
  /** overdue first, then by due date; ready-to-try beads have no deadline and stay out */
  due: (BeadSummary & { dueState: 'overdue' | 'soon' })[]
  /** today's picks that are still stale */
  stale: BeadSummary[]
  /** every stale bead, for a count */
  staleTotal: number
  /** how many beads were picked today, settled ones included */
  picked: number
}

/** the loose ends on a board, given today's picks */
export function looseEnds(beads: BeadSummary[], now: Date, picks: string[]): LooseEnds {
  const due = beads
    .filter((b) => !b.readyToTry)
    .flatMap((b) => {
      const state = dueState(b, now)
      return state ? [{ ...b, dueState: state }] : []
    })
    .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? '') || a.id.localeCompare(b.id))
  const stale = staleBeads(beads, now)
  const byId = new Map(stale.map((b) => [b.id, b]))
  return {
    due,
    stale: picks.map((id) => byId.get(id)).filter((b): b is BeadSummary => b !== undefined),
    staleTotal: stale.length,
    picked: picks.length,
  }
}

const shortDate = (t: number, now: Date) => {
  const d = new Date(t)
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}

/** "overdue, was due 2 Dec", "due today", "due 12 Dec", as master's inbox words it */
export function dueText(due: string, now: Date): string {
  const t = time(due)
  if (Number.isNaN(t)) return 'due date unreadable'
  if (t < now.getTime()) return new Date(t).toDateString() === now.toDateString() ? 'due today, the hour has passed' : `overdue, was due ${shortDate(t, now)}`
  return new Date(t).toDateString() === now.toDateString() ? 'due today' : `due ${shortDate(t, now)}`
}

/**
 * the due words of a row in Loose ends. once settled the row says what is true now, the new date,
 * never the overdue it was; until the new date shows, nothing
 */
export function dueRowWords(due: string | null, settled: boolean, now: Date): { why: string; hot: boolean } {
  if (!settled) return due ? { why: dueText(due, now), hot: dueState({ status: 'open', due }, now) === 'overdue' } : { why: '', hot: false }
  if (!due) return { why: 'no due date now', hot: false }
  const t = time(due)
  if (Number.isNaN(t) || t < now.getTime()) return { why: '', hot: false }
  return { why: `now ${dueText(due, now)}`, hot: false }
}

/** "untouched 45 days, since 19 Oct" */
export function untouchedText(bead: Pick<BeadSummary, 'updated'>, now: Date): string {
  return `untouched ${daysUntouched(bead, now)} days, since ${shortDate(time(bead.updated), now)}`
}

/** what a loose end's button did, for the row it leaves behind */
export type LooseAction = { kind: 'redate'; due: string } | { kind: 'keep' } | { kind: 'snooze' } | { kind: 'close' }

/** the words a settled row keeps, so you can see what you did before it leaves */
export function settledText(action: LooseAction): string {
  switch (action.kind) {
    case 'redate':
      return action.due.startsWith('+') ? `re-dated ${action.due.slice(1)} on` : `re-dated to ${action.due}`
    case 'keep':
      return 'kept for 30 days'
    case 'snooze':
      return 'snoozed four weeks'
    case 'close':
      return 'closed as stale'
  }
}

/** the reason a stale close leaves on the bead, as master's */
export const STALE_CLOSE_REASON = 'stale, closed from beadside'

/** a date input's value is a whole date bd reads: 2026-12-24, in a sane year */
export function validPick(value: string, now: Date): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return false
  const year = Number(m[1])
  return year >= now.getFullYear() - 1 && year <= now.getFullYear() + 10 && !Number.isNaN(Date.parse(value))
}

/**
 * the due part of a loose-ends line, overdue and due this week counted apart: one bead three
 * weeks late is "1 overdue", never "1 due this week, 1 overdue"
 */
export function dueWords(due: { dueState: 'overdue' | 'soon' }[]): string[] {
  const overdue = due.filter((b) => b.dueState === 'overdue').length
  const soon = due.length - overdue
  const parts: string[] = []
  if (overdue) parts.push(`${overdue} overdue`)
  if (soon) parts.push(`${soon} due this week`)
  return parts
}
