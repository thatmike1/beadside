// loose ends: what master's inbox calls due and stale, off the wall. beads overdue or due within
// the week, each with the one-click re-dates, and today's three stale picks with keep, snooze and
// close. a row you settle stays where it was, dimmed and saying what you did, until you leave the
// view, so the next row's buttons never slide under the pointer
import { useRef, useState } from 'react'
import { Roll } from '../components/roll'
import type { BeadSummary } from '../board-types'
import { DatePick } from '../components/due-controls'
import { dropDraft } from '../components/reader'
import { plural } from '../format'
import { useHeldList } from '../held-list'
import { HomeIcon } from '../home-mark'
import { dueRowWords, dueWords, settledText, STALE_CLOSE_REASON, untouchedText, type LooseAction } from '../loose-ends'
import type { Model } from '../model'
import { READ_ONLY_WHY } from '../read-only'
import { useLooseEnds } from '../use-loose-ends'
import { writes, type WriteResult } from '../writes'
import { Clear, useCleared } from '../components/clear'

/** the two counts the front page's quiet line needs, and whether today's picks are known yet */
export function useLooseEndCounts(model: Model): { due: number; overdue: number; soon: number; dueWords: string[]; stale: number; ready: boolean } {
  const ends = useLooseEnds(model.board.beads, { readOnly: model.board.readOnly })
  const overdue = ends.due.filter((b) => b.dueState === 'overdue').length
  return { due: ends.due.length, overdue, soon: ends.due.length - overdue, dueWords: dueWords(ends.due), stale: ends.stale.length, ready: ends.ready }
}

/**
 * one quiet line for the front page: "1 overdue, 2 due this week, 3 stale to look at". nothing when there
 * is nothing. the lead places it under the statement
 */
