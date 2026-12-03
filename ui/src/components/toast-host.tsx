// the one toast, bottom centre: what a write did, and undo while its inverse holds. it fades in
// when a toast appears and out when it goes; a toast that replaces another only swaps its words,
// so a run of quick writes never replays the entrance
import { useEffect, useRef, useState } from 'react'
import { toasts, useToast, type Toast } from '../toasts'

export function ToastHost() {
  const toast = useToast()
  // the last toast stays painted while the host fades out
  const last = useRef<Toast | null>(null)
  if (toast) last.current = toast
  const shown = toast ?? last.current
  const [undoing, setUndoing] = useState(false)
  useEffect(() => setUndoing(false), [toast?.id])

  return (
    <div className="toast-host" data-open={toast ? '' : undefined} aria-hidden={!toast || undefined}>
      <div className={`toast-card ${shown?.tone === 'error' ? 'is-error' : ''}`} role={shown?.tone === 'error' ? 'alert' : 'status'}>
        <span className="toast-text">{shown?.message}</span>
        {shown?.undo ? (
          <button
            type="button"
            className="press toast-undo"
            disabled={!toast || undoing}
            onClick={() => {
              setUndoing(true)
              void toasts.runUndo()
            }}
          >
            {undoing ? 'Undoing…' : 'Undo'}
          </button>
        ) : null}
        <button type="button" className="toast-dismiss" aria-label="dismiss" disabled={!toast} onClick={() => toasts.dismiss()}>
          ×
        </button>
      </div>
    </div>
  )
}
