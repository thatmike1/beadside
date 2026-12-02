// one bead as a line you can read: its title, the sentence that says where it stands, its home.
// the same row serves the yellow field, a home's list, the feed and search

import type { ReactNode } from 'react'
import { picUrl, type WallBead } from '../api'
import { laneStyle, useBoard } from '../board'
import { ago } from '../format'
import { movedAt, standing, WANT_WORDS, type Want } from '../model'

export function Tape({ children }: { children: ReactNode }) {
  return <span className="tape">{children}</span>
}

export function Row({
  bead,
  want = null,
  say,
  when,
  showHome = true,
  read = false,
}: {
  bead: WallBead
  want?: Want | null
  /** replaces the standing sentence, for a search excerpt */
  say?: ReactNode
  /** replaces "how long ago", for the feed's clock time */
  when?: string
  showHome?: boolean
  /** a reply already opened this visit: it keeps its place, dimmed */
  read?: boolean
}) {
  const { model, lanes, selected, select } = useBoard()
  const home = model.homes.get(model.homeOf.get(bead.id) ?? '')
  const sentence = say ?? standing(bead)
  const closed = bead.status === 'closed'
  return (
    <button
      type="button"
      className={`row${closed ? ' is-closed' : ''}${read ? ' is-read' : ''}`}
      aria-current={selected === bead.id}
      data-bead={bead.id}
      onClick={() => select(bead.id)}
      style={laneStyle(home?.lane ?? bead.lane, lanes)}
    >
      {bead.pic ? <img className="row-pic" src={picUrl(bead.pic)} alt="" loading="lazy" decoding="async" /> : null}
      <span className="row-text">
        <span className="row-head">
          <span className="row-title">{bead.title}</span>
          <span className="row-when" title={movedAt(bead)}>
            {when ?? ago(movedAt(bead))}
          </span>
        </span>
        {sentence ? <span className="row-say">{sentence}</span> : null}
        <span className="row-foot">
          {want ? <Tape>{read ? 'read' : WANT_WORDS[want]}</Tape> : null}
          {closed ? <span className="row-state">closed</span> : null}
          {bead.status === 'deferred' ? <span className="row-state">snoozed</span> : null}
          {showHome && home ? (
            <span className="row-home">
              <i className="lane-dot" />
              {home.epic ? home.title : `${bead.lane ?? 'no lane'}, no home yet`}
            </span>
          ) : null}
        </span>
      </span>
    </button>
  )
}
