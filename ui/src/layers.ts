// what sits on top of the view. the keyboard belongs to the topmost layer only: escape closes it
// and nothing else, and a view's own keys (the run-through's 1 2 3 s, the arrows) stay quiet
// while any layer is open over it. one fixed order everywhere, topmost first
import { useEffect } from 'react'

export type Layer = 'lightbox' | 'settings' | 'manage' | 'reader' | 'max'

/** topmost first: what escape closes, one press at a time */
export const LAYER_ORDER: readonly Layer[] = ['lightbox', 'settings', 'manage', 'reader', 'max']

const open = new Set<Layer>()

export function setLayer(layer: Layer, on: boolean): void {
  if (on) open.add(layer)
  else open.delete(layer)
}

/** the layer escape should close now, or null when the view itself is on top */
export function topLayer(): Layer | null {
  return LAYER_ORDER.find((layer) => open.has(layer)) ?? null
}

/** true while `layer` is open and nothing sits above it */
export const isTop = (layer: Layer): boolean => topLayer() === layer

/** for tests */
export function resetLayers(): void {
  open.clear()
}

/** marks `layer` open while `on` holds and the component is mounted */
export function useLayer(layer: Layer, on: boolean): void {
  useEffect(() => {
    if (!on) return
    setLayer(layer, true)
    return () => setLayer(layer, false)
  }, [layer, on])
}

/**
 * true when a key event belongs to a field he is typing in: an input that takes text, a textarea,
 * a select or anything editable. checkboxes, radios, ranges and buttons do not count
 */
export function isTyping(target: EventTarget | null): boolean {
  if (!target || typeof (target as HTMLElement).tagName !== 'string') return false
  const el = target as HTMLElement
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  if (el.tagName !== 'INPUT') return false
  const type = ((el as HTMLInputElement).type || 'text').toLowerCase()
  return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(type)
}

/**
 * may a view's own keys act? only while nothing sits on top of the view, he is not typing, and no
 * modifier is held
 */
export function viewKeysFree(event: Pick<KeyboardEvent, 'target' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey) return false
  if (isTyping(event.target)) return false
  return topLayer() === null
}
