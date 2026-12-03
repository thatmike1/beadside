// the changes of writes still on their way, laid over every board and bead read that lands while
// they are. a read the live stream started between two bd calls of one write, or a poll, carries
// the store as it was; without this it would put the old state back on screen until the write's
// own refetch. the board's and the bead's query functions pass their answers through here, so the
// held change is in the data before anything renders it
import type { BeadDetail, BeadSummary, BoardPayload } from './board-types'

const held = new Map<number, { id: string; change: Partial<BeadSummary> }>()
/** beads a write is taking out of the store (an undone capture): no read lays them back */
const hidden = new Map<number, string>()
let seq = 0

/** holds `change` over bead `id` in every read until the returned release is called */
export function hold(id: string, change: Partial<BeadSummary>): () => void {
  const key = ++seq
  held.set(key, { id, change })
  return () => {
    held.delete(key)
  }
}

/** keeps bead `id` out of every board read until the returned release is called */
export function hide(id: string): () => void {
  const key = ++seq
  hidden.set(key, id)
  return () => {
    hidden.delete(key)
  }
}

/** how many changes are held, for tests */
export const heldCount = (): number => held.size + hidden.size

const over = (summary: BeadSummary): BeadSummary => {
  let out = summary
  for (const { id, change } of held.values()) if (id === summary.id) out = { ...out, ...change }
  return out
}

export function overlayBoard(board: BoardPayload): BoardPayload {
  if (held.size === 0 && hidden.size === 0) return board
  const gone = new Set(hidden.values())
  return { ...board, beads: (gone.size ? board.beads.filter((b) => !gone.has(b.id)) : board.beads).map(over) }
}

export function overlayDetail(detail: BeadDetail): BeadDetail {
  if (held.size === 0) return detail
  return { ...detail, summary: over(detail.summary) }
}
