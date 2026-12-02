import { createContext, useContext } from 'react'
import type { LaneId, Model } from './model'

export type Source = LaneId | 'found'

export interface Selection {
  id: string
  from: Source
}

export interface WallContextValue {
  model: Model
  selection: Selection | null
  /** opens a bead in the reader, beside the lane it was picked from */
  open(id: string, from: Source): void
  close(): void
  /** the home the stage shows, or null for the picture wall */
  home: string | null
  showHome(id: string | null): void
  toast(message: string): void
  now: Date
}

export const WallContext = createContext<WallContextValue | null>(null)

export function useWall(): WallContextValue {
  const value = useContext(WallContext)
  if (!value) throw new Error('no wall')
  return value
}

const FLAG_WORDS: Record<string, string> = {
  'needs-mike': 'needs you',
  'from-mike': 'your note, unread',
  'try-it': 'ready to try',
  'talk-first': 'talk first',
  queue: 'queue',
  'quick-job': 'quick job',
  'random-thought': 'thought',
}

const STATUS_WORDS: Record<string, string> = {
  open: 'open',
  in_progress: 'moving',
  blocked: 'blocked',
  deferred: 'parked',
  pinned: 'pinned',
  closed: 'done',
}

export const flagWord = (flag: string): string | null => FLAG_WORDS[flag] ?? null
export const statusWord = (status: string): string => STATUS_WORDS[status] ?? status
