// the whole open backlog as strands: one thread per home, one bead per bead. beads on the left
// of a thread, filled, are his move; rings are open work; small dots are thoughts and snoozed
// beads. a bead with a picture wears it.

import { useState, type CSSProperties } from 'react'
import { picUrl } from '../api'
import { laneStyle, useBoard } from '../board'
import { ago, count, statusWords } from '../format'
import { movedAt, standing, WANT_WORDS, type Home, type Lane, type Member } from '../model'

interface Tip {
  member: Member
  x: number
  y: number
  below: boolean
}

function Bead({ member, onTip }: { member: Member; onTip(tip: Tip | null): void }) {
  const { selected, select } = useBoard()
  const { bead, want, weight } = member
  const tip = (target: HTMLElement) => {
    const box = target.getBoundingClientRect()
    onTip({ member, x: box.left + box.width / 2, y: box.top < 260 ? box.bottom : box.top, below: box.top < 260 })
  }
  const pictured = bead.pic && weight !== 'quiet'
  return (
    <button
      type="button"
      className={`bead is-${weight}${want === 'answer' ? ' is-answer' : ''}${pictured ? ' has-pic' : ''}`}
      aria-label={`${bead.title}${want ? `, ${WANT_WORDS[want]}` : ''}`}
      aria-current={selected === bead.id}
      onClick={() => select(bead.id)}
      onMouseEnter={(event) => tip(event.currentTarget)}
      onMouseLeave={() => onTip(null)}
      onFocus={(event) => tip(event.currentTarget)}
      onBlur={() => onTip(null)}
    >
      <i style={pictured ? ({ backgroundImage: `url("${picUrl(bead.pic!)}")` } as CSSProperties) : undefined} />
    </button>
  )
}

function Strand({ home, onTip }: { home: Home; onTip(tip: Tip | null): void }) {
  const { view, show, selected, model } = useBoard()
  const yours = home.members.filter((member) => member.want)
  const rest = home.members.filter((member) => !member.want)
  const open = view.kind === 'home' && view.id === home.id
  const holds = selected !== null && model.homeOf.get(selected) === home.id
  return (
    <div className={`strand${open ? ' is-open' : ''}${holds ? ' holds-selected' : ''}`}>
      <button type="button" className="strand-name" title={home.title} onClick={() => show({ kind: 'home', id: home.id })} aria-pressed={open}>
        <span>{home.title}</span>
        <b>{home.members.filter((member) => member.bead.type !== 'epic').length}</b>
      </button>
      <div className="thread">
        {yours.length ? (
          <span className="thread-yours">
            {yours.map((member) => (
              <Bead key={member.bead.id} member={member} onTip={onTip} />
            ))}
          </span>
        ) : null}
        {rest.map((member) => (
          <Bead key={member.bead.id} member={member} onTip={onTip} />
        ))}
      </div>
    </div>
  )
}

function LaneBlock({ lane, onTip }: { lane: Lane; onTip(tip: Tip | null): void }) {
  const { lanes } = useBoard()
  return (
    <section className="lane" style={laneStyle(lane.label, lanes)}>
      <header className="lane-head">
        <h2>{lane.label ?? 'no lane'}</h2>
        <span className="lane-note">{lane.note ?? 'no money-proximity label yet'}</span>
        <span className="lane-count">
          {lane.yours ? <em>{lane.yours} yours</em> : null}
          <b>{lane.count}</b>
        </span>
      </header>
      {lane.homes.map((home) => (
        <Strand key={home.id} home={home} onTip={onTip} />
      ))}
    </section>
  )
}

export function Strands() {
  const { model, lanes } = useBoard()
  const [tip, setTip] = useState<Tip | null>(null)
  const homes = model.lanes.reduce((n, lane) => n + lane.homes.length, 0)
  const yours = Object.values(model.yours).reduce((n, list) => n + list.length, 0)
  return (
    <div className="strands">
      <header className="zone-head">
        <h1>
          {count(model.open, 'open bead')} on {count(homes, 'strand')}.
        </h1>
        <p>
          {yours ? `${yours} of them are your move. ` : 'None of them is your move. '}A strand is a home; click its name for the list, a bead for
          the bead.
        </p>
        <ul className="legend" aria-label="How beads are drawn">
          <li>
            <span className="bead is-yours is-answer"><i /></span> wants an answer
          </li>
          <li>
            <span className="bead is-yours"><i /></span> yours to try, talk or read
          </li>
          <li>
            <span className="bead is-moving"><i /></span> in motion
          </li>
          <li>
            <span className="bead is-open"><i /></span> open
          </li>
          <li>
            <span className="bead is-quiet"><i /></span> a thought, or snoozed
          </li>
        </ul>
      </header>
      {model.lanes.map((lane) => (
        <LaneBlock key={lane.label ?? ''} lane={lane} onTip={setTip} />
      ))}
      {tip ? (
        <div
          className={`tip${tip.below ? ' is-below' : ''}`}
          role="tooltip"
          style={{ left: tip.x, top: tip.y, ...laneStyle(tip.member.bead.lane, lanes) }}
        >
          {tip.member.bead.pic ? <img src={picUrl(tip.member.bead.pic)} alt="" /> : null}
          <b>{tip.member.bead.title}</b>
          {standing(tip.member.bead) ? <span>{standing(tip.member.bead)}</span> : null}
          <small>
            {tip.member.want ? WANT_WORDS[tip.member.want] : tip.member.bead.thought ? 'a thought' : statusWords(tip.member.bead.status)}, moved{' '}
            {ago(movedAt(tip.member.bead))} ago
          </small>
        </div>
      ) : null}
    </div>
  )
}
