// everything about a bead you can change besides the note: status (close with a reason, snooze,
// pin, reopen), priority, due, labels, and keep when it has gone stale. it sits behind a gear in
// the reader's top bar, so the reading column and the side column stay for reading. the panel
// drops over the bead from the top bar and the bead underneath does not move, so his place in it
// holds. every change raises a toast, with undo where the write has an inverse
import { Settings as Cog, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { BeadDetail, BeadSummary } from '../board-types'
import { dropDraft, peekDraft, sendDraft, useDraft } from './reader'
import { fullDate } from '../format'
import { isTop, useLayer } from '../layers'
import { daysUntouched, isStale } from '../loose-ends'
import type { Model } from '../model'
import { READ_ONLY_WHY } from '../read-only'
import { writes } from '../writes'
import { DatePick, dueText } from './due-controls'

const PRIORITIES = [0, 1, 2, 3, 4]

/** bd accepts labels of 1 to 128 characters with no whitespace */
export function validLabel(value: string): boolean {
  return value.length > 0 && value.length <= 128 && !/\s/.test(value)
}

/** the status verbs master's write row offers, for a bead in `status` */
export function statusVerbs(status: BeadDetail['summary']['status']): ('close' | 'snooze' | 'pin' | 'unpin' | 'reopen')[] {
  if (status === 'closed') return ['reopen']
  if (status === 'deferred') return ['reopen', 'close']
  if (status === 'pinned') return ['unpin', 'close']
  return ['close', 'snooze', 'pin']
}

/** the draft keys Manage keeps for bead `id`: what is typed and not sent, and which form is open */
const draftKeys = (id: string) => ({
  reason: `close-reason:${id}`,
  snooze: `snooze-until:${id}`,
  label: `label:${id}`,
  due: `due:${id}`,
  panel: `manage-panel:${id}`,
})

/**
 * the gear in the reader's top bar and the panel it opens. words typed in the panel and not sent
 * outlive it as drafts, so the gear says when something waits behind it: shut by hand, or put back
 * by a write that was refused while the panel was shut. a bead left with a form open and words in
 * it comes back with the panel open on that form
 */
export function ManageGear({ id, detail, model }: { id: string; detail: BeadDetail | undefined; model: Model }) {
  const bead = model.byId.get(id) ?? detail?.summary
  const keys = draftKeys(id)
  const [open, setOpen] = useState(() => peekDraft(keys.panel) !== '')
  const gear = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()
  // opened by a press: focus goes into the panel. opened by coming back to a bead, it stays put
  const pressed = useRef(false)
  const [reason] = useDraft(keys.reason)
  const [snooze] = useDraft(keys.snooze)
  const [label] = useDraft(keys.label)
  const [due] = useDraft(keys.due)
  const [form] = useDraft(keys.panel)
  // a bead the board does not know waits for its detail before the panel can show
  const shown = open && Boolean(bead)
  const waiting = !shown && Boolean(reason || snooze || label || due || form)

  const shut = (refocus: boolean) => {
    setOpen(false)
    if (refocus) gear.current?.focus()
  }

  useLayer('manage', shown)
  useEffect(() => {
    if (!shown) return
    if (pressed.current && !panel.current?.contains(document.activeElement)) {
      // the first control that takes a press; on a read-only board none does, so the close button
      const controls = [...(panel.current?.querySelectorAll<HTMLButtonElement | HTMLInputElement>('.manage-rows :is(button, input)') ?? [])]
      const first = controls.find((el) => !el.disabled && !el.closest('fieldset[disabled]'))
      ;(first ?? panel.current?.querySelector<HTMLElement>('.manage-shut'))?.focus({ preventScroll: true })
    }
    pressed.current = false
    // escape with focus outside the panel (a write that answered took its button away, and focus
    // fell to the page) still shuts it first. inside it the panel's own handler takes the key,
    // after the fields that use escape themselves
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !isTop('manage')) return
      if (panel.current?.contains(event.target as Node)) return
      event.preventDefault()
      event.stopPropagation()
      shut(true)
    }
    const outside = (event: PointerEvent) => {
      const target = event.target as Element
      if (panel.current?.contains(target) || gear.current?.contains(target)) return
      // the toast a change raised, and its undo, belong to the panel's work
      if (target.closest?.('.toast-host')) return
      setOpen(false)
    }
    const leave = () => setOpen(false)
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', outside)
    window.addEventListener('popstate', leave)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('popstate', leave)
    }
  }, [shown])

  return (
    <>
      <button
        ref={gear}
        type="button"
        className={`press manage-gear ${shown ? 'on' : ''} ${waiting ? 'waiting' : ''}`}
        disabled={!bead}
        aria-expanded={shown}
        aria-controls={shown ? panelId : undefined}
        aria-label={waiting ? 'Manage this bead, unsent changes wait in it' : 'Manage this bead'}
        title={waiting ? 'Manage: something you typed here is not sent yet' : 'Manage: status, priority, due, labels'}
        onClick={() => {
          pressed.current = !shown
          setOpen(!shown)
        }}
      >
        <Cog size={16} strokeWidth={2.25} aria-hidden="true" />
        {waiting && <span className="gear-wait">unsent</span>}
      </button>
      {shown && bead && (
        <div
          ref={panel}
          id={panelId}
          className="manage manage-panel"
          role="dialog"
          aria-label="Manage this bead"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            event.stopPropagation()
            shut(true)
          }}
          onBlur={(event) => {
            // tabbing out of the panel shuts it, like any popover; what was typed stays a draft
            const next = event.relatedTarget as Node | null
            if (next && !panel.current?.contains(next) && !gear.current?.contains(next)) setOpen(false)
          }}
        >
          <header className="manage-head">
            <h2>Manage</h2>
            <button type="button" className="manage-shut" onClick={() => shut(true)} aria-label="Close the manage panel">
              <X size={16} strokeWidth={2.5} aria-hidden="true" />
            </button>
          </header>
          <Manage bead={bead} closeReason={detail?.closeReason ?? ''} model={model} />
          <p className="manage-filed">
            Filed {fullDate(bead.created)}
            {bead.closed ? `, done ${fullDate(bead.closed)}` : ''}.
          </p>
        </div>
      )}
    </>
  )
}

