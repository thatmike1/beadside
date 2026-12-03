import { describe, expect, it } from 'vitest'
import { needsNote, pressVerdict } from './verdict-step'

describe('the verdict note step', () => {
  it('sends works at once, with no note, even while a note is open', () => {
    expect(pressVerdict(null, '', 'works')).toEqual({ kind: 'send', verdict: 'works', note: undefined })
    expect(pressVerdict('broken', 'half typed', 'works')).toEqual({ kind: 'send', verdict: 'works', note: undefined })
  })

  it('opens the note first for still broken and couldn’t check', () => {
    expect(pressVerdict(null, '', 'broken')).toEqual({ kind: 'ask', verdict: 'broken' })
    expect(pressVerdict(null, '', 'cant')).toEqual({ kind: 'ask', verdict: 'cant' })
  })

  it('switches to the other one instead of sending', () => {
    expect(pressVerdict('broken', 'the lamp stays bright', 'cant')).toEqual({ kind: 'ask', verdict: 'cant' })
  })

  it('never sends the open one empty: it puts the cursor in the note', () => {
    expect(pressVerdict('broken', '', 'broken')).toEqual({ kind: 'focus' })
    expect(pressVerdict('cant', '   \n', 'cant')).toEqual({ kind: 'focus' })
  })

  it('sends the open one with its note trimmed', () => {
    expect(pressVerdict('cant', '  no device at hand \n', 'cant')).toEqual({ kind: 'send', verdict: 'cant', note: 'no device at hand' })
  })

  it('says which verdicts need a note', () => {
    expect(needsNote('works')).toBe(false)
    expect(needsNote('broken')).toBe(true)
    expect(needsNote('cant')).toBe(true)
  })
})
