import { describe, expect, it } from 'vitest'
import { formatHash, legacyBead, parseHash, resolveLegacy } from './route'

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

describe('links in the old board form', () => {
  const ids = ['demo-76w7', 'demo-abc.2', 'other-9zz']

  it('reads #<short id> and #<full id> as a bead to open, and leaves this board form alone', () => {
    expect(legacyBead('#76w7')).toBe('76w7')
    expect(legacyBead('#demo-76w7')).toBe('demo-76w7')
    expect(legacyBead('#demo%2D76w7')).toBe('demo-76w7')
    expect(legacyBead('#/?b=demo-76w7')).toBeNull()
    expect(legacyBead('#/')).toBeNull()
    expect(legacyBead('')).toBeNull()
    expect(legacyBead('#a b')).toBeNull()
    expect(parseHash('#76w7')).toMatchObject({ view: 'front', bead: null, legacy: '76w7' })
    expect(parseHash('#/try').legacy).toBeNull()
  })

  it('finds the bead the way the old board did, and names one it does not list', () => {
    expect(resolveLegacy('76w7', ids, 'demo')).toBe('demo-76w7')
    expect(resolveLegacy('demo-76w7', ids, 'demo')).toBe('demo-76w7')
    expect(resolveLegacy('abc.2', ids, 'demo')).toBe('demo-abc.2')
    expect(resolveLegacy('other-9zz', ids, 'demo')).toBe('other-9zz')
    // a closed bead the board no longer lists still opens in the reader
    expect(resolveLegacy('old1', ids, 'demo')).toBe('demo-old1')
    // an id from another repo, not listed here, keeps its own prefix
    expect(resolveLegacy('other-zz1', ids, 'demo')).toBe('other-zz1')
    expect(resolveLegacy('old1', [], 'my-repo')).toBe('my-repo-old1')
  })

  it('writes the bead back in this board form, without the old name', () => {
    expect(formatHash({ ...parseHash('#76w7'), bead: 'demo-76w7' })).toBe('#/?b=demo-76w7')
  })
})
