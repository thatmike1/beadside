// a date picked on purpose: the field, then a button that sends it. a bare date input fires on
// every half-typed year, which would re-date a bead to 0002 on the way to 2026. the date filled in
// is a draft under `draft` (by the bead it acts on), so another bead and back finds it still there
import { dueText as dueWords, validPick } from '../loose-ends'
import type { WriteResult } from '../writes'
import { sendDraft, useDraft } from './reader'

export const dueText = dueWords

export function DatePick({
  label,
  action,
  draft,
  onPick,
  onBack,
  disabled,
}: {
  label: string
  action: string
  draft: string
  /** a write that did not save puts the date back, unless another was filled in or sent since */
  onPick: (date: string) => Promise<WriteResult | void> | void
  /** the date was put back after a write that did not save */
  onBack?: () => void
  disabled?: boolean
}) {
  const [value, setValue] = useDraft(draft)
  const ok = validPick(value, new Date())
  return (
    <span className="date-pick">
      <input type="date" value={value} aria-label={label} disabled={disabled} onChange={(e) => setValue(e.target.value)} />
      <button
        type="button"
        className="press mini"
        disabled={disabled || !ok}
        onClick={async () => {
          if (!ok) return
          const date = value
          const back = sendDraft(draft)
          const result = await onPick(date)
          if (result && !result.saved && back(date)) onBack?.()
        }}
      >
        {action}
      </button>
    </span>
  )
}
