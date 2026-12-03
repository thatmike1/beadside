// keeps rows that left a live list where they were, for as long as a view is open. a row that
// clears under the pointer would pull the next row's buttons into its place, and a fast second
// click would land on a bead nobody meant. the run-through and loose ends hold their rows this way

import { useMemo, useRef } from 'react'

export interface Held<T> {
  /** the rows in the order they were first shown, new ones at the end */
  rows: T[]
  /** ids no longer in the live list */
  left: Set<string>
}

/** the previous rows, refreshed where still live and kept where gone, then the new ones */
export function mergeHeld<T extends { id: string }>(prev: T[], next: T[]): Held<T> {
  const live = new Map(next.map((item) => [item.id, item]))
  const left = new Set<string>()
  const rows = prev.map((item) => {
    const fresh = live.get(item.id)
    if (fresh) return fresh
    left.add(item.id)
    return item
  })
  const known = new Set(prev.map((item) => item.id))
  for (const item of next) if (!known.has(item.id)) rows.push(item)
  return { rows, left }
}

/** mergeHeld over renders; merging is idempotent, so a double render changes nothing */
export function useHeldList<T extends { id: string }>(items: T[]): Held<T> {
  const prev = useRef<T[]>([])
  return useMemo(() => {
    const held = mergeHeld(prev.current, items)
    prev.current = held.rows
    return held
  }, [items])
}
