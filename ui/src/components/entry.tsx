// one entry in a feed (what moved, thoughts): the sentence that matters as the main line, then
// where it lives and when as quieter text, the home's icon as the scan mark down the left.
// entries are separated by rules, not cards, and read as separate items without hover
import type { ReactNode } from 'react'
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { HomeIcon, type HomeMark } from '../home-mark'
import type { Model } from '../model'

export function Entry({
  bead,
  model,
  selected,
  onOpen,
  main,
  sub,
  when,
  tag,
  mark: markOverride,
  place,
}: {
  bead: BeadSummary
  model: Model
  selected: boolean
  onOpen: (id: string) => void
  main: ReactNode
  /** after the home's name on the second line */
  sub?: ReactNode
  when: ReactNode
  tag?: ReactNode
  /** replaces the home's icon and colour */
  mark?: HomeMark
  /** replaces the home's name on the second line */
  place?: ReactNode
}) {
  const home = model.homeOf(bead.id)
  const mark = markOverride ?? model.markOf(bead.id)
  const picture = bead.pictures[0]
  return (
    <button
      type="button"
      className={`entry ${selected ? 'selected' : ''} ${bead.status === 'closed' ? 'is-closed' : ''}`}
      onClick={() => onOpen(bead.id)}
      aria-current={selected || undefined}
    >
      <HomeIcon mark={mark} title={home?.title ?? 'no home yet'} />
      <span className="entry-text">
        <span className="entry-main">{main}</span>
        <span className="entry-sub">
          <span className="entry-home" style={{ color: mark.color }}>
            {place ?? home?.title ?? 'No home yet'}
          </span>
          {sub && <span className="entry-rest">{sub}</span>}
        </span>
      </span>
      <span className="entry-side">
        <span className="entry-when">{when}</span>
        {tag}
      </span>
      {picture && <img className="entry-picture" src={pictureUrl(picture.key, 240)} alt="" loading="lazy" />}
    </button>
  )
}
