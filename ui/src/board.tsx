// what every zone shares: the model, the selection, the view, and the two things any zone can
// raise (a toast, the picture viewer)

import { createContext, useContext, type CSSProperties } from 'react'
import type { LaneConfig, Picture } from './api'
import type { Model } from './model'

/** what the list zone shows; a search replaces it while the box has words in it */
export type View = { kind: 'homes' } | { kind: 'latest' } | { kind: 'pictures' } | { kind: 'home'; id: string }

export interface Board {
  model: Model
  lanes: LaneConfig[]
  /** the bead open in the reader */
  selected: string | null
  select(id: string): void
  view: View
  show(view: View): void
  query: string
  setQuery(query: string): void
  /** replies opened in this browser, bead id to the reply's time */
  opened: Record<string, string>
  /** true when the strands have a zone of their own beside the list */
  wide: boolean
  /** the per-launch token the server wants on a write */
  token: string
  toast(message: string): void
  look(pictures: Picture[], index: number): void
}

export const BoardContext = createContext<Board | null>(null)

export function useBoard(): Board {
  const board = useContext(BoardContext)
  if (!board) throw new Error('no board in context')
  return board
}

/** sets `--lane` to the lane's ink: this look's own ink for the first five lanes, the config's colour past that */
export function laneStyle(lane: string | null, lanes: LaneConfig[]): CSSProperties {
  const at = lanes.findIndex((candidate) => candidate.label === lane)
  const ink = at === -1 ? 'var(--soft)' : `var(--lane-${at + 1}, ${lanes[at]!.color})`
  return { '--lane': ink } as CSSProperties
}
