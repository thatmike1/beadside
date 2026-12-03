// one bead as a row: title, its live state in one or two lines, where it lives, a picture if it has one
import type { ReactNode } from 'react'
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { ago } from '../format'
import { HomeIcon } from '../home-mark'
import type { Model } from '../model'

const STATUS_WORD: Partial<Record<BeadSummary['status'], string>> = {
  in_progress: 'in progress',
  blocked: 'blocked',
  deferred: 'snoozed',
  pinned: 'pinned',
  closed: 'done',
}

export function stateText(bead: BeadSummary): string {
  if (bead.question) return bead.question
  return bead.latest?.headline || bead.lead || ''
}

export function BeadRow({
  bead,
  model,
  selected,
  onOpen,
  showHome = true,
  body,
  titleText,
  tape,
  size = 'normal',
  id,
  active = false,
}: {
  bead: BeadSummary
  model: Model
  selected: boolean
  onOpen: (id: string) => void
  showHome?: boolean
  /** replaces the state line, for search excerpts */
  body?: ReactNode
  /** the title as shown, for search with its matched words marked */
  titleText?: ReactNode
  tape?: string | null
  size?: 'normal' | 'compact'
  id?: string
  /** highlighted from the keyboard, as in search results */
  active?: boolean
}) {
  const home = showHome ? model.homeOf(bead.id) : null
  const mark = model.markOf(bead.id)
  const state = stateText(bead)
  const status = STATUS_WORD[bead.status]
  const picture = bead.pictures[0]
  return (
    <button
      type="button"
      id={id}
      className={`row ${size} ${selected ? 'selected' : ''} ${active ? 'active' : ''} ${bead.status === 'closed' ? 'is-closed' : ''}`}
      onClick={() => onOpen(bead.id)}
      aria-current={selected || undefined}
    >
      <span className="row-text">
        <span className="row-title">
          {tape && <span className={`tape ${bead.wait ? `w-${bead.wait}` : ''}`}>{tape}</span>}
          {titleText ?? bead.title}
        </span>
        {body ?? (state && <span className="row-state">{state}</span>)}
        <span className="row-meta">
          {home && (
            <span className="row-home" style={{ color: mark.color }}>
              <HomeIcon mark={mark} size="small" />
              {home.title}
            </span>
          )}
          {status && <span className={`row-status s-${bead.status}`}>{status}</span>}
          {bead.latest && !body && (
            <span>
              {bead.latest.name} {ago(bead.latest.at)}
            </span>
          )}
          {!bead.latest && !body && <span>filed {ago(bead.created)}</span>}
          {bead.unreadNote && <span className="row-note">your note, unread</span>}
        </span>
      </span>
      {picture && (
        <span className="row-picture">
          <img src={pictureUrl(picture.key, 240)} alt="" loading="lazy" />
          {bead.pictureTotal > 1 && <span className="row-picture-count">{bead.pictureTotal}</span>}
        </span>
      )}
    </button>
  )
}
