// one home: its own latest state, then its beads by what they need, and its pictures
import { useState } from 'react'
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { useLightbox } from '../components/lightbox'
import { ago, daysSince, plural } from '../format'
import { HomeIcon } from '../home-mark'
import { NO_HOME, type Home, type Model } from '../model'

export function HomeView({
  id,
  model,
  selected,
  onOpen,
  onFront,
}: {
  id: string
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onFront: () => void
}) {
  const home = resolveHome(id, model)
  const lightbox = useLightbox()
  if (!home) {
    return (
      <div className="home-view">
        <p className="error">No home with that id. It may be closed or renamed.</p>
        <button type="button" className="link" onClick={onFront}>
          Back to the front page
        </button>
      </div>
    )
  }
  const lane = model.laneOf(home.lane)
  const open = home.open
  const wants = open.filter((b) => b.wait && b.wait !== 'try' && b.wait !== 'talk')
  const later = open.filter((b) => b.wait === 'try' || b.wait === 'talk')
  const moving = open.filter((b) => !b.wait && b.status === 'in_progress')
  const rest = open.filter((b) => !b.wait && (b.status === 'open' || b.status === 'pinned'))
  const parked = open.filter((b) => !b.wait && (b.status === 'deferred' || b.status === 'blocked'))
  const done = model.board.beads
    .filter((b) => b.status === 'closed' && daysSince(b.closed) < 30 && b.id !== home.id && isUnder(b, home, model))
    .sort((a, b) => (b.closed ?? '').localeCompare(a.closed ?? ''))
  const pictureBeads = [...home.withPictures, ...done.filter((b) => b.pictureTotal > 0)]
  const pictures = pictureBeads.flatMap((b) => b.pictures.map((p) => ({ picture: p, bead: b })))

  const group = (title: string, note: string, beads: BeadSummary[], className = '') =>
    beads.length > 0 && (
      <section className={`home-group ${className}`}>
        <header className="section-head">
          <h2>
            {title} <span className="group-count">{beads.length}</span>
          </h2>
          <p className="takeaway">{note}</p>
        </header>
        {beads.map((bead) => (
          <BeadRow
            key={bead.id}
            bead={bead}
            model={model}
            selected={selected === bead.id}
            onOpen={onOpen}
            showHome={false}
            tape={bead.wait === 'try' ? 'try it' : bead.wait === 'talk' ? 'talk' : null}
          />
        ))}
      </section>
    )

  return (
    <div className="home-view" style={{ ['--lane' as string]: lane ? `var(--lane-${lane.label})` : 'var(--ink-3)', ['--h' as string]: home.mark.color }}>
      <header className="home-head">
        <button type="button" className="link" onClick={onFront}>
          Front page
        </button>
        {lane && <span className="lane-mark">{lane.label}</span>}
        <h1>
          <HomeIcon mark={home.mark} size="big" />
          {home.title}
        </h1>
        <p className="home-summary">
          {plural(open.length, 'open bead')}
          {wants.length > 0 ? `, ${wants.length} waiting on you` : ''}
          {done.length > 0 ? `, ${done.length} done this month` : ''}.
          {home.epic?.latest && (
            <>
              {' '}
              Latest on the home itself, {ago(home.epic.latest.at)}: {home.epic.latest.headline}
            </>
          )}
        </p>
        {home.epic && (
          <button type="button" className="link" onClick={() => onOpen(home.epic!.id)}>
            Read the home’s own bead
          </button>
        )}
      </header>
      <div className="home-body">
        <div className="home-lists">
          {group('Wants you', 'a call, a reply to read, or a quick job', wants, 'g-wants')}
          {group('Being worked on', 'an agent has it claimed', moving)}
          {group('Open', 'newest activity first', rest)}
          {group('When you have a minute', 'ready to try, or wants a talk first', later)}
          {group('Parked', 'snoozed or blocked', parked)}
          {open.length === 0 && <p className="quiet">Nothing open here.</p>}
        </div>
        <div className="home-side">
          {pictures.length > 0 && (
            <section className="home-pictures">
              <header className="section-head">
                <h2>Pictures</h2>
                <p className="takeaway">From {plural(pictureBeads.length, 'bead')} in this home</p>
              </header>
              <div className="picture-grid">
                {pictures.slice(0, 24).map(({ picture, bead }) => (
                  <button
                    key={`${bead.id}-${picture.key}`}
                    type="button"
                    title={bead.title}
                    onClick={() => lightbox.show(bead.pictures, bead.pictures.indexOf(picture), bead.title, bead.id)}
                  >
                    <img src={pictureUrl(picture.key, 480)} alt={picture.name} loading="lazy" />
                  </button>
                ))}
              </div>
            </section>
          )}
          <DoneLately done={done} model={model} selected={selected} onOpen={onOpen} />
        </div>
      </div>
    </div>
  )
}

function DoneLately({ done, model, selected, onOpen }: { done: BeadSummary[]; model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  if (!done.length) return null
  return (
    <section className="home-group done-group">
      <header className="section-head">
        <h2>
          Done this month <span className="group-count">{done.length}</span>
        </h2>
        <button type="button" className="link" onClick={() => setOpen(!open)}>
          {open ? 'Hide them' : 'Show them'}
        </button>
      </header>
      {open &&
        done.map((bead) => (
          <BeadRow key={bead.id} bead={bead} model={model} selected={selected === bead.id} onOpen={onOpen} showHome={false} size="compact" />
        ))}
    </section>
  )
}

function resolveHome(id: string, model: Model): Home | null {
  if (id === NO_HOME) return model.noHome
  const home = model.homes.find((h) => h.id === id)
  if (home) return home
  // any bead with children opens as a home of its own
  const bead = model.byId.get(id)
  if (!bead) return null
  const children = model.board.beads.filter((b) => b.parent === id && b.status !== 'closed')
  return {
    id,
    title: bead.title,
    lane: bead.lane,
    epic: bead,
    open: children.sort((a, b) => (b.latest?.at ?? b.updated).localeCompare(a.latest?.at ?? a.updated)),
    latest: bead,
    waiting: children.filter((b) => b.wait && b.wait !== 'try' && b.wait !== 'talk').length,
    withPictures: children.filter((b) => b.pictureTotal > 0),
    mark: model.markOf(id),
  }
}

function isUnder(bead: BeadSummary, home: Home, model: Model): boolean {
  if (home.id === NO_HOME) return !bead.parent && bead.type !== 'epic' && !bead.thought
  let at = bead.parent
  for (let hops = 0; at && hops < 8; hops++) {
    if (at === home.id) return true
    at = model.byId.get(at)?.parent ?? null
  }
  return false
}
