// one bead in a maximized lane: room for all of it. the question in full when it is an ask, the
// latest word in full, its first sentence when nobody has written yet, and up to three pictures
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { ago, plural } from '../format'
import { HomeIcon } from '../home-mark'
import type { Model } from '../model'

const STATUS_WORD: Partial<Record<BeadSummary['status'], string>> = {
  in_progress: 'in progress',
  blocked: 'blocked',
  deferred: 'snoozed',
  pinned: 'pinned',
}

const TAPE: Partial<Record<NonNullable<BeadSummary['wait']>, string>> = {
  ask: 'answer',
  quick: 'quick job',
}

export function LaneCard({
  bead,
  model,
  selected,
  onOpen,
  id,
}: {
  bead: BeadSummary
  model: Model
  selected: boolean
  onOpen: (id: string) => void
  id?: string
}) {
  const home = model.homeOf(bead.id)
  const mark = model.markOf(bead.id)
  const status = STATUS_WORD[bead.status]
  const tape = bead.wait ? TAPE[bead.wait] : undefined
  const pictures = bead.pictures.slice(0, 3)
  const extra = bead.pictureTotal - pictures.length
  const latest = bead.latest
  // the description's first sentence earns a place when no comment has said anything yet
  const lead = !latest && bead.lead && bead.lead !== bead.question ? bead.lead : null
  return (
    <button
      type="button"
      id={id}
      className={`lane-card ${selected ? 'selected' : ''} ${pictures.length ? 'has-pictures' : ''}`}
      onClick={() => onOpen(bead.id)}
      aria-current={selected || undefined}
    >
      <span className="card-where">
        {tape && <span className={`tape w-${bead.wait}`}>{tape}</span>}
        <span className="card-home" style={{ color: mark.color }}>
          <HomeIcon mark={mark} size="small" />
          {home?.title ?? 'No home yet'}
        </span>
        {status && <span className={`row-status s-${bead.status}`}>{status}</span>}
        {bead.unreadNote && <span className="row-note">your note, unread</span>}
      </span>
      <span className="card-title">{bead.title}</span>
      {bead.question && (
        <span className="card-ask">
          <span className="card-label">It asks</span>
          {bead.question}
        </span>
      )}
      {latest && (latest.headline || !bead.question) && (
        <span className="card-latest">
          <span className="card-label">
            {latest.name}, {ago(latest.at)}
          </span>
          {latest.headline}
        </span>
      )}
      {lead && <span className="card-latest card-lead">{lead}</span>}
      {!latest && <span className="card-label card-filed">filed {ago(bead.created)}</span>}
      {pictures.length > 0 && (
        <span className={`card-pictures n${pictures.length}`}>
          {pictures.map((picture, index) => (
            <span key={picture.key} className="card-picture">
              <img src={pictureUrl(picture.key, 480)} alt={picture.name} loading="lazy" />
              {index === pictures.length - 1 && extra > 0 && <span className="card-more">+{extra}</span>}
            </span>
          ))}
        </span>
      )}
      {bead.openChildren > 0 && <span className="card-label card-children">{plural(bead.openChildren, 'open child', 'open children')}</span>}
    </button>
  )
}
