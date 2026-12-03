// beside the statement: everything that waits on you as one tile each, piled by how long it has
// waited, today on the right: days for this week, weeks before it. the colours are the statement's own (calls, replies, talks),
// so the headline is the legend. hover a tile for the bead, click it to read
import { useState } from 'react'
import type { BeadSummary } from '../board-types'
import { NO_HOME, type Model } from '../model'
import { COLUMN_LABELS, waitColumns, waitTakeaway, type Waiting, type WaitKind } from '../wait-span'
import { StrandTip, type Tip } from './strands'

/** tiles a column shows before the rest fold into a count on top */
const MOST = 24
const WEEKS = COLUMN_LABELS.findIndex((label) => label.endsWith('d'))

const KIND_WORDS: Record<WaitKind, string> = { call: 'wants your call', reply: 'an agent answered your note', talk: 'wants a talk first' }

export function waitingOf(model: Model): Waiting[] {
  const as = (kind: WaitKind) => (bead: BeadSummary) => ({ bead, kind })
  return [
    ...[...model.wall.decide, ...model.wall.ask, ...model.wall.quick].map(as('call')),
    ...model.wall.reply.map(as('reply')),
    ...model.wall.talk.map(as('talk')),
  ]
}

export function WaitChart({ model, onOpen }: { model: Model; onOpen: (id: string) => void }) {
  const [tip, setTip] = useState<Tip | null>(null)
  const now = Date.now()
  const waiting = waitingOf(model)
  if (!waiting.length) return null
  const columns = waitColumns(waiting, now)

  const show = (target: HTMLElement, item: Waiting) => {
    const box = target.getBoundingClientRect()
    const home = model.homeOf(item.bead.id)
    const below = box.top < 300
    setTip({
      member: { bead: item.bead, kind: item.kind },
      mark: model.markOf(item.bead.id),
      home: home && home.id !== NO_HOME ? home.title : 'No home yet',
      x: box.left + box.width / 2,
      y: below ? box.bottom : box.top,
      below,
    })
  }

  return (
    <figure className="wait-chart">
      <figcaption>
        <b>How long it has waited</b>
        <span className="wait-takeaway">{waitTakeaway(waiting, now)}</span>
      </figcaption>
      <div className="wait-plot" onMouseLeave={() => setTip(null)}>
        {columns.map((column, c) => {
          const shown = column.length > MOST ? column.slice(0, MOST - 1) : column
          const more = column.length - shown.length
          const label = COLUMN_LABELS[c]!
          return (
            <div
              key={c}
              className={`wait-col ${label === 'today' ? 'today' : ''} ${c === WEEKS ? 'days' : ''}`}
              role="group"
              aria-label={`${label === 'today' ? 'Today' : label.endsWith('w+') ? `${parseInt(label)} weeks or more` : label.endsWith('w') ? `${parseInt(label)} weeks ago` : label === '1d' ? 'Yesterday' : `${parseInt(label)} days ago`}: ${column.length}`}
            >
              {shown.map((item, j) => (
                <button
                  key={item.bead.id}
                  type="button"
                  className={`wait-tile k-${item.kind}`}
                  style={{ ['--c' as string]: c, ['--j' as string]: j }}
                  aria-label={`${item.bead.title}, ${KIND_WORDS[item.kind]}`}
                  onClick={() => onOpen(item.bead.id)}
                  onMouseEnter={(e) => show(e.currentTarget, item)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(e) => show(e.currentTarget, item)}
                  onBlur={() => setTip(null)}
                />
              ))}
              {more > 0 && <span className="wait-more">+{more}</span>}
            </div>
          )
        })}
      </div>
      <div className="wait-axis" aria-hidden="true">
        {COLUMN_LABELS.map((label, c) => (
          <span key={label} className={`${label === 'today' ? 'today' : ''} ${c === WEEKS ? 'days' : ''}`}>
            {label}
          </span>
        ))}
      </div>
      {tip && <StrandTip tip={tip} />}
    </figure>
  )
}

