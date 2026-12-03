// beside the statement: everything that waits on you as one tile each, piled by how long it has
// waited, today on the right: days for this week, weeks before it. the colours are the statement's own (calls, replies, talks),
// so the headline is the legend. hover a tile for the bead, click it to read
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { NO_HOME, type Model } from '../model'
import { COLUMN_LABELS, waitColumns, waitingOf, waitTakeaway, waitWords, type Waiting, type WaitKind } from '../wait-span'
import { StrandTip, type Tip } from './strands'

/** rows of tiles a column grows to before the rest fold into a count above it, so the chart
 * stays as tall as the statement beside it */
const ROWS = 4
const WEEKS = COLUMN_LABELS.findIndex((label) => label.endsWith('d'))

/** the tiles rise in once per page load; coming back to the front page they are simply there */
let entered = false

const KIND_WORDS: Record<WaitKind, string> = { call: 'wants your call', reply: 'an agent answered your note', talk: 'wants a talk first' }

export function WaitChart({ model, onOpen }: { model: Model; onOpen: (id: string) => void }) {
  const [tip, setTip] = useState<Tip | null>(null)
  // one tab stop for the whole chart, arrows inside it: the lanes carry the same beads, so the
  // tiles never stand between the keyboard and the lanes
  const [focusId, setFocusId] = useState<string | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const perRow = usePerRow(plot)
  const [settled] = useState(entered)
  useEffect(() => {
    entered = true
  }, [])
  const most = perRow * ROWS
  const now = Date.now()
  const waiting = waitingOf(model)
  if (!waiting.length) return null
  const columns = waitColumns(waiting, now)
  const tiles = columns.flatMap((column) => (column.length > most ? column.slice(0, most) : column))
  const stop = tiles.some((item) => item.bead.id === focusId) ? focusId : (tiles.at(-1)?.bead.id ?? null)
  const onKey = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
    const at = tiles.findIndex((item) => item.bead.id === stop)
    let next: number | null = null
    if (step !== undefined) next = Math.max(0, Math.min(tiles.length - 1, at + step))
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = tiles.length - 1
    if (next === null) return
    event.preventDefault()
    const id = tiles[next]!.bead.id
    setFocusId(id)
    plot.current?.querySelector<HTMLElement>(`[data-tile="${CSS.escape(id)}"]`)?.focus()
  }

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
      since: waitWords(item.bead, now),
    })
  }

  return (
    <figure className={`wait-chart ${settled ? 'settled' : ''}`}>
      <figcaption>
        <b>How long it has waited</b>
        <span className="wait-takeaway">{waitTakeaway(waiting, now)}</span>
      </figcaption>
      <div ref={plot} className="wait-plot" role="group" aria-label="Everything that waits, oldest left; arrow keys move between them" onMouseLeave={() => setTip(null)} onKeyDown={onKey}>
        {columns.map((column, c) => {
          const shown = column.length > most ? column.slice(0, most) : column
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
                  data-tile={item.bead.id}
                  tabIndex={item.bead.id === stop ? 0 : -1}
                  style={{ ['--c' as string]: c, ['--j' as string]: j }}
                  aria-label={`${item.bead.title}, ${KIND_WORDS[item.kind]}, ${waitWords(item.bead, now)}`}
                  onClick={() => onOpen(item.bead.id)}
                  onMouseEnter={(e) => show(e.currentTarget, item)}
                  onMouseLeave={() => setTip(null)}
                  onFocus={(e) => {
                    setFocusId(item.bead.id)
                    show(e.currentTarget, item)
                  }}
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


/** how many tiles fit across one column, read from the rendered column and tile size */
function usePerRow(ref: RefObject<HTMLDivElement | null>): number {
  const [perRow, setPerRow] = useState(3)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const column = el.querySelector<HTMLElement>('.wait-col:not(.today):not(.days)')
      if (!column) return
      const tile = el.querySelector<HTMLElement>('.wait-tile')?.offsetWidth || 12
      const gap = parseFloat(getComputedStyle(column).columnGap) || 4
      setPerRow(Math.max(1, Math.floor((column.clientWidth + gap) / (tile + gap))))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return perRow
}
