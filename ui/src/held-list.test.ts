import { describe, expect, it } from 'vitest'
import { mergeHeld } from './held-list'

const row = (id: string, v = 0) => ({ id, v })

describe('rows that hold their place', () => {
  it('keeps a row that left where it was and says it left', () => {
    const held = mergeHeld([row('a'), row('b'), row('c')], [row('a'), row('c')])
    expect(held.rows.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    expect([...held.left]).toEqual(['b'])
  })

  it('takes the fresh copy of a row still live', () => {
    const held = mergeHeld([row('a', 1)], [row('a', 2)])
    expect(held.rows).toEqual([row('a', 2)])
  })

  it('adds new rows at the end, so nothing shifts under the pointer', () => {
    const held = mergeHeld([row('a'), row('b')], [row('new'), row('a'), row('b')])
    expect(held.rows.map((r) => r.id)).toEqual(['a', 'b', 'new'])
  })

  it('is the same when merged twice', () => {
    const once = mergeHeld([row('a'), row('b')], [row('b'), row('c')])
    const twice = mergeHeld(once.rows, [row('b'), row('c')])
    expect(twice.rows).toEqual(once.rows)
    expect(twice.left).toEqual(once.left)
  })
})
