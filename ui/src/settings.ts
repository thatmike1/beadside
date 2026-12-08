// per-browser settings: one localStorage key, defaults, and what each value does to the root
// element (a css variable or a data attribute). the panel draws itself from SETTINGS_PANEL, so a
// new setting is three edits here: a field in Settings, its default, and a control in the panel
// list; plus, when css needs it, a line in applySettings
import { useSyncExternalStore } from 'react'

export type GradientId = 'off' | 'peach' | 'lime' | 'cobalt' | 'overprint'
export type MotionChoice = 'full' | 'calm' | 'off'
export type ThemeChoice = 'light' | 'dark' | 'system'
export type Volume = 'full' | 'quiet' | 'quieter'
/** what motion actually runs: the choice, held down to calm when the system asks for less */
export type Motion = MotionChoice

export interface Settings {
  /** light or dark paper, or whichever the system asks for */
  theme: ThemeChoice
  /** grain on the paper, 0 to 100 */
  grain: number
  /** soft: closer to paper. fine: sharp single specks */
  grainTexture: 'soft' | 'fine'
  /** a soft colour field behind the page, off by default */
  gradient: GradientId
  /** how strong that field is, 0 to 100 */
  gradientStrength: number
  /** full: every move. calm: fades, nothing travels. off: nothing moves */
  motion: MotionChoice
  /** the chart beside the headline that shows how long each waiting thing has waited */
  waitChart: 'show' | 'hide'
  /** full: the page as designed. quiet: the same page turned down, for a tab left open all day.
   * quieter: quiet, and the page dimmed too: softer text, darker faces, a fainter colour field */
  volume: Volume
}

export const DEFAULTS: Settings = {
  theme: 'light',
  grain: 45,
  grainTexture: 'soft',
  gradient: 'off',
  gradientStrength: 60,
  motion: 'full',
  waitChart: 'show',
  volume: 'full',
}

export const STORAGE_KEY = 'beadside.settings'

type KeysOf<V> = { [K in keyof Settings]: Settings[K] extends V ? K : never }[keyof Settings]

export interface RangeControl {
  kind: 'range'
  key: KeysOf<number>
  label: string
  min: number
  max: number
  step: number
  /** how the value reads beside the label */
  format?: (value: number) => string
  /** greyed out while this holds */
  idle?: (settings: Settings) => boolean
}

export interface ChoiceOption {
  value: string
  label: string
  /** a css background for a small preview swatch */
  swatch?: string
}

export interface ChoiceControl {
  kind: 'choice'
  key: KeysOf<string>
  label: string
  options: ChoiceOption[]
  /** a line under the choices, from the current settings */
  note?: (settings: Settings) => string | null
}

export type Control = RangeControl | ChoiceControl

export interface PanelSection {
  title: string
  controls: Control[]
}

// the gradients are named after the looks he loved on his own pages; each is a few soft fields
// of colour over the paper. the css that draws them is in styles/grain.css
const SWATCH: Record<Exclude<GradientId, 'off'>, string> = {
  peach: 'linear-gradient(135deg, #ffd9c2, #f9d3e3 55%, #e3dcff)',
  lime: 'linear-gradient(135deg, #e5f59a, #c9f0dc 55%, #d6e6ff)',
  cobalt: 'linear-gradient(135deg, #c6d3ff, #f3f1e6 55%, #fff1a8)',
  overprint: 'linear-gradient(135deg, #ffc2dc, #f6f2ea 50%, #b8ecf5)',
}

