// loose ends: what master's inbox calls due and stale, off the wall. beads overdue or due within
// the week, each with the one-click re-dates, and today's three stale picks with keep, snooze and
// close. a row you settle stays where it was, dimmed and saying what you did, until you leave the
// view, so the next row's buttons never slide under the pointer
import { useRef, useState } from 'react'
import type { BeadSummary } from '../board-types'
import { DatePick } from '../components/due-controls'
import { plural } from '../format'
import { useHeldList } from '../held-list'
import { HomeIcon } from '../home-mark'
import { dueState, dueText, settledText, STALE_CLOSE_REASON, untouchedText, type LooseAction } from '../loose-ends'
import type { Model } from '../model'
import { READ_ONLY_WHY } from '../read-only'
import { useLooseEnds } from '../use-loose-ends'
import { writes, type WriteResult } from '../writes'

/** the two counts the front page's quiet line needs, and whether today's picks are known yet */
export function useLooseEndCounts(model: Model): { due: number; overdue: number; stale: number; ready: boolean } {
  const ends = useLooseEnds(model.board.beads, { readOnly: model.board.readOnly })
  return { due: ends.due.length, overdue: ends.due.filter((b) => b.dueState === 'overdue').length, stale: ends.stale.length, ready: ends.ready }
}

/**
 * one quiet line for the front page: "2 due this week, 3 stale to look at". nothing when there
 * is nothing. the lead places it under the statement
 */
export function LooseEndsLine({ model, onGo }: { model: Model; onGo: () => void }) {
  const { due, overdue, stale, ready } = useLooseEndCounts(model)
  if (!ready || (due === 0 && stale === 0)) return null
  const parts: string[] = []
  if (due) parts.push(overdue ? `${due} due this week, ${overdue} overdue` : `${due} due this week`)
  if (stale) parts.push(`${stale} stale to look at`)
  return (
    <button type="button" className="loose-line" onClick={onGo}>
      <span className="loose-line-label">Loose ends</span> {parts.join(', ')}
      <span aria-hidden="true" className="loose-line-arrow">
        →
      </span>
    </button>
  )
}

