// what the views derive from one board payload: homes, the wall of what waits, the feed
import type { BeadSummary, BoardPayload, LaneInfo, WaitKind } from './board-types'
import { daysSince } from './format'
import { markHomes, NO_HOME_MARK, type HomeMark } from './home-mark'
import { replyLane, type HoldState } from './seen-hold'

export interface Home {
  /** the epic's id, or NO_HOME */
  id: string
  title: string
  lane: string | null
  epic: BeadSummary | null
  /** open beads anywhere under it */
  open: BeadSummary[]
  /** the newest state line under it, the epic's own included */
  latest: BeadSummary | null
  waiting: number
  /** open beads under it that carry pictures, newest first */
  withPictures: BeadSummary[]
  /** its icon and colour */
  mark: HomeMark
}

export const NO_HOME = '_none'

export interface Model {
  board: BoardPayload
  byId: Map<string, BeadSummary>
  /** the home a bead lives in: its nearest epic ancestor */
  homeOf: (id: string) => Home | null
  /** the icon and colour of the home a bead lives in, the no-home mark when it has none */
  markOf: (id: string) => HomeMark
  homes: Home[]
  homesByLane: Map<string | null, Home[]>
  noHome: Home
  lanes: LaneInfo[]
  laneOf: (label: string | null) => LaneInfo | null
  wall: Record<WaitKind, BeadSummary[]>
  /**
   * the Replies lane as it shows: the unread replies (`wall.reply`) with the one open in the
   * reader kept in place and the ones read this visit at the foot. `readReplies` are the dimmed
   * rows; counts come from `wall.reply`
   */
  replies: BeadSummary[]
  readReplies: Set<string>
  feed: BeadSummary[]
  /**
   * ready to try, newest shipped first: the run-through's order. every open, awake bead with the
   * try-it label, whatever else waits on it (`wall.try` holds only those with nothing stronger),
   * the same set /api/tries lists
   */
  tries: BeadSummary[]
  thoughts: BeadSummary[]
  pinned: BeadSummary[]
  openCount: number
}

const activity = (b: BeadSummary) => b.latest?.at ?? b.updated

export const isOpen = (b: BeadSummary) => b.status !== 'closed'

