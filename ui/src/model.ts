// the wall as the ui reads it: beads sorted onto their homes, homes onto lanes, and what each
// bead wants from the human

import type { LaneConfig, Wall, WallBead } from './api'

/** what a bead wants from the human right now; null when the move is not his */
export type Want = 'answer' | 'reply' | 'try' | 'talk'

/** how a bead is drawn on its strand */
export type Weight = 'yours' | 'moving' | 'open' | 'quiet'

export const WANT_WORDS: Record<Want, string> = {
  answer: 'wants an answer',
  reply: 'replied to you',
  try: 'ready to try',
  talk: 'wants a talk',
}

const WANT_ORDER: Want[] = ['answer', 'reply', 'try', 'talk']

export function wantOf(bead: WallBead, seen: Record<string, string>): Want | null {
  // a snoozed bead asks for nothing until it comes back
  if (bead.status === 'closed' || bead.status === 'deferred') return null
  if (bead.flag === 'answer') return 'answer'
  if (bead.reply && (seen[bead.id] ?? '') < bead.reply.at) return 'reply'
  if (bead.flag === 'try') return 'try'
  if (bead.flag === 'talk') return 'talk'
  return null
}

export function weightOf(bead: WallBead, want: Want | null): Weight {
  if (want) return 'yours'
  if (bead.status === 'deferred' || bead.thought) return 'quiet'
  if (bead.status === 'in_progress') return 'moving'
  return 'open'
}

/** when the bead last said something: its newest comment, or its last change */
export const movedAt = (bead: WallBead): string => (bead.latest && bead.latest.at > bead.updated_at ? bead.latest.at : bead.updated_at)

/** the sentence that says where a bead stands: its newest comment's headline, else its description's */
export const standing = (bead: WallBead): string => bead.latest?.headline || bead.lead

export interface Member {
  bead: WallBead
  want: Want | null
  weight: Weight
}

export interface Home {
  /** the epic's id, or `loose:<lane>` for beads with no home */
  id: string
  title: string
  lane: string | null
  /** the epic itself; null for the loose strand */
  epic: WallBead | null
  /** everything not closed, the epic included when it wants something; yours first */
  members: Member[]
  closed: WallBead[]
  yours: number
}

export interface Lane {
  label: string | null
  note: string | null
  homes: Home[]
  count: number
  yours: number
}

export interface Model {
  byId: Map<string, WallBead>
  lanes: Lane[]
  homes: Map<string, Home>
  /** the home each bead sits on */
  homeOf: Map<string, string>
  /** every bead that wants him, in the order he should meet them */
  yours: Record<Want, Member[]>
  open: number
  withPictures: WallBead[]
}

const WEIGHT_ORDER: Weight[] = ['yours', 'moving', 'open', 'quiet']

function memberOrder(a: Member, b: Member): number {
  const weight = WEIGHT_ORDER.indexOf(a.weight) - WEIGHT_ORDER.indexOf(b.weight)
  if (weight) return weight
  if (a.want && b.want && a.want !== b.want) return WANT_ORDER.indexOf(a.want) - WANT_ORDER.indexOf(b.want)
  return movedAt(b.bead).localeCompare(movedAt(a.bead))
}

export function buildModel(wall: Wall, lanes: LaneConfig[], seen: Record<string, string>): Model {
  const byId = new Map(wall.beads.map((bead) => [bead.id, bead]))
  const homes = new Map<string, Home>()
  const homeOf = new Map<string, string>()

  // a bead's home is the epic at the top of its parent chain
  const epicOver = (bead: WallBead): WallBead | null => {
    let at: WallBead | undefined = bead
    for (let hops = 0; at && hops < 6; hops += 1) {
      const parent: WallBead | undefined = at.home ? byId.get(at.home) : undefined
      if (!parent) return null
      if (parent.type === 'epic') return parent
      at = parent
    }
    return null
  }
  const homeFor = (id: string, title: string, lane: string | null, epic: WallBead | null): Home => {
    let home = homes.get(id)
    if (!home) {
      home = { id, title, lane, epic, members: [], closed: [], yours: 0 }
      homes.set(id, home)
    }
    return home
  }

  const yours: Record<Want, Member[]> = { answer: [], reply: [], try: [], talk: [] }
  let open = 0
  for (const bead of wall.beads) {
    const want = wantOf(bead, seen)
    const member: Member = { bead, want, weight: weightOf(bead, want) }
    if (want) yours[want].push(member)
    if (bead.type === 'epic') {
      if (bead.status === 'closed') continue
      const home = homeFor(bead.id, bead.title, bead.lane, bead)
      homeOf.set(bead.id, home.id)
      if (want) home.members.push(member)
      continue
    }
    const epic = epicOver(bead)
    const home = epic ? homeFor(epic.id, epic.title, epic.lane, epic) : homeFor(`loose:${bead.lane ?? ''}`, 'No home yet', bead.lane, null)
    homeOf.set(bead.id, home.id)
    if (bead.status === 'closed') home.closed.push(bead)
    else {
      home.members.push(member)
      open += 1
    }
  }
  for (const list of Object.values(yours)) list.sort((a, b) => movedAt(b.bead).localeCompare(movedAt(a.bead)))

  const laneList: Lane[] = [...lanes.map((lane) => ({ label: lane.label as string | null, note: lane.note })), { label: null, note: null }].map(
    (lane) => ({ ...lane, homes: [], count: 0, yours: 0 }),
  )
  for (const home of homes.values()) {
    home.members.sort(memberOrder)
    home.closed.sort((a, b) => (b.closed_at ?? b.updated_at).localeCompare(a.closed_at ?? a.updated_at))
    home.yours = home.members.filter((member) => member.want).length
    // a home with nothing open on it is history; it stays reachable through search
    if (!home.members.length && !(home.epic && home.epic.status !== 'closed')) continue
    const lane = laneList.find((candidate) => candidate.label === home.lane) ?? laneList[laneList.length - 1]!
    lane.homes.push(home)
    lane.count += home.members.filter((member) => member.bead.type !== 'epic').length
    lane.yours += home.yours
  }
  for (const lane of laneList) {
    // biggest strands first, the loose one last
    lane.homes.sort((a, b) => Number(!a.epic) - Number(!b.epic) || b.members.length - a.members.length || a.title.localeCompare(b.title))
  }

  return {
    byId,
    lanes: laneList.filter((lane) => lane.homes.length > 0),
    homes,
    homeOf,
    yours,
    open,
    withPictures: wall.beads.filter((bead) => bead.pic).sort((a, b) => movedAt(b).localeCompare(movedAt(a))),
  }
}

/** the last part of an id, the part he says out loud: `ccChat-general-k2b3.5` reads `k2b3.5` */
export function shortId(id: string): string {
  const cut = id.replace(/\.\d+$/, '').lastIndexOf('-')
  return cut > 0 ? id.slice(cut + 1) : id
}
