// a number that rolls when it changes: the old one leaves upward and the new one comes in from
// below when it grows, the other way when it shrinks. it never animates on first paint, only on
// a change, and a change mid-roll jumps the running roll to its end and starts from there
import { useLayoutEffect, useRef, useState } from 'react'
import { useMotion } from '../settings'

const ROLL_MS = 340
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)'

export function Roll({ value, className = '' }: { value: number; className?: string }) {
  const motion = useMotion()
  const [shown, setShown] = useState({ now: value, was: null as number | null, key: 0 })
  const nowRef = useRef<HTMLSpanElement>(null)
  const wasRef = useRef<HTMLSpanElement>(null)
  const running = useRef<Animation[]>([])

  // a new value: keep the old one on screen for its exit
  if (value !== shown.now) {
    setShown({ now: value, was: motion === 'off' ? null : shown.now, key: shown.key + 1 })
  }

  useLayoutEffect(() => {
    if (shown.was === null) return
    for (const animation of running.current) animation.finish()
    const up = shown.now > shown.was
    const now = nowRef.current
    const was = wasRef.current
    if (!now || !was) return
    const calm = motion !== 'full'
    const options: KeyframeAnimationOptions = { duration: calm ? 200 : ROLL_MS, easing: EASE, fill: 'both' }
    const shift = up ? '0.9em' : '-0.9em'
    const enter = now.animate(
      calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ transform: `translateY(${shift})`, opacity: 0 }, { transform: 'none', opacity: 1 }],
      options,
    )
    const leave = was.animate(
      calm
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [{ transform: 'none', opacity: 1 }, { transform: `translateY(${up ? '-0.9em' : '0.9em'})`, opacity: 0 }],
      options,
    )
    running.current = [enter, leave]
    leave.onfinish = () => {
      enter.cancel()
      setShown((s) => (s.key === shown.key ? { ...s, was: null } : s))
    }
    return () => {
      enter.cancel()
      leave.cancel()
    }
  }, [shown, motion])

  return (
    <span className={`roll ${className}`} data-rolling={shown.was !== null || undefined}>
      <span ref={nowRef} className="roll-now" key={`n${shown.key}`}>
        {shown.now}
      </span>
      {shown.was !== null && (
        <span ref={wasRef} className="roll-was" key={`w${shown.key}`} aria-hidden="true">
          {shown.was}
        </span>
      )}
    </span>
  )
}