export function buildModel(board: BoardPayload, hold: HoldState = { read: [], holding: null }): Model {
  const byId = new Map(board.beads.map((b) => [b.id, b]))
  const epicOf = new Map<string, string | null>()
  const nearestEpic = (id: string): string | null => {
    if (epicOf.has(id)) return epicOf.get(id)!
    let at = byId.get(id)?.parent ?? null
    let found: string | null = null
    for (let hops = 0; at && hops < 8; hops++) {
      const bead = byId.get(at)
      if (!bead) break
      if (bead.type === 'epic') {
        found = bead.id
        break
      }
      at = bead.parent
    }
    epicOf.set(id, found)
    return found
  }

  const homes = new Map<string, Home>()
  const blank = (id: string, title: string, lane: string | null, epic: BeadSummary | null): Home => ({
    id,
    title,
    lane,
    epic,
    open: [],
    latest: epic,
    waiting: 0,
    withPictures: [],
    mark: NO_HOME_MARK,
  })
  for (const b of board.beads) {
    if (b.type === 'epic' && isOpen(b)) homes.set(b.id, blank(b.id, b.title, b.lane, b))
  }
  const noHome = blank(NO_HOME, 'No home yet', null, null)

  const thoughts: BeadSummary[] = []
  for (const b of board.beads) {
    if (!isOpen(b)) continue
    if (b.thought) {
      thoughts.push(b)
      continue
    }
    if (b.type === 'epic' && homes.has(b.id)) continue
    const epic = nearestEpic(b.id)
    const home = (epic && homes.get(epic)) || (b.parent ? null : noHome)
    // a child of a closed or missing epic still needs a home
    const target = home ?? noHome
    target.open.push(b)
    if (b.wait && b.wait !== 'try' && b.wait !== 'talk') target.waiting++
    if (!target.latest || activity(b) > activity(target.latest)) target.latest = b
  }
  for (const home of [...homes.values(), noHome]) {
    home.open.sort((a, b) => activity(b).localeCompare(activity(a)))
    home.withPictures = home.open.filter((b) => b.pictureTotal > 0)
    if (home.epic?.pictureTotal) home.withPictures.unshift(home.epic)
  }

  const lanes = board.lanes
  const marks = markHomes(
    [...homes.values()].map((h) => ({ id: h.id, title: h.title, laneColor: lanes.find((l) => l.label === h.lane)?.color ?? null })),
  )
  for (const home of homes.values()) home.mark = marks.get(home.id) ?? NO_HOME_MARK
  const homesByLane = new Map<string | null, Home[]>()
  for (const home of homes.values()) {
    const key = lanes.some((l) => l.label === home.lane) ? home.lane : null
    const list = homesByLane.get(key) ?? []
    list.push(home)
    homesByLane.set(key, list)
  }
  for (const list of homesByLane.values()) {
    list.sort((a, b) => (b.latest ? activity(b.latest) : '').localeCompare(a.latest ? activity(a.latest) : ''))
  }

  const wall: Record<WaitKind, BeadSummary[]> = { decide: [], ask: [], reply: [], quick: [], try: [], talk: [] }
  for (const b of board.beads) if (b.wait) wall[b.wait].push(b)
  for (const list of Object.values(wall)) list.sort((a, b) => (b.waitAt ?? '').localeCompare(a.waitAt ?? ''))

  const replies = replyLane(board.beads, hold)

  // what moved: the newest word on each bead in the last week, your own notes left out
  const feed = board.beads
    .filter((b) => b.latest && b.latest.who !== 'you' && daysSince(b.latest.at) < 7 && !b.thought && b.type !== 'epic')
    .sort((a, b) => b.latest!.at.localeCompare(a.latest!.at))
    .slice(0, 120)

  thoughts.sort((a, b) => b.created.localeCompare(a.created))

  const homeOf = (id: string): Home | null => {
    if (homes.has(id)) return homes.get(id)!
    const epic = nearestEpic(id)
    return (epic && homes.get(epic)) || null
  }

  return {
    board,
    byId,
    homeOf,
    markOf: (id) => homeOf(id)?.mark ?? NO_HOME_MARK,
    homes: [...homes.values()],
    homesByLane,
    noHome,
    lanes,
    laneOf: (label) => lanes.find((l) => l.label === label) ?? null,
    wall,
    replies: replies.rows,
    readReplies: replies.read,
    feed,
    tries: readyToTry(board.beads),
    thoughts,
    pinned: board.beads.filter((b) => b.status === 'pinned'),
    openCount: board.beads.filter((b) => isOpen(b) && !b.thought).length,
  }
}

/** every open bead ready to try and not snoozed, newest shipped first */
export function readyToTry(beads: BeadSummary[]): BeadSummary[] {
  const at = (b: BeadSummary) => b.shipped ?? b.updated
  return beads.filter((b) => b.readyToTry && !b.snoozed && isOpen(b)).sort((a, b) => at(b).localeCompare(at(a)) || a.id.localeCompare(b.id))
}

/** how each wall lane reads */
export const WAIT_COPY: Record<WaitKind, { title: string; note: string; tape: string }> = {
  decide: { title: 'Decide', note: 'a call only you can make', tape: 'your call' },
  ask: { title: 'Decide', note: 'a call only you can make', tape: 'answer' },
  reply: { title: 'Replies', note: 'an agent answered your note', tape: 'read reply' },
  quick: { title: 'Quick jobs', note: 'a few minutes by hand, kit ready', tape: 'do it' },
  try: { title: 'Ready to try', note: 'shipped, only you can check it on the real thing', tape: 'ready to try' },
  talk: { title: 'Talk first', note: 'wants a conversation before any work', tape: 'talk' },
}
