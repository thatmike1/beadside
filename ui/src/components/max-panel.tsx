// a part of the front page that takes the screen. it grows out of the box it sat in (the element
// marked data-max-source with the same name) and shrinks back into it when the restore button is
// pressed. escape and the back button restore at once: keyboard and history moves never animate.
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
  useLayer('max', true)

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
    if (leaving.current) return
    const motion = effectiveMotion()
    if (!el || motion === 'off') return onRestore()
    leaving.current = true
    for (const animation of el.getAnimations()) animation.finish()
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motion === 'calm' ? 140 : 260, easing: 'ease-out', fill: 'forwards' })
    if (motion === 'calm') {
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' }).onfinish = onRestore
      return
    }
    const to = sourceInset(which, el)
    body.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: 'ease-out', fill: 'forwards' })
    el.animate(
      [
        { clipPath: `inset(0px 0px 0px 0px round ${RADIUS}px)`, opacity: 1 },
        { clipPath: to ?? `inset(24px 24px 24px 24px round ${RADIUS}px)`, opacity: to ? 1 : 0, offset: 0.85 },
        { clipPath: to ?? `inset(24px 24px 24px 24px round ${RADIUS}px)`, opacity: 0 },
      ],
      { duration: 280, easing: EASE, fill: 'forwards' },
    ).onfinish = onRestore
  }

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
