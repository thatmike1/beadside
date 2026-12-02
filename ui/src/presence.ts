// keeps a removed item on screen for its exit. a list that loses an item gets it back, flagged as
// leaving, at the place it held, until its exit has played; an item that comes back stops leaving
import { useEffect, useRef, useState } from 'react'
import { useMotion } from './settings'

export interface Present<T> {
  item: T
  key: string
  leaving: boolean
}

export function usePresence<T>(items: T[], keyOf: (item: T) => string, exitMs: number): Present<T>[] {
  const motion = useMotion()
  // calm drops the slide and the closing gap, so the exit is only a short fade
  const ms = motion === 'calm' ? Math.min(exitMs, 260) : exitMs
  const [leaving, setLeaving] = useState<Map<string, { item: T; index: number }>>(() => new Map())
  const previous = useRef<T[] | null>(null)
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const keys = items.map(keyOf)
  const keyString = keys.join('\u0000')

  useEffect(() => {
    const before = previous.current
    previous.current = items
    if (!before) return
    const now = new Set(keys)
    const gone = before
      .map((item, index) => ({ item, index, key: keyOf(item) }))
      .filter(({ key }) => !now.has(key))
    setLeaving((current) => {
      let next = current
      // came back: no longer leaving
      for (const key of current.keys()) {
        if (!now.has(key)) continue
        if (next === current) next = new Map(current)
        next.delete(key)
        clearTimeout(timers.current.get(key))
        timers.current.delete(key)
      }
      if (motion === 'off') return next
      for (const { item, index, key } of gone) {
        if (next.has(key)) continue
        if (next === current) next = new Map(current)
        next.set(key, { item, index })
        timers.current.set(
          key,
          setTimeout(() => {
            timers.current.delete(key)
            setLeaving((m) => {
              if (!m.has(key)) return m
              const copy = new Map(m)
              copy.delete(key)
              return copy
            })
          }, ms),
        )
      }
      return next
    })
    // keyString stands for items: only a change of membership matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyString])

  useEffect(() => {
    const all = timers.current
    return () => {
      for (const timer of all.values()) clearTimeout(timer)
    }
  }, [])

  const out: Present<T>[] = items.map((item) => ({ item, key: keyOf(item), leaving: false }))
  const ghosts = [...leaving.entries()].filter(([key]) => !keys.includes(key)).sort((a, b) => a[1].index - b[1].index)
  for (const [key, { item, index }] of ghosts) out.splice(Math.min(index, out.length), 0, { item, key, leaving: true })
  return out
}
