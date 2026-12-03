import { describe, expect, it } from 'vitest'
import { fakeBead } from './test-beads'
import { COLUMN_LABELS, columnOf, daysWaited, waitColumns, waitingOf, waitTakeaway, waitWords, type Waiting } from './wait-span'

const now = Date.parse('2026-12-03T15:00:00')
const at = (iso: string) => fakeBead(iso, { waitAt: iso, waitFrom: 'asked' })

describe('waiting by day', () => {
  it('counts calendar days, today is 0', () => {
    expect(daysWaited(at('2026-12-03T01:00:00'), now)).toBe(0)
    expect(daysWaited(at('2026-12-02T23:30:00'), now)).toBe(1)
    expect(daysWaited(at('2026-11-26T12:00:00'), now)).toBe(7)
  })

  it('falls back to the day it was filed, never its last update or last word', () => {
    // a priority change and its undo move updated_at to today; the wait must not come in today
    const bead = fakeBead('a', {
      waitAt: null,
      created: '2026-11-05T10:00:00',
      updated: '2026-12-03T14:00:00',
      latest: { who: 'agent', name: 'Claude', at: '2026-12-01T10:00:00', headline: '', more: false },
    })
    expect(daysWaited(bead, now)).toBe(28)
    expect(waitWords(bead, now)).toBe('filed 4 weeks ago')
  })

  it('words a wait dated only by its filing as the age of the bead', () => {
    const filed = fakeBead('f', { waitAt: '2026-10-20T09:00:00', waitFrom: 'filed' })
    expect(waitTakeaway([{ bead: filed, kind: 'talk' }], now)).toBe('Nothing new today; the oldest talk was filed 6 weeks ago.')
    expect(waitWords(at('2026-12-03T09:00:00'), now)).toBe('came in today')
    expect(waitWords(at('2026-11-30T09:00:00'), now)).toBe('waiting 3 days')
  })

  it('counts days for this week and weeks before it', () => {
    expect(COLUMN_LABELS).toEqual(['7w+', '6w', '5w', '4w', '3w', '2w', '1w', '6d', '5d', '4d', '3d', '2d', '1d', 'today'])
    expect(COLUMN_LABELS[columnOf(0)]).toBe('today')
    expect(COLUMN_LABELS[columnOf(6)]).toBe('6d')
    expect(COLUMN_LABELS[columnOf(7)]).toBe('1w')
    expect(COLUMN_LABELS[columnOf(13)]).toBe('1w')
    expect(COLUMN_LABELS[columnOf(48)]).toBe('6w')
    expect(COLUMN_LABELS[columnOf(49)]).toBe('7w+')
    expect(COLUMN_LABELS[columnOf(400)]).toBe('7w+')
  })

  it('puts today on the right and everything past the span in the first column', () => {
    const waiting: Waiting[] = [
      { bead: at('2026-12-03T09:00:00'), kind: 'reply' },
      { bead: at('2026-12-03T08:00:00'), kind: 'call' },
      { bead: at('2026-10-01T08:00:00'), kind: 'talk' },
      { bead: at('2026-11-30T08:00:00'), kind: 'call' },
    ]
    const columns = waitColumns(waiting, now)
    expect(columns).toHaveLength(COLUMN_LABELS.length)
    expect(columns.at(-1)!.map((w) => w.kind)).toEqual(['call', 'reply'])
    expect(columns[0]!.map((w) => w.kind)).toEqual(['talk'])
    expect(columns[columnOf(3)]!.map((w) => w.kind)).toEqual(['call'])
  })

  it('says what came in today and what waited longest', () => {
    expect(waitTakeaway([], now)).toBe('Nothing waits on you.')
    expect(
      waitTakeaway(
        [
          { bead: at('2026-12-03T09:00:00'), kind: 'reply' },
          { bead: at('2026-11-12T09:00:00'), kind: 'call' },
        ],
        now,
      ),
    ).toBe('1 came in today; the oldest call has waited 3 weeks.')
    expect(waitTakeaway([{ bead: at('2026-12-01T09:00:00'), kind: 'talk' }], now)).toBe('Nothing new today; the oldest talk has waited 2 days.')
  })
})

describe('what the chart counts', () => {
  it('leaves a pinned bead out of the chart and its sentence, wherever its lane keeps it', () => {
    const pinned = fakeBead('collector', { status: 'pinned', waitAt: '2026-10-01T09:00:00', waitFrom: 'filed' })
    const fresh = at('2026-12-03T09:00:00')
    const wall = { decide: [], ask: [], quick: [], reply: [], try: [], talk: [pinned, fresh] }
    const waiting = waitingOf({ wall })
    expect(waiting.map((w) => w.bead.id)).toEqual([fresh.id])
    expect(waitTakeaway(waiting, now)).not.toMatch(/weeks/)
  })
})
