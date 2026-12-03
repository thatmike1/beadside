// the settings panel: a button in the masthead and a panel that drops under it. it draws every
// control from SETTINGS_PANEL, so a new setting needs no change here. changes apply as you drag
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import {
  DEFAULTS,
  resetSettings,
  setSetting,
  SETTINGS_PANEL,
  useSettings,
  type ChoiceControl,
  type RangeControl,
  type Settings,
} from '../settings'
import { isTop, useLayer } from '../layers'

export function SettingsButton() {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }

  useLayer('settings', open)
  // escape closes the panel wherever focus fell: "Back to defaults" disables itself on a press and
  // focus drops to the page, out of the panel. it listens before everything behind the panel
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isTop('settings')) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  useEffect(() => {
    if (!open) return
    // the first control takes focus, so tab walks the panel from the top
    panel.current?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true })
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (panel.current?.contains(target) || trigger.current?.contains(target)) return
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    // back and forward move the page under it: the panel closes, as a click outside closes it
    const leave = () => setOpen(false)
    window.addEventListener('popstate', leave)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('popstate', leave)
    }
  }, [open])

  return (
    <div className="settings">
      <button
        ref={trigger}
        type="button"
        className="press settings-trigger"
        aria-expanded={open}
        aria-controls={id}
        aria-label="Settings"
        title="Settings: grain, colour, motion"
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal size={17} strokeWidth={2.25} aria-hidden="true" />
      </button>
      <div
        ref={panel}
        id={id}
        className="settings-panel"
        role="dialog"
        aria-label="Settings"
        data-open={open || undefined}
        inert={!open || undefined}
        onBlur={(event) => {
          // tabbing out of the panel closes it, like any popover
          const next = event.relatedTarget as Node | null
          if (next && !panel.current?.contains(next) && !trigger.current?.contains(next)) setOpen(false)
        }}
      >
        <Panel onClose={() => close(true)} />
      </div>
    </div>
  )
}

function Panel({ onClose }: { onClose: () => void }) {
  const settings = useSettings()
  const changed = (Object.keys(DEFAULTS) as (keyof Settings)[]).some((key) => settings[key] !== DEFAULTS[key])
  return (
    <>
      <header className="settings-head">
        <h2>Settings</h2>
        <span className="takeaway">kept in this browser</span>
        <button type="button" className="settings-close" onClick={onClose} aria-label="Close settings">
          <X size={16} strokeWidth={2.5} aria-hidden="true" />
        </button>
      </header>
      {SETTINGS_PANEL.map((section) => (
        <section key={section.title} className="settings-section">
          <h3>{section.title}</h3>
          {section.controls.map((control) =>
            control.kind === 'range' ? (
              <Range key={control.key} control={control} settings={settings} />
            ) : (
              <Choice key={control.key} control={control} settings={settings} />
            ),
          )}
        </section>
      ))}
      <footer className="settings-foot">
        <button
          type="button"
          className="press settings-reset"
          disabled={!changed}
          onClick={(event) => {
            // the button disables itself: focus goes to the panel's first control, not the page
            const panel = event.currentTarget.closest<HTMLElement>('.settings-panel')
            resetSettings()
            panel?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true })
          }}
        >
          <RotateCcw size={14} strokeWidth={2.5} aria-hidden="true" />
          Back to defaults
        </button>
      </footer>
    </>
  )
}

function Range({ control, settings }: { control: RangeControl; settings: Settings }) {
  const id = useId()
  const value = settings[control.key]
  const idle = control.idle?.(settings) ?? false
  const fill = ((value - control.min) / (control.max - control.min)) * 100
  return (
    <div className={`setting range ${idle ? 'idle' : ''}`}>
      <label htmlFor={id}>
        {control.label}
        <output htmlFor={id}>{control.format ? control.format(value) : value}</output>
      </label>
      <input
        id={id}
        type="range"
        min={control.min}
        max={control.max}
        step={control.step}
        value={value}
        style={{ ['--fill' as string]: `${fill}%` }}
        onChange={(event) => setSetting(control.key, Number(event.target.value))}
      />
    </div>
  )
}

function Choice({ control, settings }: { control: ChoiceControl; settings: Settings }) {
  const name = useId()
  const value = settings[control.key]
  const note = control.note?.(settings)
  const swatched = control.options.some((o) => o.swatch)
  return (
    <fieldset className={`setting choice ${swatched ? 'swatched' : ''}`}>
      <legend>{control.label}</legend>
      <div className="choice-options">
        {control.options.map((option) => (
          <label key={option.value} className="choice-option">
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => setSetting(control.key, option.value as Settings[typeof control.key])}
            />
            {swatched && <span className="swatch" style={option.swatch ? { background: option.swatch } : undefined} aria-hidden="true" />}
            <span className="choice-label">{option.label}</span>
          </label>
        ))}
      </div>
      {note && <p className="setting-note">{note}</p>}
    </fieldset>
  )
}
