import { describe, expect, it } from 'vitest'
import { createHoldStore, replyLane, type HoldState } from './seen-hold'
import { fakeBead } from './test-beads'

const reply = (id: string, at: string, seen = false) =>
  fakeBead(id, { reply: { at, name: 'Claude' }, replySeen: seen, wait: seen ? null : 'reply', waitAt: seen ? null : at })

const none: HoldState = { read: [], holding: null }
const ids = (lane: ReturnType<typeof replyLane>) => lane.rows.map((b) => b.id)

describe('the replies lane under the seen hold', () => {
  const a = reply('a', '2026-12-02T10:00:00Z')
  const b = reply('b', '2026-12-02T12:00:00Z')
  const c = reply('c', '2026-12-01T09:00:00Z')

  it('lists unread replies newest first', () => {
    const lane = replyLane([a, b, c, fakeBead('quiet')], none)
    expect(ids(lane)).toEqual(['b', 'a', 'c'])
    expect(lane.read.size).toBe(0)
  })

  it('keeps the open reply in its place once it is seen, marked read', () => {
    const seenA = reply('a', '2026-12-02T10:00:00Z', true)
    const lane = replyLane([seenA, b, c], { read: ['a'], holding: 'a' })
    expect(ids(lane)).toEqual(['b', 'a', 'c'])
    expect([...lane.read]).toEqual(['a'])
  })

  it('drops a released one to the foot, in the order read', () => {
    const seenA = reply('a', '2026-12-02T10:00:00Z', true)
    const seenB = reply('b', '2026-12-02T12:00:00Z', true)
    const lane = replyLane([seenA, seenB, c], { read: ['b', 'a'], holding: null })
    expect(ids(lane)).toEqual(['c', 'b', 'a'])
    expect(lane.read).toEqual(new Set(['b', 'a']))
  })

  it('puts a read one back above when a newer reply arrives', () => {
    const newer = reply('a', '2026-12-03T08:00:00Z')
    const lane = replyLane([newer, b], { read: ['a'], holding: null })
    expect(ids(lane)).toEqual(['a', 'b'])
    expect(lane.read.size).toBe(0)
  })

  it('lets a closed bead leave even while read', () => {
    const closed = { ...reply('a', '2026-12-02T10:00:00Z', true), status: 'closed' as const }
    expect(ids(replyLane([closed, b], { read: ['a'], holding: null }))).toEqual(['b'])
  })
})

describe('the hold store', () => {
  it('holds on open, releases only the one it holds, and resets', () => {
    const store = createHoldStore()
    let changes = 0
    store.subscribe(() => changes++)
    store.open('a')
    store.open('b')
    expect(store.get()).toEqual({ read: ['a', 'b'], holding: 'b' })
    store.release('a')
    expect(store.get().holding).toBe('b')
    store.release('b')
    expect(store.get()).toEqual({ read: ['a', 'b'], holding: null })
    store.open('a')
    expect(store.get().read).toEqual(['b', 'a'])
    store.reset()
    expect(store.get()).toEqual({ read: [], holding: null })
    expect(changes).toBe(5)
    // a reset with nothing held tells nobody
    store.reset()
    expect(changes).toBe(5)
  })
})
