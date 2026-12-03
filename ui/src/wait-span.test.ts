import { describe, expect, it } from 'vitest'
import { fakeBead } from './test-beads'
import { COLUMN_LABELS, columnOf, daysWaited, waitColumns, waitTakeaway, type Waiting } from './wait-span'

const now = Date.parse('2026-12-03T15:00:00')
const at = (iso: string) => fakeBead(iso, { waitAt: iso })

describe('waiting by day', () => {
  it('counts calendar days, today is 0', () => {
    expect(daysWaited(at('2026-12-03T01:00:00'), now)).toBe(0)
    expect(daysWaited(at('2026-12-02T23:30:00'), now)).toBe(1)
    expect(daysWaited(at('2026-11-26T12:00:00'), now)).toBe(7)
  })

  it('falls back to the last word when a bead has no wait time', () => {
    const bead = fakeBead('a', { waitAt: null, latest: { who: 'agent', name: 'Claude', at: '2026-12-01T10:00:00', headline: '', more: false } })
    expect(daysWaited(bead, now)).toBe(2)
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
