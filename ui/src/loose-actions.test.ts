import { describe, expect, it } from 'vitest'
import { dueText, settledText, untouchedText, validPick } from './loose-ends'
import { guessDue } from './writes'
import { statusVerbs, validLabel } from './components/reader-manage'
import { nextOpen } from './views/run-through'

const now = new Date(2026, 11, 3, 9, 0) // 3 Dec 2026, 09:00 local

describe('loose ends wording and actions', () => {
  it('words a due date as master does', () => {
    expect(dueText(new Date(2026, 10, 28).toISOString(), now)).toBe('overdue, was due 28 Nov')
    expect(dueText(new Date(2026, 11, 3, 18).toISOString(), now)).toBe('due today')
    expect(dueText(new Date(2026, 11, 8).toISOString(), now)).toBe('due 8 Dec')
    expect(dueText(new Date(2027, 0, 8).toISOString(), now)).toBe('due 8 Jan 2027')
  })

  it('says how long a stale bead sat', () => {
    expect(untouchedText({ updated: new Date(2026, 9, 1, 9).toISOString() }, now)).toBe('untouched 63 days, since 1 Oct')
  })

  it('leaves each settled row a line saying what was done', () => {
    expect(settledText({ kind: 'redate', due: '+1w' })).toBe('re-dated 1w on')
    expect(settledText({ kind: 'redate', due: '2026-12-24' })).toBe('re-dated to 2026-12-24')
    expect(settledText({ kind: 'keep' })).toBe('kept for 30 days')
    expect(settledText({ kind: 'snooze' })).toBe('snoozed four weeks')
    expect(settledText({ kind: 'close' })).toBe('closed as stale')
  })

  it('only sends a whole date in a sane year, not a half-typed one', () => {
    expect(validPick('2026-12-24', now)).toBe(true)
    expect(validPick('0002-12-24', now)).toBe(false)
    expect(validPick('2026-12', now)).toBe(false)
    expect(validPick('', now)).toBe(false)
  })

  it('guesses where bd puts a due date, for the board to show at once', () => {
    expect(guessDue('+1w', now)).toBe(new Date(now.getTime() + 7 * 86_400_000).toISOString())
    expect(guessDue('+3d', now)).toBe(new Date(now.getTime() + 3 * 86_400_000).toISOString())
    expect(guessDue('2026-12-24', now)).toBe(new Date(2026, 11, 24).toISOString())
    expect(guessDue('next monday', now)).toBeNull()
  })
})

describe('the reader’s manage block', () => {
  it('offers master’s status verbs for each status', () => {
    expect(statusVerbs('open')).toEqual(['close', 'snooze', 'pin'])
    expect(statusVerbs('in_progress')).toEqual(['close', 'snooze', 'pin'])
    expect(statusVerbs('pinned')).toEqual(['unpin', 'close'])
    expect(statusVerbs('deferred')).toEqual(['reopen', 'close'])
    expect(statusVerbs('closed')).toEqual(['reopen'])
  })

  it('takes labels bd accepts', () => {
    expect(validLabel('made-up')).toBe(true)
    expect(validLabel('two words')).toBe(false)
    expect(validLabel('')).toBe(false)
    expect(validLabel('x'.repeat(129))).toBe(false)
  })
})

describe('the run-through moving on', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
  it('goes to the next row with no verdict that is still on the board, wrapping round', () => {
    expect(nextOpen(rows, 0, {}, new Set())).toBe(1)
    expect(nextOpen(rows, 0, { b: 'works' }, new Set(['c']))).toBe(3)
    expect(nextOpen(rows, 3, { a: 'skip' }, new Set())).toBe(1)
  })
  it('says when nothing is left', () => {
    expect(nextOpen(rows, 1, { a: 'works', b: 'works', c: 'cant', d: 'skip' }, new Set())).toBeNull()
  })
})
