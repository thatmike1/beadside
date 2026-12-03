// replies opened this visit. opening a bead with an unread agent reply marks it seen at once (on
// every device), but the row does not jump out of the Replies lane under you: the open one holds
// its place, and once you move on it sits at the lane's foot, dimmed and marked read, until the
// next reload or view switch. skimming several replies in a row then never eats the list.
// the same rule as the inbox on master (ui/src/inbox.ts there, `read` and `holding`)

import { useSyncExternalStore } from 'react'
import type { BeadSummary } from './board-types'

export interface HoldState {
  /** replies opened this visit, in the order read */
  read: string[]
  /** the open one, which keeps its place in the lane */
  holding: string | null
}

const EMPTY: HoldState = { read: [], holding: null }

export interface HoldStore {
  get(): HoldState
  subscribe(listener: () => void): () => void
  /** the reader opened `id` and marked its reply seen */
  open(id: string): void
  /** the reader moved off `id`: it drops to the read rows */
  release(id: string): void
  /** a view switch: read rows leave */
  reset(): void
}

export function createHoldStore(): HoldStore {
  let state = EMPTY
  const listeners = new Set<() => void>()
  const set = (next: HoldState) => {
    if (next.holding === state.holding && next.read.length === state.read.length && next.read.every((id, i) => id === state.read[i])) return
    state = next
    for (const listener of listeners) listener()
  }
  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    open: (id) => set({ read: [...state.read.filter((other) => other !== id), id], holding: id }),
    release: (id) => {
      if (state.holding === id) set({ ...state, holding: null })
    },
    reset: () => set(EMPTY),
  }
}

export const seenHold = createHoldStore()

export function useSeenHold(): HoldState {
  return useSyncExternalStore(seenHold.subscribe, seenHold.get, seenHold.get)
}

const replyAt = (b: BeadSummary) => b.waitAt ?? b.reply?.at ?? ''

/**
 * the Replies lane under the hold: unread replies newest first, with the open one kept where it
 * sat, then the ones read this visit in the order read. a read bead that got a newer reply since
 * is unread again and back above. `read` says which rows to show dimmed
 */
export function replyLane(beads: BeadSummary[], hold: HoldState): { rows: BeadSummary[]; read: Set<string> } {
  const byId = new Map(beads.map((b) => [b.id, b]))
  const unread = beads
    .filter((b) => b.status !== 'closed' && (b.wait === 'reply' || (b.id === hold.holding && b.reply !== null)))
    .sort((a, b) => replyAt(b).localeCompare(replyAt(a)) || a.id.localeCompare(b.id))
  const inUnread = new Set(unread.map((b) => b.id))
  const readRows = hold.read
    .filter((id) => !inUnread.has(id))
    .map((id) => byId.get(id))
    .filter((b): b is BeadSummary => b !== undefined && b.status !== 'closed')
  const read = new Set(readRows.map((b) => b.id))
  const held = hold.holding ? byId.get(hold.holding) : undefined
  if (held && held.wait !== 'reply' && inUnread.has(held.id)) read.add(held.id)
  return { rows: [...unread, ...readRows], read }
}
