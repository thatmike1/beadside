import { describe, expect, it } from 'vitest'
import { formatHash, parseHash } from './route'

describe('the maximized part in the hash', () => {
  it('reads a lane or the side column from m', () => {
    expect(parseHash('#/?m=talk').max).toBe('talk')
    expect(parseHash('#/?m=side&b=x-1').max).toBe('side')
  })

  it('ignores a name that is not a part of the front page', () => {
    expect(parseHash('#/?m=everything').max).toBeNull()
    expect(parseHash('#/').max).toBeNull()
  })

  it('writes it back on the front page and drops it elsewhere', () => {
    const front = parseHash('#/?m=decide')
    expect(formatHash(front)).toBe('#/?m=decide')
    expect(formatHash({ ...front, bead: 'x-1' })).toBe('#/?m=decide&b=x-1')
    expect(formatHash({ ...front, view: 'pictures' })).toBe('#/pictures')
  })
})
