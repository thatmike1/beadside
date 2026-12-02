// what moved: the newest word on each bead an agent touched this week, by day. the headline is
// the entry; the bead's title and home sit under it; done, your call and ready to try are tags
import { useState } from 'react'
import type { BeadSummary } from '../board-types'
import { clockOrAgo, dayHeading } from '../format'
import type { Model } from '../model'
import { Entry } from './entry'

const PAGE = 30

export function Moved({
  model,
  selected,
  onOpen,
  wide = false,
}: {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  /** maximized: each day's entries in as many columns as the width holds, and more of them */
  wide?: boolean
}) {
  const [limit, setLimit] = useState(wide ? PAGE * 4 : PAGE)
  const items = model.feed.slice(0, limit)
  const days: { label: string; beads: BeadSummary[]; done: number }[] = []
  for (const bead of items) {
    const label = dayHeading(bead.latest!.at)
    const last = days.at(-1)
    const day = last && last.label === label ? last : (days.push({ label, beads: [], done: 0 }), days.at(-1)!)
    day.beads.push(bead)
    if (bead.status === 'closed') day.done++
  }
  if (!items.length) return <p className="quiet empty-note">Nothing moved this week.</p>
  return (
    <div className={`moved ${wide ? 'wide' : ''}`}>
      {days.map((day) => (
        <section key={day.label} className="moved-day">
          <h3 className="day-head">
            {day.label}
            <span className="day-count">
              {day.beads.length} moved{day.done ? `, ${day.done} done` : ''}
            </span>
          </h3>
          {day.beads.map((bead) => (
            <Entry
              key={bead.id}
              bead={bead}
              model={model}
              selected={selected === bead.id}
              onOpen={onOpen}
              main={bead.latest!.headline || bead.title}
              sub={bead.title}
              when={
                <>
                  {clockOrAgo(bead.latest!.at)}
                  <span className="entry-who">{bead.latest!.name}</span>
                </>
              }
              tag={<Tag bead={bead} />}
            />
          ))}
        </section>
      ))}
      {model.feed.length > limit && (
        <button type="button" className="press more" onClick={() => setLimit(limit + PAGE)}>
          Show older
        </button>
      )}
    </div>
  )
}

function Tag({ bead }: { bead: BeadSummary }) {
  if (bead.status === 'closed') return <span className="tag t-done">done</span>
  if (bead.wait === 'decide' || bead.wait === 'ask') return <span className="tag t-decide">your call</span>
  if (bead.wait === 'reply') return <span className="tag t-reply">reply</span>
  if (bead.wait === 'try') return <span className="tag t-try">ready to try</span>
  if (bead.wait === 'talk') return <span className="tag t-talk">talk</span>
  if (bead.status === 'in_progress') return <span className="tag t-moving">in progress</span>
  return null
}