export function LooseEndsView({ model, selected, onOpen }: { model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const ends = useLooseEnds(model.board.beads, { readOnly: model.board.readOnly })
  const due = useHeldList(ends.due)
  const stale = useHeldList(ends.stale)
  const [done, setDone] = useState<Record<string, { action: LooseAction; result: WriteResult | null }>>({})
  const readOnly = model.board.readOnly
  const now = new Date()

  // rows that left once: when one comes back (an undo), its buttons come back with it
  const wasLeft = useRef(new Set<string>())
  for (const id of [...due.left, ...stale.left]) wasLeft.current.add(id)

  const act = async (bead: BeadSummary, action: LooseAction) => {
    wasLeft.current.delete(bead.id)
    setDone((d) => ({ ...d, [bead.id]: { action, result: null } }))
    const result =
      action.kind === 'redate'
        ? await writes.due(bead, action.due)
        : action.kind === 'keep'
          ? await writes.keep(bead)
          : action.kind === 'snooze'
            ? await writes.snooze(bead)
            : await writes.close(bead, STALE_CLOSE_REASON)
    setDone((d) => ({ ...d, [bead.id]: { action, result } }))
  }

  const settled = (id: string) => {
    const entry = done[id]
    const back = wasLeft.current.has(id) && !due.left.has(id) && !stale.left.has(id)
    return entry && entry.result?.saved !== false && !back ? entry : null
  }

  return (
    <div className="loose-view">
      <header className="section-head wide">
        <h1>Loose ends</h1>
        <p className="takeaway">
          What has a date coming up, and three beads nobody touched in a month, picked for today. One click each; undo sits in the note at the bottom.
        </p>
        {readOnly && <p className="write-notice refused">{READ_ONLY_WHY}</p>}
      </header>
      <div className="loose-columns">
        <section className="loose-column" aria-label="Due this week">
          <header className="section-head">
            <h2>
              Due this week <span className="group-count">{ends.due.length}</span>
            </h2>
            <p className="takeaway">overdue first, then by date. +1w and +2w count from today</p>
          </header>
          {due.rows.length === 0 && <p className="quiet empty-note">Nothing is due in the next seven days.</p>}
          {due.rows.map((bead) => {
            const mark = settled(bead.id)
            const gone = due.left.has(bead.id)
            const state = dueState(bead, now)
            return (
              <LooseRow
                key={bead.id}
                bead={bead}
                model={model}
                selected={selected === bead.id}
                onOpen={onOpen}
                why={bead.due ? dueText(bead.due, now) : ''}
                hot={state === 'overdue'}
                settled={mark ? settledText(mark.action) : gone ? 'off the list' : null}
                failed={done[bead.id]?.result?.saved === false ? done[bead.id]!.result!.message : null}
              >
                <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'redate', due: '+1w' })} title="due a week from now">
                  +1w
                </button>
                <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'redate', due: '+2w' })} title="due two weeks from now">
                  +2w
                </button>
                <DatePick label={`new due date for ${bead.title}`} action="Set" disabled={readOnly} onPick={(date) => void act(bead, { kind: 'redate', due: date })} />
              </LooseRow>
            )
          })}
        </section>
        <section className="loose-column" aria-label="Stale today">
          <header className="section-head">
            <h2>
              Stale, today’s three <span className="group-count">{ends.stale.length}</span>
            </h2>
            <p className="takeaway">
              {plural(ends.staleTotal, 'bead')} untouched for 30 days or more. Three a day, so the old pile gets a look without becoming one
            </p>
          </header>
          {ends.ready && stale.rows.length === 0 && <p className="quiet empty-note">No stale picks today.</p>}
          {stale.rows.map((bead) => {
            const mark = settled(bead.id)
            const gone = stale.left.has(bead.id)
            return (
              <LooseRow
                key={bead.id}
                bead={bead}
                model={model}
                selected={selected === bead.id}
                onOpen={onOpen}
                why={untouchedText(bead, now)}
                hot={false}
                settled={mark ? settledText(mark.action) : gone ? 'off the list' : null}
                failed={done[bead.id]?.result?.saved === false ? done[bead.id]!.result!.message : null}
              >
                <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'keep' })} title="still wanted: stamp it kept, it leaves the stale list for 30 days">
                  Keep
                </button>
                <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'snooze' })} title="defer it four weeks">
                  Snooze 4w
                </button>
                <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'close' })} title="close it as stale">
                  Close
                </button>
              </LooseRow>
            )
          })}
        </section>
      </div>
    </div>
  )
}

function LooseRow({
  bead,
  model,
  selected,
  onOpen,
  why,
  hot,
  settled,
  failed,
  children,
}: {
  bead: BeadSummary
  model: Model
  selected: boolean
  onOpen: (id: string) => void
  why: string
  hot: boolean
  /** what was done, once it was; the buttons give way to it */
  settled: string | null
  failed: string | null
  children: React.ReactNode
}) {
  const home = model.homeOf(bead.id)
  const mark = model.markOf(bead.id)
  return (
    <article className={`loose-row ${selected ? 'selected' : ''}`} data-settled={settled ? '' : undefined}>
      <button type="button" className="loose-open" onClick={() => onOpen(bead.id)} aria-current={selected || undefined}>
        <HomeIcon mark={mark} title={home?.title ?? 'no home yet'} />
        <span className="loose-text">
          <span className="loose-title">{bead.title}</span>
          <span className="loose-sub">
            <span style={{ color: mark.color }} className="loose-home">
              {home?.title ?? 'No home yet'}
            </span>
            <span className={`loose-why ${hot ? 'hot' : ''}`}>{why}</span>
          </span>
        </span>
      </button>
      <div className="loose-acts">{settled ? <span className="loose-done">{settled}</span> : children}</div>
      {failed && <p className="write-notice refused loose-failed">{failed}</p>}
    </article>
  )
}
