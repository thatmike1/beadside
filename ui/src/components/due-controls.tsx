// a date picked on purpose: the field, then a button that sends it. a bare date input fires on
// every half-typed year, which would re-date a bead to 0002 on the way to 2026
import { useState } from 'react'
import { dueText as dueWords, validPick } from '../loose-ends'

export const dueText = dueWords

export function DatePick({ label, action, onPick, disabled }: { label: string; action: string; onPick: (date: string) => void; disabled?: boolean }) {
  const [value, setValue] = useState('')
  const ok = validPick(value, new Date())
  return (
    <span className="date-pick">
      <input type="date" value={value} aria-label={label} disabled={disabled} onChange={(e) => setValue(e.target.value)} />
      <button
        type="button"
        className="press mini"
        disabled={disabled || !ok}
        onClick={() => {
          if (!ok) return
          onPick(value)
          setValue('')
        }}
      >
        {action}
      </button>
    </span>
  )
}
