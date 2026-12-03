import { afterEach, describe, expect, it } from 'vitest'
import { isTyping, resetLayers, setLayer, topLayer, viewKeysFree } from './layers'

afterEach(() => resetLayers())

const el = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, isContentEditable: false, ...extra }) as unknown as EventTarget
const key = (target: EventTarget | null, mods: Partial<KeyboardEvent> = {}) => ({ target, ctrlKey: false, metaKey: false, altKey: false, ...mods })

describe('what sits on top', () => {
  it('closes one layer per escape, in one fixed order', () => {
    expect(topLayer()).toBeNull()
    setLayer('max', true)
    setLayer('reader', true)
    setLayer('settings', true)
    setLayer('lightbox', true)
    const order: string[] = []
    for (let top = topLayer(); top; top = topLayer()) {
      order.push(top)
      setLayer(top, false)
    }
    expect(order).toEqual(['lightbox', 'settings', 'reader', 'max'])
  })

  it("keeps a view's own keys quiet behind any layer and while he types", () => {
    const body = el('BODY')
    expect(viewKeysFree(key(body))).toBe(true)
    for (const layer of ['reader', 'lightbox', 'settings', 'max'] as const) {
      setLayer(layer, true)
      expect(viewKeysFree(key(body))).toBe(false)
      setLayer(layer, false)
    }
    expect(viewKeysFree(key(el('TEXTAREA')))).toBe(false)
    expect(viewKeysFree(key(el('INPUT', { type: 'search' })))).toBe(false)
    expect(viewKeysFree(key(el('DIV', { isContentEditable: true })))).toBe(false)
    expect(viewKeysFree(key(body, { ctrlKey: true }))).toBe(false)
    // a ticked step's checkbox or a pressed button keeps the keys
    expect(viewKeysFree(key(el('INPUT', { type: 'checkbox' })))).toBe(true)
    expect(viewKeysFree(key(el('BUTTON')))).toBe(true)
  })

  it('reads typing targets', () => {
    expect(isTyping(null)).toBe(false)
    expect(isTyping(el('SELECT'))).toBe(true)
    expect(isTyping(el('INPUT', { type: 'range' }))).toBe(false)
    expect(isTyping(el('INPUT', { type: 'text' }))).toBe(true)
  })
})
