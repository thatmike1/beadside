import { describe, expect, it } from 'vitest'
import { askLive, boxAfterSend, checkState, seenOnOpen } from './reader-state'

const reply = { at: '2026-12-01T10:00:00Z', name: 'Claude' }

describe('opening a bead with an agent reply', () => {
  it('marks it seen even when the bead waits in Decide, without holding it in the Replies lane', () => {
    expect(seenOnOpen({ reply, replySeen: false, wait: 'decide' }, false, false)).toEqual({ mark: true, hold: false })
  })
  it('marks and holds a bead that waits for its reply', () => {
    expect(seenOnOpen({ reply, replySeen: false, wait: 'reply' }, false, false)).toEqual({ mark: true, hold: true })
  })
  it('marks nothing twice, and nothing another device already marked', () => {
    expect(seenOnOpen({ reply, replySeen: false, wait: 'reply' }, true, true).mark).toBe(false)
    expect(seenOnOpen({ reply, replySeen: true, wait: 'decide' }, false, false).mark).toBe(false)
  })
  it('holds a reply read this visit when it opens again', () => {
    expect(seenOnOpen({ reply, replySeen: true, wait: null }, true, true)).toEqual({ mark: false, hold: true })
  })
  it('does nothing without a reply', () => {
    expect(seenOnOpen({ reply: null, replySeen: false, wait: 'decide' }, false, false)).toEqual({ mark: false, hold: false })
  })
})

describe('the check card', () => {
  const open = { status: 'open' as const, readyToTry: true }
  it('settles the moment a works or still broken verdict saves here', () => {
    expect(checkState(true, open, null)).toBe('live')
    expect(checkState(true, open, 'works')).toBe('closed')
    expect(checkState(true, open, 'broken')).toBe('back')
  })
  it('settles when the bead as shown is closed or no longer ready, before its detail is read again', () => {
    expect(checkState(true, { status: 'closed', readyToTry: false }, null)).toBe('closed')
    expect(checkState(true, { status: 'open', readyToTry: false }, null)).toBe('back')
  })
})

describe('the question card', () => {
  it('stops taking answers when the bead as shown is closed', () => {
    expect(askLive(true, { status: 'open' })).toBe(true)
    expect(askLive(true, { status: 'closed' })).toBe(false)
    expect(askLive(false, { status: 'open' })).toBe(false)
  })
})

describe('the note box after a send', () => {
  it('keeps what he typed while it sent', () => {
    expect(boxAfterSend(true, 'first note', 'second thought')).toBe('second thought')
    expect(boxAfterSend(true, 'first note', '')).toBe('')
  })
  it('gives a failed note back ahead of anything typed since', () => {
    expect(boxAfterSend(false, 'first note', '')).toBe('first note')
    expect(boxAfterSend(false, 'first note', 'second thought')).toBe('first note\n\nsecond thought')
    // a one-line box joins them on one line
    expect(boxAfterSend(false, 'buy nails', 'and glue', ' ')).toBe('buy nails and glue')
  })
})
