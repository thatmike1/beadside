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
  }
}
