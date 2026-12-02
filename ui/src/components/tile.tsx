// one bead on the wall: its latest word is the headline, the title is the small print

import type { CSSProperties, ReactNode } from 'react'
import { thumb, type Dispatch } from '../api'
import { YOURS_WHY, when } from '../model'
import { beadHref } from '../route'

export function LaneMark({ d }: { d: Dispatch }) {
  if (!d.lane) return null
  return (
    <span className="lane-mark" style={{ '--lane': d.lane.color } as CSSProperties} title={d.lane.label}>
      {d.lane.glyph}
    </span>
  )
}

function why(d: Dispatch): string | null {
  const kind = d.yours?.kind
  if (!kind) return null
  if (kind === 'reply') return `${d.reply?.name ?? 'an agent'} answered your note`
  if (kind === 'due' && d.due_at) return `due ${when(d.due_at)}`
  return YOURS_WHY[kind]
}

export function Tile({
  d,
  size = 'normal',
  fresh,
  showHome = true,
  extra,
  dim,
}: {
  d: Dispatch
  size?: 'big' | 'normal'
  fresh?: boolean
  showHome?: boolean
  extra?: ReactNode
  dim?: boolean
}) {
  const reason = why(d)
  const closed = d.status === 'closed'
  const cls = [
    'tile',
    `tile--${size}`,
    d.picture ? 'tile--pic' : '',
    d.yours && ['reply', 'decide', 'due'].includes(d.yours.kind) && !closed ? 'tile--yours' : '',
    closed ? 'tile--closed' : '',
    dim ? 'tile--dim' : '',
  ]
    .filter(Boolean)
    .join(' ')
  return (
    <a className={cls} href={beadHref(d.id)} data-id={d.id}>
      {d.picture && (
        <span className="tile-pic">
          <img src={thumb(d.picture.src, 960)} alt="" loading="lazy" />
          {d.pictures > 1 && <span className="tile-pic-count">{d.pictures} pictures</span>}
        </span>
      )}
      <span className="tile-kick">
        <LaneMark d={d} />
        {showHome && <span className="tile-home">{d.home?.title ?? (d.type === 'epic' ? 'home' : 'no home')}</span>}
        {reason && <span className="tile-why">{reason}</span>}
        {closed && <span className="tile-done">done</span>}
        {d.status === 'deferred' && <span className="tile-state">snoozed</span>}
        {d.status === 'blocked' && <span className="tile-state">blocked</span>}
        {fresh && <span className="tile-new" title="moved since you last looked" />}
      </span>
      <span className="tile-word">{d.word.text}</span>
      <span className="tile-meta">
        <span className="tile-by">
          {d.word.source === 'comment' ? `${d.word.by?.self ? 'you' : (d.word.by?.name ?? 'unknown')}, ${when(d.word.at)}` : 'no update yet'}
        </span>
        <span className="tile-title">{d.title}</span>
      </span>
      {extra}
    </a>
  )
}
