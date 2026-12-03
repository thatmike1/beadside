// the check's words: never "shipped" with nothing after it, the last verdict as master words it,
// and a qr code that encodes the text it shows
import { describe, expect, it } from 'vitest'
import { lastText, qrPath, shippedText } from './components/try-kit'

const NOW = Date.parse('2026-12-03T09:00:00Z')

describe('shippedText', () => {
  it('says when, and the commit when the kit names one', () => {
    expect(shippedText({ shipped: '2026-11-30T09:00:00Z', commit: null }, NOW)).toBe('shipped 3 days ago')
    expect(shippedText({ shipped: '2026-11-30T09:00:00Z', commit: 'f6cf4df' }, NOW)).toBe('shipped 3 days ago in f6cf4df')
  })

  it('gives no label at all when there is no date to read', () => {
    expect(shippedText({ shipped: null, commit: 'f6cf4df' }, NOW)).toBeNull()
    expect(shippedText({ shipped: 'not a date', commit: null }, NOW)).toBeNull()
  })
})

describe('lastText', () => {
  it('words each verdict, with its note', () => {
    expect(lastText({ result: 'cant', at: '', note: 'no phone on me' })).toBe('you couldn’t check it: no phone on me')
    expect(lastText({ result: 'broken', at: '', note: null })).toBe('you found it still broken')
    expect(lastText({ result: 'works', at: '', note: 'fine' })).toBe('you said it works')
  })
})

describe('qrPath', () => {
  it('draws a square code with a quiet zone', () => {
    const { size, d } = qrPath('https://example.com/x')
    expect(size).toBeGreaterThanOrEqual(25)
    expect(d).toMatch(/^M\d+ \d+h1v1h-1z/)
  })
})
