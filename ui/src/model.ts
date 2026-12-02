// how the wall is cut: what is yours, what moved in the week by day, what stays quiet

import type { Dispatch, YoursKind } from './api'

const DAY = 86_400_000

export function localDay(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 09:14 today, yesterday 18:02, Mon 30 Nov, 12 Oct, 3 Mar 2025 */
export function when(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const today = localDay(now.toISOString())
  const day = localDay(iso)
  if (day === today) return time
  if (day === localDay(new Date(now.getTime() - DAY).toISOString())) return `yesterday ${time}`
  const age = (now.getTime() - d.getTime()) / DAY
  if (age < 6) return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/** "3 weeks ago" style, for how old a latest word is */
export function ago(iso: string, now = new Date()): string {
  const days = Math.floor((now.getTime() - new Date(iso).getTime()) / DAY)
  if (days < 1) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.round(days / 7)} weeks ago`
  return `${Math.round(days / 30)} months ago`
}

export const YOURS_WHY: Record<YoursKind, string> = {
  reply: 'answered your note',
  decide: 'your call',
  due: 'due',
  try: 'ready to try',
  quick: 'quick job',
  talk: 'talk first',
  thought: 'random thought',
}

/** the shelves: kinds that wait on Mike but are not today's tiles */
export const SHELVES: { kind: YoursKind; title: string; line: string }[] = [
  { kind: 'try', title: 'ready to try', line: 'shipped, only you can check it on the real thing' },
  { kind: 'quick', title: 'quick jobs', line: 'a few minutes of hands only you have' },
  { kind: 'talk', title: 'talks to have', line: 'starts with a conversation, not a build' },
  { kind: 'thought', title: 'random thoughts', line: 'captured so they stay close, not backlog' },
]

export interface WallCut {
  /** open replies, decisions and dues: the big tiles */
  now: Dispatch[]
  /** replies on beads that closed: one compact strip */
  answeredClosed: Dispatch[]
  shelves: Record<string, Dispatch[]>
  /** the week, newest day first, each day's beads newest first */
  days: { day: string; label: string; beads: Dispatch[] }[]
  /** open beads that did not move in the week */
  quiet: number
  pinned: Dispatch[]
}

const moment = (d: Dispatch) => (d.yours?.kind === 'reply' ? d.yours.since : d.updated_at)

const isWorkBead = (d: Dispatch) => d.type !== 'epic'

export function cutWall(beads: Dispatch[], seen: ReadonlySet<string>, now = new Date()): WallCut {
  const nowTiles: Dispatch[] = []
  const answeredClosed: Dispatch[] = []
  const shelves: Record<string, Dispatch[]> = {}
  const pinned: Dispatch[] = []
  const placed = new Set<string>()
  for (const d of beads) {
    if (d.status === 'pinned') pinned.push(d)
    const kind = d.yours?.kind
    if (!kind) continue
    if (kind === 'reply' && seen.has(`${d.id}@${d.reply?.at}`)) continue
    if (kind === 'reply' && d.status === 'closed') {
      answeredClosed.push(d)
      placed.add(d.id)
    } else if (kind === 'reply' || kind === 'decide' || kind === 'due') {
      nowTiles.push(d)
      placed.add(d.id)
    } else {
      ;(shelves[kind] ??= []).push(d)
      if (kind === 'thought') placed.add(d.id)
    }
  }
  // due first, then whatever moved last: a fresh answer and a fresh call read alike
  nowTiles.sort((a, b) => {
    const due = Number(b.yours!.kind === 'due') - Number(a.yours!.kind === 'due')
    return due || (moment(a) < moment(b) ? 1 : -1)
  })
  answeredClosed.sort((a, b) => (a.reply!.at < b.reply!.at ? 1 : -1))
  for (const list of Object.values(shelves)) list.sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))

  const weekStart = now.getTime() - 7 * DAY
  const moved = beads
    .filter((d) => isWorkBead(d) && !placed.has(d.id) && Date.parse(d.updated_at) >= weekStart)
    .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
  const byDay = new Map<string, Dispatch[]>()
  for (const d of moved) {
    const key = localDay(d.updated_at)
    byDay.set(key, [...(byDay.get(key) ?? []), d])
  }
  const today = localDay(now.toISOString())
  const yesterday = localDay(new Date(now.getTime() - DAY).toISOString())
  const days = [...byDay.entries()].map(([day, list]) => ({
    day,
    label:
      day === today
        ? 'Today'
        : day === yesterday
          ? 'Yesterday'
          : new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' }),
    beads: list,
  }))
  const quiet = beads.filter(
    (d) => isWorkBead(d) && d.status !== 'closed' && !placed.has(d.id) && Date.parse(d.updated_at) < weekStart,
  ).length
  return { now: nowTiles, answeredClosed, shelves, days, quiet, pinned }
}

/** a home's beads: what moved in the week first, the rest by last touch */
export function homeBeads(beads: Dispatch[], homeId: string | null): Dispatch[] {
  return beads
    .filter((d) => d.status !== 'closed' && d.id !== homeId && (homeId ? d.home?.id === homeId : !d.home && d.type !== 'epic'))
    .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
}

export function isFresh(d: Dispatch, now = new Date()): boolean {
  return now.getTime() - Date.parse(d.updated_at) < 7 * DAY
}
