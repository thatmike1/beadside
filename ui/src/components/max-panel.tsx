// a part of the front page that takes the screen. it grows out of the box it sat in (the element
// marked data-max-source with the same name) and shrinks back into it when the restore button or
// escape is pressed. a second escape during the shrink, and the back button, restore at once.
// the grow is a clip-path reveal on the panel at its full size, so nothing inside reflows while
// it plays, and the content fades in a beat behind the edge. it renders on the body: the view is
// a size container, and a container holds fixed children inside itself
import { Minimize2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Maxed } from '../route'
import { effectiveMotion } from '../settings'
import { useLayer } from '../layers'

const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'

// the panel on screen, so a key press can ask for the shrink the restore button plays
let shrinkOnScreen: (() => boolean) | null = null
/** plays the maximized panel's shrink and restores when it ends. false when no panel is up or one is already shrinking */
export const shrinkMaxPanel = (): boolean => shrinkOnScreen?.() ?? false
const RADIUS = 14

function sourceInset(which: Maxed, panel: HTMLElement): string | null {
  const source = document.querySelector<HTMLElement>(`[data-max-source="${which}"]`)
  if (!source) return null
  const s = source.getBoundingClientRect()
  const p = panel.getBoundingClientRect()
  if (s.width === 0 || s.bottom < 0 || s.top > window.innerHeight) return null
  const top = Math.max(0, s.top - p.top)
  const left = Math.max(0, s.left - p.left)
  const right = Math.max(0, p.right - s.right)
  const bottom = Math.max(0, p.bottom - s.bottom)
  return `inset(${top}px ${right}px ${bottom}px ${left}px round 12px)`
}

export function MaxPanel({
  which,
  className,
  head,
  children,
  onRestore,
  label,
}: {
  which: Maxed
  className: string
  head: ReactNode
  children: ReactNode
  /** leaves the maximized state; called after the shrink has played */
  onRestore: () => void
  label: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const leaving = useRef(false)
  // the shrink's finish acts only while this panel is still the one on screen: escape or the back
  // button can restore it mid-shrink, and another lane can be maximized before the shrink ends
  const alive = useRef(true)
  const shrink = useRef<Animation[]>([])
  useLayer('max', true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      for (const animation of shrink.current) animation.cancel()
      shrink.current = []
    }
  }, [])

  // the page under the panel stays where it was and does not scroll
  useEffect(() => {
    const root = document.documentElement
    root.dataset.maxed = which
    return () => {
      delete root.dataset.maxed
    }
  }, [which])

  useLayoutEffect(() => {
    const el = panel.current
    if (!el) return
    const motion = effectiveMotion()
    if (motion === 'off') return
    const veil = backdrop.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: motion === 'calm' ? 180 : 300, easing: 'ease-out' })
    if (motion === 'calm') {
      const fade = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
      return () => {
        fade.cancel()
        veil?.cancel()
      }
    }
    const from = sourceInset(which, el)
    const grow = el.animate(
      [{ clipPath: from ?? `inset(24px 24px 24px 24px round ${RADIUS}px)`, opacity: from ? 1 : 0 }, { clipPath: `inset(0px 0px 0px 0px round ${RADIUS}px)`, opacity: 1 }],
      { duration: 340, easing: EASE },
    )
    const reveal = body.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: 110, easing: 'ease-out', fill: 'backwards' })
    return () => {
      grow.cancel()
      reveal?.cancel()
      veil?.cancel()
    }
    // the grow plays once per maximize
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const restore = () => {
    const el = panel.current
    if (leaving.current || !alive.current) return
    const motion = effectiveMotion()
    if (!el || motion === 'off') return onRestore()
    leaving.current = true
    for (const animation of el.getAnimations()) animation.finish()
    const done = () => {
      if (alive.current) onRestore()
    }
    const veil = backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motion === 'calm' ? 140 : 260, easing: 'ease-out', fill: 'forwards' })
    if (veil) shrink.current.push(veil)
    if (motion === 'calm') {
      const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' })
      fade.onfinish = done
      shrink.current.push(fade)
      return
    }
    const to = sourceInset(which, el)
    const dim = body.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' })
    if (dim) shrink.current.push(dim)
    const close = el.animate(
      [
        { clipPath: `inset(0px 0px 0px 0px round ${RADIUS}px)`, opacity: 1 },
        { clipPath: to ?? `inset(24px 24px 24px 24px round ${RADIUS}px)`, opacity: to ? 1 : 0, offset: 0.85 },
        { clipPath: to ?? `inset(24px 24px 24px 24px round ${RADIUS}px)`, opacity: 0 },
      ],
      { duration: 280, easing: EASE, fill: 'forwards' },
    )
    close.onfinish = done
    shrink.current.push(close)
  }

  const latestRestore = useRef(restore)
  latestRestore.current = restore
  useEffect(() => {
    const ask = () => {
      if (leaving.current || !alive.current) return false
      latestRestore.current()
      return true
    }
    shrinkOnScreen = ask
    return () => {
      if (shrinkOnScreen === ask) shrinkOnScreen = null
    }
  }, [])

  return createPortal(
    <>
      <div ref={backdrop} className="max-backdrop" aria-hidden="true" onClick={restore} />
      <div ref={panel} className={`max-panel ${className}`} role="region" aria-label={label} data-max={which}>
        <div className="max-scroll">
          <header className="max-head">
            {head}
            <button type="button" className="press max-restore" onClick={restore} title="Back to the board (Esc)" aria-label="Back to the board">
              <Minimize2 size={16} strokeWidth={2.5} aria-hidden="true" />
              <span className="max-restore-label">Back to the board</span>
              <kbd>Esc</kbd>
            </button>
          </header>
          <div ref={body} className="max-body">
            {children}
          </div>
        </div>
      </div>
    </>,
    document.body,
  )
}
