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

  it('start light, and write light or dark where css reads it', () => {
    expect(DEFAULTS.theme).toBe('light')
    expect(sanitize({ theme: 'dusk' }).theme).toBe('light')
    const dataset: Record<string, string> = {}
    const root = { dataset, style: { setProperty: () => {} } } as unknown as HTMLElement
    applySettings({ ...DEFAULTS, theme: 'dark' }, root)
    expect(dataset['theme']).toBe('dark')
    applySettings({ ...DEFAULTS, theme: 'light' }, root)
    expect(dataset['theme']).toBe('light')
  })

  it('start at full volume, and write quiet or quieter where css and the first paint read it', () => {
    expect(DEFAULTS.volume).toBe('full')
    expect(sanitize({ volume: 'loud' }).volume).toBe('full')
    const dataset: Record<string, string> = {}
    const root = { dataset, style: { setProperty: () => {} } } as unknown as HTMLElement
    applySettings({ ...DEFAULTS, volume: 'quiet' }, root)
    expect(dataset['volume']).toBe('quiet')
    applySettings({ ...DEFAULTS, volume: 'quieter' }, root)
    expect(dataset['volume']).toBe('quieter')
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    expect(html).toContain("s.volume === 'quiet' || s.volume === 'quieter'")
  })

  it('leave no fixed light colour behind for dark mode: every role light mode defines, dark mode defines too', () => {
    const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
    const block = (css: string, selector: string) => {
      const at = css.indexOf(`${selector} {`)
      return css.slice(at, css.indexOf('\n}', at))
    }
    const roles = (css: string) => [...css.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((m) => m[1]!)
    const base = strip(readFileSync(new URL('./styles.css', import.meta.url), 'utf8'))
    const dark = strip(readFileSync(new URL('./styles/dark.css', import.meta.url), 'utf8'))
    const colours = roles(block(base, ':root')).filter((name) => !/^--(display|body|mono|reader-w|ease-out|mast-h)$/.test(name))
    const darkRoles = new Set(roles(block(dark, ":root[data-theme='dark']")))
    expect(colours.filter((name) => !darkRoles.has(name))).toEqual([])
  })
})
