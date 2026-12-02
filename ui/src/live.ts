// follows the server's /api/events stream: `changed` refreshes the board, the open bead and
// search; `state` says whether the server is following the store. one stream per page however
// many components ask, opened by the first and closed with the last

import { useEffect, useSyncExternalStore } from 'react'
import { keys, queryClient } from './query'

/** how often the board polls while the stream is down */
export const POLL_MS = 30_000

let live = false
let users = 0
let source: EventSource | null = null
const listeners = new Set<() => void>()

const setLive = (next: boolean) => {
  if (next === live) return
  live = next
  for (const listener of listeners) listener()
}

/** what the store moved: every read that shows bead data goes stale */
export function refreshAll(): void {
  void queryClient.invalidateQueries({ queryKey: keys.board })
  void queryClient.invalidateQueries({ queryKey: keys.beads })
  void queryClient.invalidateQueries({ queryKey: keys.search })
  void queryClient.invalidateQueries({ queryKey: keys.inboxStates })
}

function open(): void {
  if (source || typeof EventSource === 'undefined') return
  source = new EventSource('/api/events')
  source.addEventListener('state', (event) => {
    try {
      const { live: next } = JSON.parse((event as MessageEvent<string>).data) as { live?: unknown }
      setLive(next === true)
    } catch {
      setLive(false)
    }
    // a connect or a reconnect may have missed changes
    refreshAll()
  })
  source.addEventListener('changed', refreshAll)
  // EventSource reconnects on its own; poll until the next `state` says otherwise
  source.onerror = () => setLive(false)
}

function close(): void {
  source?.close()
  source = null
  setLive(false)
}

/** whether the board is live right now, without subscribing */
export const isLive = (): boolean => live

/**
 * keeps the stream open while mounted and returns whether the server pushes changes. while it
 * does, the board's polling stands down
 */
export function useLive(): boolean {
  useEffect(() => {
    users += 1
    open()
    return () => {
      users -= 1
      if (users === 0) close()
    }
  }, [])
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    isLive,
    isLive,
  )
}
