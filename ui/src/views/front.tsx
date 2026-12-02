// the front page: what waits on you in three lanes, and beside it either the strands (every
// open bead, one thread per home) or what moved lately. ready to try lives off the wall, behind
// the quiet mark in the masthead
import { useEffect, useState } from 'react'
import type { BeadSummary, WaitKind } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { Moved } from '../components/moved'
import { Strands } from '../components/strands'
import { plural } from '../format'
import { WAIT_COPY, type Model } from '../model'

interface Nav {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
}

type Side = 'strands' | 'moved'
const SIDE_KEY = 'beadside.e.side'

export function Front(props: Nav) {
  const { model } = props
  const decide = [...model.wall.decide, ...model.wall.ask, ...model.wall.quick].sort((a, b) =>
    (b.waitAt ?? '').localeCompare(a.waitAt ?? ''),
  )
  const { reply, talk } = model.wall
  const [side, setSide] = useState<Side>(() => (localStorage.getItem(SIDE_KEY) === 'moved' ? 'moved' : 'strands'))
  useEffect(() => {
    localStorage.setItem(SIDE_KEY, side)
  }, [side])

  return (
    <div className="front">
      <Statement model={model} />
      <div className="front-grid">
        <div className="wall">
          <Lane kind="decide" beads={decide} {...props} />
          <Lane kind="reply" beads={reply} {...props} />
          <Lane kind="talk" beads={talk} {...props} />
        </div>
        <section className="side" aria-label={side === 'strands' ? 'Strands' : 'What moved'}>
          <div className="side-head">
            <div className="toggle" role="tablist" aria-label="What the column shows">
              <button type="button" role="tab" aria-selected={side === 'strands'} className="press" onClick={() => setSide('strands')}>
                Strands
              </button>
              <button type="button" role="tab" aria-selected={side === 'moved'} className="press" onClick={() => setSide('moved')}>
                What moved <span className="toggle-count">{model.feed.length}</span>
              </button>
            </div>
            <p className="takeaway">
              {side === 'strands'
                ? 'Everything open, one thread per home. Left of the knot is yours.'
                : 'The newest word on each bead an agent touched this week'}
            </p>
          </div>
          {side === 'strands' ? <Strands {...props} /> : <Moved {...props} />}
        </section>
      </div>
    </div>
  )
}

function Statement({ model }: { model: Model }) {
  const calls = model.wall.decide.length + model.wall.ask.length + model.wall.quick.length
  const replies = model.wall.reply.length
  const talks = model.wall.talk.length
  const parts: React.ReactNode[] = []
  if (calls) parts.push(<span key="c" className="n w-decide">{plural(calls, 'call')}</span>)
  if (replies) parts.push(<span key="r" className="n w-reply">{plural(replies, 'reply', 'replies')}</span>)
  return (
    <header className="statement">
      <h1>
        {parts.length === 0 ? (
          'Nothing waits on you right now.'
        ) : (
          <>
            {join(parts)} {calls + replies === 1 ? 'waits' : 'wait'} on you.
          </>
        )}
      </h1>
      <p>
        {talks > 0 ? `${plural(talks, 'thing')} ${talks === 1 ? 'wants' : 'want'} a talk first. ` : ''}
        {model.openCount} open in all, {model.feed.length} moved this week.
      </p>
      {model.pinned.length > 0 && <Pinned beads={model.pinned} />}
    </header>
  )
}

function Pinned({ beads }: { beads: BeadSummary[] }) {
  return (
    <p className="pinned">
      Pinned:{' '}
      {beads.map((b, i) => (
        <span key={b.id}>
          {i > 0 ? ', ' : ''}
          {b.title.split(/[:(]/)[0]}
        </span>
      ))}
    </p>
  )
}

function join(parts: React.ReactNode[]): React.ReactNode[] {
  return parts.flatMap((part, index) => {
    if (index === 0) return [part]
    return [index === parts.length - 1 ? ' and ' : ', ', part]
  })
}

const LANE_LIMIT = 5

function Lane({ kind, beads, model, selected, onOpen }: Nav & { kind: WaitKind; beads: BeadSummary[] }) {
  const [all, setAll] = useState(false)
  const copy = WAIT_COPY[kind]
  const shown = all ? beads : beads.slice(0, LANE_LIMIT)
  return (
    <section className={`lane w-${kind} ${beads.length === 0 ? 'empty' : ''}`}>
      <header className="lane-head">
        <span className="lane-count">{beads.length}</span>
        <span>
          <h2>{copy.title}</h2>
          <p className="takeaway">{beads.length ? copy.note : 'nothing here'}</p>
        </span>
      </header>
      <div className="lane-rows">
        {shown.map((bead) => (
          <BeadRow
            key={bead.id}
            bead={bead}
            model={model}
            selected={selected === bead.id}
            onOpen={onOpen}
            size="compact"
            tape={bead.wait === 'quick' ? 'quick job' : bead.wait === 'ask' ? 'answer' : null}
          />
        ))}
      </div>
      {beads.length > LANE_LIMIT && (
        <button type="button" className="press lane-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${beads.length}`}
        </button>
      )}
    </section>
  )
}