export const SETTINGS_PANEL: PanelSection[] = [
  {
    title: 'Volume',
    controls: [
      {
        kind: 'choice',
        key: 'volume',
        label: 'How loud the page is',
        options: [
          { value: 'full', label: 'Full' },
          { value: 'quiet', label: 'Quiet' },
          { value: 'quieter', label: 'Quieter' },
        ],
        note: (s) => {
          if (s.volume === 'quiet') return 'Same page, turned down: a smaller headline, muted colours, lanes on plain paper. For a tab you leave open.'
          if (s.volume === 'quieter') return 'Quiet, and the page dimmed too: softer text, darker buttons, a fainter colour behind the page.'
          return 'Big counts and full lane colours.'
        },
      },
    ],
  },
  {
    title: 'Paper',
    controls: [
      {
        kind: 'choice',
        key: 'theme',
        label: 'Light or dark',
        options: [
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
          { value: 'system', label: 'System' },
        ],
        note: (s) => (s.theme === 'system' ? `Follows your system, ${systemDark() ? 'dark' : 'light'} right now.` : null),
      },
      { kind: 'range', key: 'grain', label: 'Grain', min: 0, max: 100, step: 1, format: (v) => (v === 0 ? 'none' : `${v}`) },
      {
        kind: 'choice',
        key: 'grainTexture',
        label: 'Grain texture',
        options: [
          { value: 'soft', label: 'Soft' },
          { value: 'fine', label: 'Fine' },
        ],
      },
      {
        kind: 'choice',
        key: 'gradient',
        label: 'Colour behind the page',
        options: [
          { value: 'off', label: 'Off' },
          { value: 'peach', label: 'Peach', swatch: SWATCH.peach },
          { value: 'lime', label: 'Lime', swatch: SWATCH.lime },
          { value: 'cobalt', label: 'Cobalt', swatch: SWATCH.cobalt },
          { value: 'overprint', label: 'Overprint', swatch: SWATCH.overprint },
        ],
      },
      {
        kind: 'range',
        key: 'gradientStrength',
        label: 'Colour strength',
        min: 10,
        max: 100,
        step: 1,
        idle: (s) => s.gradient === 'off',
      },
    ],
  },
  {
    title: 'Front page',
    controls: [
      {
        kind: 'choice',
        key: 'waitChart',
        label: 'How long things have waited',
        options: [
          { value: 'show', label: 'Show' },
          { value: 'hide', label: 'Hide' },
        ],
        note: (s) => (s.waitChart === 'show' ? 'A chart beside the headline, on screens wide enough for it.' : 'The headline stands alone.'),
      },
    ],
  },
  {
    title: 'Motion',
    controls: [
      {
        kind: 'choice',
        key: 'motion',
        label: 'How much moves',
        options: [
          { value: 'full', label: 'Full' },
          { value: 'calm', label: 'Calm' },
          { value: 'off', label: 'Off' },
        ],
        note: (s) => {
          if (s.motion === 'full' && systemAsksLess()) return 'Your system asks for less motion, so this runs as Calm.'
          if (s.motion === 'calm') return 'Things fade instead of moving.'
          if (s.motion === 'off') return 'Nothing animates.'
          return 'Counts roll, cleared rows leave, a lane grows to fill the screen.'
        },
      },
    ],
  },
]

// ---------- the store ----------

const reduceQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
const systemAsksLess = () => reduceQuery?.matches ?? false
const darkQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null
const systemDark = () => darkQuery?.matches ?? false

/** the paper that shows: the choice, with system read from the system now */
export function effectiveTheme(settings: Settings = current): 'light' | 'dark' {
  if (settings.theme === 'system') return systemDark() ? 'dark' : 'light'
  return settings.theme
}

function read(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>
    return sanitize(raw)
  } catch {
    return { ...DEFAULTS }
  }
}

/** keeps only known keys whose value has the default's type, and choices that exist */
export function sanitize(raw: Record<string, unknown>): Settings {
  const out = { ...DEFAULTS } as Record<string, unknown>
  const choices = new Map<string, Set<string>>()
  for (const section of SETTINGS_PANEL)
    for (const control of section.controls)
      if (control.kind === 'choice') choices.set(control.key, new Set(control.options.map((o) => o.value)))
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = raw[key]
    if (typeof value !== typeof fallback) continue
    if (typeof value === 'number' && !Number.isFinite(value)) continue
    if (typeof value === 'string' && choices.has(key) && !choices.get(key)!.has(value)) continue
    out[key] = value
  }
  return out as unknown as Settings
}

let current: Settings = typeof window !== 'undefined' ? read() : { ...DEFAULTS }
const listeners = new Set<() => void>()

function emit() {
  applySettings(current)
  for (const listener of listeners) listener()
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  if (current[key] === value) return
  current = { ...current, [key]: value }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  emit()
}

export function resetSettings() {
  current = { ...DEFAULTS }
  localStorage.removeItem(STORAGE_KEY)
  emit()
}

export function getSettings(): Settings {
  return current
}

/** the motion that runs right now: the choice, held to calm when the system asks for less */
export function effectiveMotion(settings: Settings = current): Motion {
  if (settings.motion === 'full' && systemAsksLess()) return 'calm'
  return settings.motion
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, getSettings)
}

/** the motion that runs, for components that animate from script */
export function useMotion(): Motion {
  const settings = useSettings()
  return effectiveMotion(settings)
}

/** writes the settings onto the root element, where css reads them */
export function applySettings(settings: Settings, root: HTMLElement = document.documentElement) {
  root.style.setProperty('--grain-o', (settings.grain / 100) * 0.22 + '')
  root.style.setProperty('--gradient-o', String(settings.gradientStrength / 100))
  root.dataset.grain = settings.grainTexture
  root.dataset.gradient = settings.gradient
  root.dataset.motion = effectiveMotion(settings)
  root.dataset.volume = settings.volume
  const theme = effectiveTheme(settings)
  root.dataset.theme = theme
  // the browser's own chrome (the address bar on a phone) follows the paper
  if (typeof document !== 'undefined') document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#161719' : '#f2f3ee')
}

if (typeof window !== 'undefined') {
  applySettings(current)
  // another tab changed them
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY && event.key !== null) return
    current = read()
    emit()
  })
  reduceQuery?.addEventListener('change', () => {
    current = { ...current }
    emit()
  })
  darkQuery?.addEventListener('change', () => {
    current = { ...current }
    emit()
  })
}
