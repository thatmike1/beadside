// the front page: what waits on you, what moved, and every home in its lane
import { useState } from 'react'
import { pictureUrl } from '../api'
import type { BeadSummary, WaitKind } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { ago, dayHeading, plural } from '../format'
import { WAIT_COPY, type Home, type Model } from '../model'

interface Nav {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
}

export function Front(props: Nav) {
  const { model } = props
  const decide = [...model.wall.decide, ...model.wall.ask]
  const { reply, quick, try: tries, talk } = model.wall
  return (
    <div className="front">
      <Statement model={model} />
      <div className="front-grid">
        <div className="wall">
          <Lane kind="decide" beads={decide} {...props} />
          <Lane kind="reply" beads={reply} {...props} />
          {quick.length > 0 && <Lane kind="quick" beads={quick} {...props} />}
          <Lane kind="try" beads={tries} quiet {...props} />
          <Lane kind="talk" beads={talk} quiet {...props} />
        </div>
        <Feed {...props} />
        <Homes {...props} />
      </div>
    </div>
  )
}

function Statement({ model }: { model: Model }) {
  const calls = model.wall.decide.length + model.wall.ask.length
  const replies = model.wall.reply.length
  const quick = model.wall.quick.length
  const tries = model.wall.try.length
  const talks = model.wall.talk.length
  const parts: React.ReactNode[] = []
  if (calls) parts.push(<span key="c" className="n w-decide">{plural(calls, 'call')}</span>)
  if (replies) parts.push(<span key="r" className="n w-reply">{plural(replies, 'reply', 'replies')}</span>)
  if (quick) parts.push(<span key="q" className="n w-quick">{plural(quick, 'quick job')}</span>)
  return (
    <header className="statement">
      <h1>
        {parts.length === 0 ? (
          'Nothing waits on you right now.'
        ) : (
          <>
            {join(parts)} {calls + replies + quick === 1 ? 'waits' : 'wait'} on you.
          </>
        )}
      </h1>
      <p>
        When you have a minute, {plural(tries, 'thing')} {tries === 1 ? 'is' : 'are'} ready to try and {talks}{' '}
        {talks === 1 ? 'wants' : 'want'} a talk first. {model.openCount} open in all, {model.feed.length} moved in the last few days.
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

const LANE_LIMIT = 7

function Lane({ kind, beads, quiet, model, selected, onOpen }: Nav & { kind: WaitKind; beads: BeadSummary[]; quiet?: boolean }) {
  const [all, setAll] = useState(false)
  const copy = WAIT_COPY[kind]
  const shown = all ? beads : beads.slice(0, LANE_LIMIT)
  return (
    <section className={`lane w-${kind} ${quiet ? 'quiet-lane' : ''} ${beads.length === 0 ? 'empty' : ''}`}>
      <header className="lane-head">
        <span className="lane-count">{beads.length}</span>
        <span>
          <h2>{copy.title}</h2>
          <p className="takeaway">{beads.length ? copy.note : 'nothing here'}</p>
        </span>
      </header>
      <div className="lane-rows">
        {shown.map((bead) => (
          <BeadRow key={bead.id} bead={bead} model={model} selected={selected === bead.id} onOpen={onOpen} size="compact" />
        ))}
      </div>
      {beads.length > LANE_LIMIT && (
        <button type="button" className="lane-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${beads.length}`}
        </button>
      )}
    </section>
  )
}

function Feed({ model, selected, onOpen }: Nav) {
  const [limit, setLimit] = useState(18)
  const items = model.feed.slice(0, limit)
  let lastDay = ''
  return (
    <section className="feed">
      <header className="section-head">
        <h2>Moved lately</h2>
        <p className="takeaway">The newest update on each bead an agent touched, in its own words</p>
      </header>
      <ol className="feed-list">
        {items.map((bead) => {
          const day = dayHeading(bead.latest!.at)
          const heading = day !== lastDay ? day : null
          lastDay = day
          const home = model.homeOf(bead.id)
          const lane = model.laneOf(home?.lane ?? bead.lane)
          const picture = bead.pictures[0]
          return (
            <li key={bead.id}>
              {heading && <h3 className="feed-day">{heading}</h3>}
              <button
                type="button"
                className={`feed-item ${selected === bead.id ? 'selected' : ''} ${bead.status === 'closed' ? 'is-closed' : ''}`}
                onClick={() => onOpen(bead.id)}
              >
                <span className="feed-text">
                  <span className="feed-headline">{bead.latest!.headline}</span>
                  <span className="feed-meta">
                    <span className="feed-title">{bead.title}</span>
                    <span>
                      {home && (
                        <span style={lane ? { color: `var(--lane-${lane.label})` } : undefined}>{home.title} </span>
                      )}
                      {bead.latest!.name}, {ago(bead.latest!.at)}
                      {bead.status === 'closed' ? ', now done' : ''}
                    </span>
                  </span>
                </span>
                {picture && <img className="feed-picture" src={pictureUrl(picture.key, 240)} alt="" loading="lazy" />}
              </button>
            </li>
          )
        })}
      </ol>
      {model.feed.length > limit && (
        <button type="button" className="lane-more" onClick={() => setLimit(limit + 20)}>
          Show older
        </button>
      )}
    </section>
  )
}

function Homes({ model, onHome }: Nav) {
  const columns: { key: string | null; title: string; note: string; homes: Home[] }[] = model.lanes.map((lane) => ({
    key: lane.label,
    title: lane.label,
    note: lane.note,
    homes: model.homesByLane.get(lane.label) ?? [],
  }))
  const elsewhere = [...(model.homesByLane.get(null) ?? [])]
  if (model.noHome.open.length) elsewhere.push(model.noHome)
  return (
    <section className="homes">
      <header className="section-head">
        <h2>Homes</h2>
        <p className="takeaway">Every open bead lives under one of these, sorted by what moved last</p>
      </header>
      <div className="home-columns">
        {columns.map((column) => (
          <div key={column.key} className="home-column" style={{ ['--lane' as string]: `var(--lane-${column.key})` }}>
            <h3>
              {column.title}
              <span className="takeaway">{column.note}</span>
            </h3>
            {column.homes.map((home) => (
              <HomeEntry key={home.id} home={home} onHome={onHome} />
            ))}
          </div>
        ))}
        {elsewhere.length > 0 && (
          <div className="home-column">
            <h3>
              elsewhere<span className="takeaway">no money lane, or no home</span>
            </h3>
            {elsewhere.map((home) => (
              <HomeEntry key={home.id} home={home} onHome={onHome} />
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function HomeEntry({ home, onHome }: { home: Home; onHome: (id: string) => void }) {
  const latest = home.latest
  return (
    <button type="button" className="home-entry" onClick={() => onHome(home.id)}>
      <span className="home-line">
        <span className="home-name">{home.title}</span>
        <span className="home-count">{home.open.length}</span>
      </span>
      {latest?.latest && (
        <span className="home-latest">
          {latest.latest.headline} <span className="quiet">{ago(latest.latest.at)}</span>
        </span>
      )}
      {(home.waiting > 0 || home.withPictures.length > 0) && (
        <span className="home-extra">
          {home.waiting > 0 && <span className="home-waiting">{home.waiting} want you</span>}
          {home.withPictures.slice(0, 4).map((bead) => (
            <img key={bead.id} src={pictureUrl(bead.pictures[0]!.key, 240)} alt="" loading="lazy" />
          ))}
        </span>
      )}
    </button>
  )
}