function Manage({ bead, closeReason, model }: { bead: BeadSummary; closeReason: string; model: Model }) {
  const readOnly = model.board.readOnly
  // what is typed here and not sent is a draft by bead: another bead and back finds it. which of
  // the two forms under Status is open is kept the same way, so a refusal that answers after the
  // bead was left and opened again still brings its form back, and only one is ever open
  const id = bead.id
  const { reason: reasonKey, snooze: snoozeKey, panel: panelKey } = draftKeys(id)
  const [reason, setReason] = useDraft(reasonKey)
  const [label, setLabel] = useDraft(`label:${id}`)
  const [panel, setPanel] = useDraft(panelKey)
  const closing = panel === 'close'
  const snoozing = panel === 'snooze'
  // a form left open and empty is no draft: coming back, or opening the panel again, finds it shut
  useEffect(
    () => () => {
      const open = peekDraft(panelKey)
      if ((open === 'close' && !peekDraft(reasonKey)) || (open === 'snooze' && !peekDraft(snoozeKey))) dropDraft(panelKey)
    },
    [panelKey, reasonKey, snoozeKey],
  )
  const now = new Date()
  const known = [...new Set(model.board.beads.flatMap((b) => b.labels))].filter((l) => !bead.labels.includes(l)).sort()
  const verbs = statusVerbs(bead.status)
  const off = readOnly

  const close = async () => {
    const why = reason.trim()
    setPanel('')
    const back = sendDraft(reasonKey)
    const result = await writes.close(bead, why || undefined)
    // refused: the reason he typed comes back with its form, unless he started another
    if (!result.saved && back(why)) setPanel('close')
  }
  // a due date chosen by a button: a date filled in beside it is no longer waiting to be sent
  const presetDue = async (due: string | null) => {
    const result = await writes.due(bead, due)
    if (result.saved) dropDraft(`due:${id}`)
  }
  const addLabel = async () => {
    const value = label.trim()
    if (!validLabel(value) || bead.labels.includes(value)) return
    const back = sendDraft(`label:${id}`)
    const result = await writes.labels(bead, { add: [value] })
    if (!result.saved) back(value)
  }

  return (
    <>
      {readOnly && <p className="manage-off">{READ_ONLY_WHY}</p>}
      <fieldset className="manage-rows" disabled={off}>
        <div className="manage-row">
          <span className="manage-key">Status</span>
          <div className="manage-val">
            <span className="manage-now">
              {STATUS_NOW[bead.status]}
              {bead.status === 'deferred' && bead.defer ? ` until ${new Date(bead.defer).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}
            </span>
            <span className="manage-buttons">
              {verbs.map((verb) => (
                <button
                  key={verb}
                  type="button"
                  className={`press mini ${(verb === 'close' && closing) || (verb === 'snooze' && snoozing) ? 'on' : ''}`}
                  aria-expanded={verb === 'close' ? closing : verb === 'snooze' ? snoozing : undefined}
                  onClick={() => {
                    if (verb === 'close') setPanel(closing ? '' : 'close')
                    else if (verb === 'snooze') setPanel(snoozing ? '' : 'snooze')
                    else if (verb === 'pin') void writes.status(bead, 'pinned')
                    // a reopen's undo closes it again with the reason it had
                    else void writes.status({ ...bead, closeReason }, 'open')
                  }}
                >
                  {VERB_LABEL[verb]}
                </button>
              ))}
            </span>
          </div>
        </div>
        {closing && (
          <form
            className="manage-sub"
            onSubmit={(e) => {
              e.preventDefault()
              void close()
            }}
          >
            <input
              autoFocus
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setPanel('')
                }
              }}
              placeholder="Why, in a few words (optional)"
              aria-label="close reason"
            />
            <button type="submit" className="press mini strong">
              Close it
            </button>
          </form>
        )}
        {snoozing && (
          <div className="manage-sub">
            <button
              type="button"
              className="press mini strong"
              onClick={async () => {
                setPanel('')
                const result = await writes.snooze(bead)
                // snoozed for four weeks: a date filled in beside it is no longer waiting to be sent
                if (result.saved) dropDraft(snoozeKey)
              }}
            >
              Four weeks
            </button>
            <DatePick
              label="snooze until"
              action="Until then"
              draft={snoozeKey}
              onPick={(date) => {
                setPanel('')
                return writes.snooze(bead, date)
              }}
              // refused: the date comes back with its form, as a close's reason does
              onBack={() => setPanel('snooze')}
            />
          </div>
        )}

        <div className="manage-row">
          <span className="manage-key">Priority</span>
          <div className="manage-val">
            <span className="segment" role="group" aria-label="priority, 0 is highest">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`press mini ${p === bead.priority ? 'on' : ''}`}
                  aria-pressed={p === bead.priority}
                  onClick={() => p !== bead.priority && void writes.priority(bead, p)}
                >
                  p{p}
                </button>
              ))}
            </span>
          </div>
        </div>

        {bead.status !== 'closed' && (
          <div className="manage-row">
            <span className="manage-key">Due</span>
            <div className="manage-val">
              <span className={`manage-now ${bead.due && new Date(bead.due) < now ? 'hot' : ''}`}>{bead.due ? dueText(bead.due, now).replace(/^due /, '') : 'no date'}</span>
              <span className="manage-buttons">
                <button type="button" className="press mini" onClick={() => void presetDue('+1w')} title="due a week from now">
                  +1w
                </button>
                <button type="button" className="press mini" onClick={() => void presetDue('+2w')} title="due two weeks from now">
                  +2w
                </button>
                <DatePick label="due on" action="Set" draft={`due:${id}`} onPick={(date) => writes.due(bead, date)} />
                {bead.due && (
                  <button type="button" className="press mini" onClick={() => void presetDue(null)} title="take the due date off">
                    No date
                  </button>
                )}
              </span>
            </div>
          </div>
        )}

        <div className="manage-row">
          <span className="manage-key">Labels</span>
          <div className="manage-val labels">
            {bead.labels.map((l) => (
              <span key={l} className="label-chip">
                {l}
                <button type="button" aria-label={`remove ${l}`} title={`remove ${l}`} onClick={() => void writes.labels(bead, { remove: [l] })}>
                  ×
                </button>
              </span>
            ))}
            <form
              className="label-add"
              onSubmit={(e) => {
                e.preventDefault()
                void addLabel()
              }}
            >
              <input
                list="manage-known-labels"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    setLabel('')
                    e.currentTarget.blur()
                  }
                }}
                placeholder="add a label"
                aria-label="add a label"
              />
              <datalist id="manage-known-labels">
                {known.map((l) => (
                  <option key={l} value={l} />
                ))}
              </datalist>
              <button type="submit" className="press mini" disabled={!validLabel(label.trim()) || bead.labels.includes(label.trim())}>
                Add
              </button>
            </form>
          </div>
        </div>

        {isStale(bead, now) && (
          <div className="manage-row">
            <span className="manage-key">Stale</span>
            <div className="manage-val">
              <span className="manage-now">untouched {daysUntouched(bead, now)} days</span>
              <button type="button" className="press mini" onClick={() => void writes.keep(bead)} title="still wanted: stamp it kept, it leaves the stale list for 30 days">
                Keep it
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </>
  )
}

const STATUS_NOW: Record<BeadDetail['summary']['status'], string> = {
  open: 'open',
  in_progress: 'in progress',
  blocked: 'blocked',
  deferred: 'snoozed',
  pinned: 'pinned',
  closed: 'done',
}

const VERB_LABEL = { close: 'Close…', snooze: 'Snooze…', pin: 'Pin', unpin: 'Unpin', reopen: 'Reopen' } as const
