// everything about a bead you can change besides the note: status (close with a reason, snooze,
// pin, reopen), priority, due, labels, and keep when it has gone stale. one quiet block in the
// reader's side column, secondary to reading: small controls, no fills, a rule above it. every
// change raises a toast, with undo where the write has an inverse
import { useEffect } from 'react'
import type { BeadDetail } from '../board-types'
import { dropDraft, peekDraft, sendDraft, useDraft } from './reader'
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

export function Manage({ detail, model }: { detail: BeadDetail; model: Model }) {
  const bead = model.byId.get(detail.summary.id) ?? detail.summary
  const readOnly = model.board.readOnly
  // what is typed here and not sent is a draft by bead: another bead and back finds it. which of
  // the two forms under Status is open is kept the same way, so a refusal that answers after the
  // bead was left and opened again still brings its form back, and only one is ever open
  const id = detail.summary.id
  const reasonKey = `close-reason:${id}`
  const snoozeKey = `snooze-until:${id}`
  const panelKey = `manage-panel:${id}`
  const [reason, setReason] = useDraft(reasonKey)
  const [label, setLabel] = useDraft(`label:${id}`)
  const [panel, setPanel] = useDraft(panelKey)
  const closing = panel === 'close'
  const snoozing = panel === 'snooze'
  // a form left open and empty is no draft: coming back finds it shut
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
    <section className="manage" aria-label="Change this bead">
      <h2>Manage</h2>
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
                    else void writes.status({ ...bead, closeReason: detail.closeReason }, 'open')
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
    </section>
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
