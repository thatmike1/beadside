// the toast store: one toast at a time, a line of text and, where the write has an inverse, an
// undo that holds for 8 s. state only; whatever draws it subscribes with useToast()

import { useSyncExternalStore } from 'react'

export interface Toast {
  /** grows with every toast, so a view can key its animation on it */
  id: number
  message: string
  tone: 'plain' | 'error'
  /** the inverse write behind the undo button, null when there is none; it may name what it did */
  undo: (() => Promise<string | void>) | null
  /** a write is still on its way: no undo, and it stays until the write answers */
  saving: boolean
}

/** how long a toast and its undo stay */
export const TOAST_MS = 8000

type Listener = () => void

export interface ToastStore {
  get(): Toast | null
  subscribe(listener: Listener): () => void
  /** a message, with the inverse action behind an undo when given */
  show(message: string, undo?: () => Promise<string | void>): void
  /** a failure; no undo */
  fail(message: string): void
  /** a write on its way: no undo, no timeout, until the next toast replaces it */
  saving(message: string): void
  dismiss(): void
  /** runs the current toast's undo, then says whether it worked */
  runUndo(): Promise<void>
}

/** a store with its own timer; `schedule` is swappable so tests need no fake clock */
export function createToastStore(
  schedule: (run: () => void, ms: number) => () => void = (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
): ToastStore {
  let current: Toast | null = null
  let seq = 0
  let cancel: (() => void) | null = null
  const listeners = new Set<Listener>()

  const set = (next: Toast | null) => {
    cancel?.()
    cancel = null
    current = next
    if (next && !next.saving) {
      cancel = schedule(() => {
        if (current?.id === next.id) set(null)
      }, TOAST_MS)
    }
    for (const listener of listeners) listener()
  }

  const store: ToastStore = {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    show(message, undo) {
      seq += 1
      set({ id: seq, message, tone: 'plain', undo: undo ?? null, saving: false })
    },
    fail(message) {
      seq += 1
      set({ id: seq, message, tone: 'error', undo: null, saving: false })
    },
    saving(message) {
      seq += 1
      set({ id: seq, message, tone: 'plain', undo: null, saving: true })
    },
    dismiss: () => set(null),
    async runUndo() {
      const undo = current?.undo
      if (!undo) return
      // the toast stays up and says it is on it, so it never blinks out and back between the two
      seq += 1
      set({ id: seq, message: 'Undoing…', tone: 'plain', undo: null, saving: true })
      try {
        // an undo that is not a plain reversal (a capture closes) says what it did instead
        store.show((await undo()) || 'Undone')
      } catch (error) {
        store.fail(error instanceof Error ? `Undo failed: ${error.message}` : 'Undo failed')
      }
    },
  }
  return store
}

/** the board's toasts */
export const toasts = createToastStore()

/** the current toast, re-rendering when it changes */
export function useToast(): Toast | null {
  return useSyncExternalStore(toasts.subscribe, toasts.get, toasts.get)
}
