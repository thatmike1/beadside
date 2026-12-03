// ready to try on the board: every open, awake bead with the try-it label, whatever else waits on
// it, newest shipped first. the masthead count and #/try both read it
import { describe, expect, it } from 'vitest'
import { buildModel, readyToTry } from './model'
import { fakeBead } from './test-beads'
import type { BoardPayload } from './board-types'

describe('readyToTry', () => {
  const beads = [
    fakeBead('plain', { readyToTry: true, wait: 'try', shipped: '2026-11-20T00:00:00Z' }),
    fakeBead('replied', { readyToTry: true, wait: 'reply', shipped: '2026-11-28T00:00:00Z' }),
    fakeBead('called', { readyToTry: true, wait: 'decide', shipped: null, updated: '2026-11-25T00:00:00Z' }),
    fakeBead('snoozed', { readyToTry: true, snoozed: true, status: 'deferred' }),
    fakeBead('closed', { readyToTry: true, status: 'closed' }),
    fakeBead('other', { wait: 'try' }),
  ]

  it('lists every awake check whatever else waits on it, newest shipped first', () => {
    expect(readyToTry(beads).map((b) => b.id)).toEqual(['replied', 'called', 'plain'])
  })

  it('is what the model hands the masthead and the run-through', () => {
    const board: BoardPayload = { generated: '', repo: 'demo', human: 'Sam', readOnly: false, live: false, lanes: [], beads }
    expect(buildModel(board).tries.map((b) => b.id)).toEqual(['replied', 'called', 'plain'])
  })
})
