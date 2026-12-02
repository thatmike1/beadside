// the wall's lanes, derived from one payload. each lane is an answer to a question, and each
// keeps an ordered list of bead ids so the keyboard can walk it.
import type { Card, Home, Wall } from './api'
import { dayHeading, daysBack } from './time'

export type LaneId = 'wants' | 'try' | 'talk' | 'moved' | 'homes' | 'stage'

export const LANE_ORDER: readonly LaneId[] = ['wants', 'try', 'talk', 'moved', 'homes', 'stage']

export interface Group<T = Card> {
  key: string
  title: string
  note?: string
  items: T[]
}

export interface WantsModel {
  asks: Card[]
  needs: Card[]
  due: Card[]
  replies: Card[]
  parked: Card[]
  count: number
}

export interface Model {
  wall: Wall
  byId: Map<string, Card>
  wants: WantsModel
  tries: Group[]
  tryCount: number
  talks: Group[]
  talkCount: number
  talkParked: Card[]
  /** what moved, newest first, in day groups; the first `movedNear` groups are the last three days */
  moved: Group[]
  movedNear: number
  movedToday: number
  homesByLane: Group<Home>[]
  loose: Card[]
  thoughts: Card[]
  pinned: Card[]
}

/** a virtual home: beads with no epic, and the thoughts drawer */
export const LOOSE = '~loose'
export const THOUGHTS = '~thoughts'

const has = (card: Card, flag: string): boolean => card.flags.includes(flag)
const live = (card: Card): boolean => card.status !== 'closed' && card.status !== 'deferred'
const newestFirst = (a: Card, b: Card): number => (a.moved < b.moved ? 1 : a.moved > b.moved ? -1 : 0)

const REPLY_DAYS = 7
const MOVED_DAYS = 7
const MOVED_NEAR_DAYS = 3
const SHAPES: Record<string, string> = {
  decide: 'pick between named options',
  explore: 'open direction, think it through',
  grill: 'a plan to pressure-test',
}

export function buildModel(wall: Wall, seen: Record<string, string>, now = new Date()): Model {
  const byId = new Map(wall.cards.map((card) => [card.id, card]))
  const open = wall.cards.filter((card) => card.status !== 'closed')

  const asks = open.filter((card) => card.ask)
  const needs = open.filter((card) => has(card, 'needs-mike') && live(card) && !card.ask).sort(newestFirst)
  const taken = new Set([...asks, ...needs].map((card) => card.id))
  const soon = new Date(now.getTime() + 7 * 86_400_000).toISOString()
  const due = open.filter((card) => card.due && card.due <= soon && live(card) && !taken.has(card.id))
  for (const card of due) taken.add(card.id)
  const replies = open
    .filter((card) => card.reply && !taken.has(card.id) && daysBack(card.reply.at, now) <= REPLY_DAYS && (seen[card.id] ?? '') < card.reply.at)
    .sort((a, b) => (a.reply!.at < b.reply!.at ? 1 : -1))
  const parked = open.filter((card) => has(card, 'needs-mike') && card.status === 'deferred')
  const wants: WantsModel = { asks, needs, due, replies, parked, count: asks.length + needs.length + due.length + replies.length }

  const homeTitle = (card: Card): string => wall.homes.find((home) => home.id === card.home)?.title ?? 'no home yet'

  const tryCards = open.filter((card) => has(card, 'try-it') && live(card))
  const tries = groupBy(tryCards, (card) => card.tryApp ?? homeTitle(card))
    .map(([title, items]) => ({ key: title, title, items: items.sort(newestFirst) }))
    .sort((a, b) => b.items.length - a.items.length || a.title.localeCompare(b.title))

  const talkCards = open.filter((card) => has(card, 'talk-first') && card.status !== 'deferred')
  const talks = ['decide', 'grill', 'explore', '']
    .map((shape) => ({
      key: shape || 'unshaped',
      title: shape || 'no shape yet',
      note: SHAPES[shape] ?? 'the bead does not say how the talk starts',
      items: talkCards.filter((card) => (card.shape && card.shape in SHAPES ? card.shape : '') === shape).sort(newestFirst),
    }))
    .filter((group) => group.items.length)
  const talkParked = open.filter((card) => has(card, 'talk-first') && card.status === 'deferred')

  const stream = wall.cards
    .filter((card) => card.state.source !== 'description' && card.state.source !== 'none' && daysBack(card.moved, now) < MOVED_DAYS)
    .sort(newestFirst)
  const moved = groupBy(stream, (card) => dayHeading(card.moved, now)).map(([title, items]) => ({ key: title, title, items }))
  const movedNear = moved.filter((group) => daysBack(group.items[0]!.moved, now) < MOVED_NEAR_DAYS).length

  const homesByLane: Group<Home>[] = [...wall.lanes.map((lane) => lane.label), null]
    .map((label) => ({
      key: label ?? 'none',
      title: label ?? 'no lane',
      note: wall.lanes.find((lane) => lane.label === label)?.note ?? '',
      items: wall.homes.filter((home) => home.lane === label),
    }))
    .filter((group) => group.items.length)

  const tasks = open.filter((card) => card.type !== 'epic')
  const thoughts = tasks.filter((card) => has(card, 'random-thought')).sort(newestFirst)
  const loose = tasks.filter((card) => !card.home && !has(card, 'random-thought') && card.status !== 'pinned').sort(newestFirst)
  const pinned = open.filter((card) => card.status === 'pinned')

  return {
    wall,
    byId,
    wants,
    tries,
    tryCount: tryCards.length,
    talks,
    talkCount: talkCards.length,
    talkParked,
    moved,
    movedNear,
    movedToday: stream.filter((card) => daysBack(card.moved, now) === 0).length,
    homesByLane,
    loose,
    thoughts,
    pinned,
  }
}

