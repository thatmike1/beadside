import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applySettings, DEFAULTS, SETTINGS_PANEL, sanitize } from './settings'

describe('stored settings', () => {
  it('fall back to the defaults when nothing is stored', () => {
    expect(sanitize({})).toEqual(DEFAULTS)
  })

  it('keep values of the right type and choices that exist', () => {
    expect(sanitize({ grain: 80, gradient: 'lime', motion: 'calm' })).toEqual({ ...DEFAULTS, grain: 80, gradient: 'lime', motion: 'calm' })
  })

  it('drop wrong types, unknown choices and unknown keys', () => {
    const out = sanitize({ grain: '80', gradient: 'neon', motion: 3, gradientStrength: Number.NaN, extra: true })
    expect(out).toEqual(DEFAULTS)
    expect('extra' in out).toBe(false)
  })

  it('have a control in the panel for every setting', () => {
    const keys = SETTINGS_PANEL.flatMap((section) => section.controls.map((control) => control.key))
    expect(keys.sort()).toEqual(Object.keys(DEFAULTS).sort())
  })

  it('start with the colour behind the page off', () => {
    expect(DEFAULTS.gradient).toBe('off')
  })

  it('start with the soft grain and write the chosen texture where css reads it', () => {
    expect(DEFAULTS.grainTexture).toBe('soft')
    const dataset: Record<string, string> = {}
    const root = { dataset, style: { setProperty: () => {} } } as unknown as HTMLElement
    applySettings({ ...DEFAULTS, grainTexture: 'fine' }, root)
    expect(dataset['grain']).toBe('fine')
  })

  it('draw grain on the page, the masthead and the page around a maximized part, never on a surface with text on it', () => {
    const css = readFileSync(new URL('./styles/grain.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const carriers = [...css.matchAll(/([^{}]+)\{[^{}]*var\(--grain-img\)[^{}]*\}/g)].flatMap((rule) => rule[1]!.split(',').map((s) => s.trim()))
    expect(carriers.sort()).toEqual(['.masthead::after', '.max-backdrop::after', 'body::after'])
  })
})