export function LooseEndsLine({ model, onGo }: { model: Model; onGo: () => void }) {
  const { due, dueWords: words, stale, ready } = useLooseEndCounts(model)
  if (!ready || (due === 0 && stale === 0)) return null
  const parts = [...words]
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
  const [done, setDone] = useState<Record<string, { action: LooseAction; result: WriteResult | null; before: Pick<BeadSummary, 'due' | 'status'> }>>({})
  const readOnly = model.board.readOnly
  const now = new Date()

  // rows that left once: when one comes back (an undo), its buttons come back with it
  const wasLeft = useRef(new Set<string>())
  for (const id of [...due.left, ...stale.left]) wasLeft.current.add(id)

  const act = async (bead: BeadSummary, action: LooseAction) => {
    wasLeft.current.delete(bead.id)
    const before = { due: bead.due, status: bead.status }
    setDone((d) => ({ ...d, [bead.id]: { action, result: null, before } }))
    const result =
      action.kind === 'redate'
        ? await writes.due(bead, action.due)
        : action.kind === 'keep'
          ? await writes.keep(bead)
          : action.kind === 'snooze'
            ? await writes.snooze(bead)
            : await writes.close(bead, STALE_CLOSE_REASON)
    setDone((d) => ({ ...d, [bead.id]: { action, result, before } }))
    // re-dated by a button: a date filled in beside it is no longer waiting to be sent
    if (result.saved && action.kind === 'redate' && action.due.startsWith('+')) dropDraft(`due:${bead.id}`)
    return result
  }

  const settled = (id: string) => {
    const entry = done[id]
    const back = wasLeft.current.has(id) && !due.left.has(id) && !stale.left.has(id)
    if (!entry || entry.result?.saved === false || back) return null
    // an undo put the bead back as it was: the row is live again, with its buttons
    const live = model.byId.get(id)
    const undone =
      entry.result !== null &&
      live !== undefined &&
      entry.action.kind !== 'keep' &&
      (entry.action.kind === 'redate' ? live.due === entry.before.due : live.status === entry.before.status)
    return undone ? null : entry
  }

  const dueCleared = useCleared(ends.due.length)
  const staleCleared = useCleared(ends.ready ? ends.stale.length : -1)
  const dueCount = ends.due.length
  const staleCount = ends.stale.length
  const overdue = ends.due.filter((b) => b.dueState === 'overdue').length
  const soon = dueCount - overdue

  return (
    <div className="loose-view">
      <header className="statement loose-statement">
        <h1>
          {dueCount === 0 && staleCount === 0 ? (
            <span className="all-clear">{ends.ready ? 'No loose ends today.' : 'Looking for loose ends…'}</span>
          ) : (
            <>
              {overdue > 0 && (
                <span className="n w-due">
                  <Roll value={overdue} /> overdue
                </span>
              )}
              {overdue > 0 && soon > 0 && (staleCount > 0 ? ', ' : ' and ')}
              {soon > 0 && (
                <span className="n w-due">
                  <Roll value={soon} /> due this week
                </span>
              )}
              {dueCount > 0 && staleCount > 0 && ' and '}
              {staleCount > 0 && (
                <span className="n w-stale">
                  <Roll value={staleCount} /> stale to look at
                </span>
              )}
              .
            </>
          )}
        </h1>
        <p>
          One click each; a row you settle stays put, dimmed. A re-date, a snooze or a close can be undone from the note at the bottom; a keep cannot, it only stamps the bead kept.
        </p>
        {readOnly && <p className="write-notice refused">{READ_ONLY_WHY}</p>}
      </header>
      <div className={`loose-wall ${dueCount === 0 && due.rows.length === 0 ? 'due-empty' : ''} ${staleCount === 0 && stale.rows.length === 0 && ends.ready ? 'stale-empty' : ''}`}>
        <section className={`lane w-due loose-lane ${dueCount === 0 ? 'quiet-lane' : ''}`} aria-label="Due this week">
          <header className="lane-head">
            <Roll value={dueCount} className="lane-count" />
            <span className="lane-name">
              <h2>{overdue > 0 ? (soon > 0 ? 'Overdue and due this week' : 'Overdue') : 'Due this week'}</h2>
              <p className="takeaway">
                {dueCount
                  ? `${overdue > 0 && soon > 0 ? `${dueWords(ends.due).join(', ')}: overdue first, then by date` : 'by date'}. +1w and +2w count from today`
                  : dueCleared
                    ? 'cleared just now'
                    : 'nothing in the next seven days'}
              </p>
            </span>
          </header>
          <div className="loose-rows">
            {due.rows.length === 0 && <Clear cleared={dueCleared} empty="Nothing is due in the next seven days." />}
            {due.rows.map((bead) => {
              const mark = settled(bead.id)
              const gone = due.left.has(bead.id)
              // a row held after it left the list keeps its old bead; the board has the new date
              const live = model.byId.get(bead.id) ?? bead
              const words = dueRowWords(live.due, mark !== null, now)
              return (
                <LooseRow
                  key={bead.id}
                  bead={bead}
                  model={model}
                  selected={selected === bead.id}
                  onOpen={onOpen}
                  why={words.why}
                  hot={words.hot}
                  settled={mark ? settledText(mark.action) : gone ? 'off the list' : null}
                  failed={done[bead.id]?.result?.saved === false ? done[bead.id]!.result!.message : null}
                >
                  <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'redate', due: '+1w' })} title="due a week from now">
                    +1w
                  </button>
                  <button type="button" className="press mini" disabled={readOnly} onClick={() => void act(bead, { kind: 'redate', due: '+2w' })} title="due two weeks from now">
                    +2w
                  </button>
                  <DatePick label={`new due date for ${bead.title}`} action="Set" draft={`due:${bead.id}`} disabled={readOnly} onPick={(date) => act(bead, { kind: 'redate', due: date })} />
                </LooseRow>
              )
            })}
            {due.rows.length > 0 && dueCount === 0 && <Clear cleared />}
          </div>
        </section>
        <section className={`lane w-stale loose-lane ${staleCount === 0 ? 'quiet-lane' : ''}`} aria-label="Stale today">
          <header className="lane-head">
            <Roll value={staleCount} className="lane-count" />
            <span className="lane-name">
              <h2>Stale, today’s three</h2>
              <p className="takeaway">
                {staleCount || !ends.ready
                  ? `${plural(ends.staleTotal, 'bead')} untouched for 30 days or more. Three a day, so the old pile gets a look without becoming one`
                  : staleCleared
                    ? 'cleared just now; three more tomorrow'
                    : ends.picked > 0
                      ? 'today’s are settled; three more tomorrow'
                      : 'nothing untouched for 30 days'}
              </p>
            </span>
          </header>
          <div className="loose-rows">
            {!ends.ready && <p className="lane-empty quiet">Picking today’s three…</p>}
            {ends.ready && stale.rows.length === 0 && <Clear cleared={staleCleared} empty={ends.picked > 0 ? 'All of today’s are settled.' : 'Nothing has gone stale.'} />}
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
            {stale.rows.length > 0 && staleCount === 0 && <Clear cleared />}
          </div>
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