export interface HomeSections {
  moving: Card[]
  open: Card[]
  parked: Card[]
  thoughts: Card[]
  done: Card[]
}

/** one home's beads in the order a reader wants them: what is moving, what waits, what is parked */
export function homeSections(cards: readonly Card[], home: string): HomeSections {
  const mine = home === THOUGHTS ? cards.filter((card) => has(card, 'random-thought')) : cards.filter((card) => (home === LOOSE ? !card.home && card.status !== 'pinned' : card.home === home))
  const tasks = mine.filter((card) => card.type !== 'epic')
  const thought = (card: Card): boolean => home !== THOUGHTS && has(card, 'random-thought')
  return {
    moving: tasks.filter((card) => card.status === 'in_progress' && !thought(card)).sort(newestFirst),
    open: tasks.filter((card) => ['open', 'blocked', 'pinned'].includes(card.status) && !thought(card)).sort(newestFirst),
    parked: tasks.filter((card) => card.status === 'deferred' && !thought(card)).sort(newestFirst),
    thoughts: tasks.filter((card) => thought(card) && card.status !== 'closed').sort(newestFirst),
    done: tasks.filter((card) => card.status === 'closed').sort(newestFirst),
  }
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): [string, T[]][] {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = out.get(k)
    if (list) list.push(item)
    else out.set(k, [item])
  }
  return [...out.entries()]
}

/** which lanes stand open at a window width; the rest fold to spines */
export interface LaneFit {
  open: Set<LaneId>
}

export const LANE_MIN: Record<LaneId, number> = { wants: 320, try: 290, talk: 290, moved: 380, homes: 250, stage: 360 }
export const SPINE = 54

/** lanes fold in this order when the window is too narrow, never the one just opened */
const FOLD_ORDER: readonly LaneId[] = ['talk', 'try', 'stage', 'homes', 'moved', 'wants']

export function fitLanes(width: number, shut: ReadonlySet<LaneId>, keep: LaneId | null): Set<LaneId> {
  const open = new Set(LANE_ORDER.filter((lane) => !shut.has(lane)))
  const used = () => LANE_ORDER.reduce((sum, lane) => sum + (open.has(lane) ? LANE_MIN[lane] : SPINE), 0)
  for (const lane of FOLD_ORDER) {
    if (used() <= width) break
    if (lane !== keep && open.size > 1) open.delete(lane)
  }
  return open
}
