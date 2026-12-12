import { describe, expect, it } from 'vitest'
import type { BeadSummary } from './board-types'
import { dailyPicks, dueRowWords, dueState, dueWords, isStale, looseEnds, localDay } from './loose-ends'

const now = new Date(2026, 11, 3, 9, 0) // 3 Dec 2026, 09:00 local

const bead = (id: string, extra: Partial<BeadSummary> = {}): BeadSummary => ({
  id,
  short: id,
  title: `bead ${id}`,
  status: 'open',
  priority: 2,
  type: 'task',
  labels: [],
  due: null,
  defer: null,
  assignee: null,
  kept: null,
  lane: null,
  parent: null,
  created: '2026-10-01T00:00:00Z',
  updated: '2026-12-01T00:00:00Z',
  closed: null,
  latest: null,
  lead: '',
  descSize: { chars: 0, blocks: 0 },
  cards: null,
  wait: null,
  waitAt: null,
  waitFrom: null,
  reply: null,
  replySeen: false,
  question: null,
  thought: false,
  readyToTry: false,
  snoozed: false,
  shipped: null,
  tryRevision: null,
  tryTitle: null,
  filedBy: { kind: 'you', name: '' },
  unreadNote: false,
  pictures: [],
  pictureTotal: 0,
  children: 0,
  openChildren: 0,
  comments: 0,
  ...extra,
})

const iso = (y: number, m: number, d: number, h = 12) => new Date(y, m, d, h).toISOString()

describe('due', () => {
  it('is overdue once passed, soon within the week, nothing after or when closed', () => {
    expect(dueState(bead('a', { due: iso(2026, 11, 2) }), now)).toBe('overdue')
    expect(dueState(bead('b', { due: iso(2026, 11, 9) }), now)).toBe('soon')
    expect(dueState(bead('c', { due: iso(2026, 11, 10) }), now)).toBeNull()
    expect(dueState(bead('d', { due: iso(2026, 11, 2), status: 'closed' }), now)).toBeNull()
    expect(dueState(bead('e'), now)).toBeNull()
  })
})

describe('stale', () => {
  it('counts open work untouched 30 days, never thoughts, checks or snoozed beads', () => {
    const old = '2026-10-20T00:00:00Z'
    expect(isStale(bead('a', { updated: old }), now)).toBe(true)
    expect(isStale(bead('b', { updated: old, status: 'in_progress' }), now)).toBe(true)
    expect(isStale(bead('c', { updated: '2026-11-10T00:00:00Z' }), now)).toBe(false)
    expect(isStale(bead('d', { updated: old, thought: true }), now)).toBe(false)
    expect(isStale(bead('e', { updated: old, readyToTry: true }), now)).toBe(false)
    expect(isStale(bead('f', { updated: old, status: 'deferred' }), now)).toBe(false)
    expect(isStale(bead('g', { updated: old, status: 'pinned' }), now)).toBe(false)
  })

  it('draws the same three for a day, and keeps a stored pick', () => {
    const stale = ['s1', 's2', 's3', 's4', 's5'].map((id) => bead(id))
    const first = dailyPicks(stale, '2026-12-03', null)
    expect(first.ids).toHaveLength(3)
    expect(dailyPicks([...stale].reverse(), '2026-12-03', null)).toEqual(first)
    expect(dailyPicks(stale, '2026-12-03', { day: '2026-12-03', ids: ['s5'] }).ids).toEqual(['s5'])
    expect(dailyPicks(stale, '2026-12-04', { day: '2026-12-03', ids: ['s5'] }).day).toBe('2026-12-04')
  })
})

describe('looseEnds', () => {
  it('lists due beads by date without checks, and the picks that are still stale', () => {
    const beads = [
      bead('later', { due: iso(2026, 11, 8) }),
      bead('late', { due: iso(2026, 11, 1) }),
      bead('check', { due: iso(2026, 11, 1), readyToTry: true }),
      bead('old', { updated: '2026-10-01T00:00:00Z' }),
      bead('kept', { updated: '2026-12-02T00:00:00Z' }),
    ]
    const ends = looseEnds(beads, now, ['old', 'kept'])
    expect(ends.due.map((b) => [b.id, b.dueState])).toEqual([
      ['late', 'overdue'],
      ['later', 'soon'],
    ])
    expect(ends.stale.map((b) => b.id)).toEqual(['old'])
    expect(ends.staleTotal).toBe(1)
  })

  it('names the local day', () => {
    expect(localDay(now)).toBe('2026-12-03')
  })
})

describe('dueWords', () => {
  it('counts overdue and due this week apart', () => {
    expect(dueWords([{ dueState: 'overdue' }])).toEqual(['1 overdue'])
    expect(dueWords([{ dueState: 'soon' }, { dueState: 'soon' }])).toEqual(['2 due this week'])
    expect(dueWords([{ dueState: 'overdue' }, { dueState: 'soon' }, { dueState: 'soon' }])).toEqual(['1 overdue', '2 due this week'])
    expect(dueWords([])).toEqual([])
  })

  it('words one bead three weeks late as overdue only', () => {
    const late = bead('late', { due: new Date(2026, 10, 12).toISOString() })
    expect(dueWords(looseEnds([late], now, []).due)).toEqual(['1 overdue'])
  })
})

describe('a due row once settled', () => {
  const now = new Date('2026-12-03T12:00:00')
  it('says overdue in red until it is settled', () => {
    expect(dueRowWords('2026-11-20T09:00:00', false, now)).toEqual({ why: 'overdue, was due 20 Nov', hot: true })
  })
  it('names the new date once re-dated, never the overdue it was', () => {
    expect(dueRowWords('2026-12-10T12:00:00', true, now)).toEqual({ why: 'now due 10 Dec', hot: false })
    // the new date has not shown yet: the settled words say what happened, the old date says nothing
    expect(dueRowWords('2026-11-20T09:00:00', true, now)).toEqual({ why: '', hot: false })
    expect(dueRowWords(null, true, now)).toEqual({ why: 'no due date now', hot: false })
  })
})
