// the list zone: one of four readings of the backlog at a time. what moved lately, one home's
// beads, the beads that have pictures, or what a search found

import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { picUrl, search, type SearchHit, type SearchScope, type WallBead } from '../api'
import { laneStyle, useBoard, type View } from '../board'
import { ago, count, dayLabel, formatDate, formatTime, highlightRuns } from '../format'
import { movedAt, type Home, type Member } from '../model'
import { Row } from './row'
import { Strands } from './strands'

const FEED_LENGTH = 70

function Tabs() {
  const { view, show, wide, model } = useBoard()
  const tabs: { view: View; label: string }[] = [
    ...(wide ? [] : [{ view: { kind: 'homes' } as View, label: 'Homes' }]),
    { view: { kind: 'latest' }, label: 'What moved' },
    { view: { kind: 'pictures' }, label: `Pictures ${model.withPictures.length}` },
  ]
  const current = wide && view.kind === 'homes' ? 'latest' : view.kind
  return (
    <nav className="seg" aria-label="What the list shows">
      {tabs.map((tab) => (
        <button key={tab.view.kind} type="button" aria-pressed={current === tab.view.kind} onClick={() => show(tab.view)}>
          {tab.label}
        </button>
      ))}
    </nav>
  )
}

function Latest() {
  const { model } = useBoard()
  const feed = [...model.byId.values()]
    .filter((bead) => bead.latest && bead.type !== 'epic')
    .sort((a, b) => b.latest!.at.localeCompare(a.latest!.at))
    .slice(0, FEED_LENGTH)
  const days: { label: string; beads: WallBead[] }[] = []
  for (const bead of feed) {
    const label = dayLabel(bead.latest!.at)
    const last = days[days.length - 1]
    if (last && last.label === label) last.beads.push(bead)
    else days.push({ label, beads: [bead] })
  }
  return (
    <>
      <header className="zone-head">
        <h1>What moved</h1>
        <p>The newest comment on each bead, newest first. Its first sentence is the bead's state.</p>
      </header>
      {days.map((day) => (
        <section className="group" key={day.label}>
          <header className="group-head">
            <h2>{day.label}</h2>
            <b className="group-count">{day.beads.length}</b>
          </header>
          {day.beads.map((bead) => (
            <Row key={bead.id} bead={bead} when={day.label === 'Today' || day.label === 'Yesterday' ? formatTime(bead.latest!.at) : ago(movedAt(bead))} />
          ))}
        </section>
      ))}
    </>
  )
}

function Fold({ title, n, children, startOpen = false }: { title: string; n: number; children: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  if (!n) return null
  return (
    <section className="group">
      <button type="button" className="group-head is-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <h2>{title}</h2>
        <b className="group-count">{n}</b>
        <i className="plus" aria-hidden="true" />
      </button>
      {open ? children : null}
    </section>
  )
}

function HomeList({ home }: { home: Home }) {
  const { lanes, show, wide } = useBoard()
  const rows = (members: Member[]) => members.map(({ bead, want }) => <Row key={bead.id} bead={bead} want={want} showHome={false} />)
  const beads = home.members.filter((member) => member.bead.type !== 'epic')
  const yours = home.members.filter((member) => member.weight === 'yours' && member.bead !== home.epic)
  const moving = beads.filter((member) => member.weight === 'moving')
  const open = beads.filter((member) => member.weight === 'open')
  const thoughts = beads.filter((member) => member.weight === 'quiet' && member.bead.status !== 'deferred')
  const snoozed = beads.filter((member) => member.bead.status === 'deferred')
  return (
    <div style={laneStyle(home.lane, lanes)}>
      <header className="zone-head">
        {wide ? null : (
          <button type="button" className="back" onClick={() => show({ kind: 'homes' })}>
            All homes
          </button>
        )}
        <span className="home-lane">
          <i className="lane-dot" />
          {home.lane ?? 'no lane'}
        </span>
        <h1>{home.title}</h1>
        <p>
          {count(beads.length, 'open bead')}
          {home.yours ? `, ${home.yours} of them yours` : ''}
          {home.closed.length ? `, ${home.closed.length} closed` : ''}.{home.epic?.lead ? ` ${home.epic.lead}` : ''}
        </p>
      </header>
      {home.epic ? (
        <section className="group">
          <header className="group-head">
            <h2>The home itself</h2>
          </header>
          <Row bead={home.epic} showHome={false} />
        </section>
      ) : null}
      {yours.length ? (
        <section className="group">
          <header className="group-head">
            <h2>Yours</h2>
            <b className="group-count">{yours.length}</b>
          </header>
          {rows(yours)}
        </section>
      ) : null}
      <Fold title="In motion" n={moving.length} startOpen>
        {rows(moving)}
      </Fold>
      <Fold title="Open" n={open.length} startOpen>
        {rows(open)}
      </Fold>
      <Fold title="Thoughts" n={thoughts.length}>
        {rows(thoughts)}
      </Fold>
      <Fold title="Snoozed" n={snoozed.length}>
        {rows(snoozed)}
      </Fold>
      <Fold title="Closed" n={home.closed.length}>
        {home.closed.map((bead) => (
          <Row key={bead.id} bead={bead} showHome={false} when={formatDate(bead.closed_at)} />
        ))}
      </Fold>
    </div>
  )
}

function Pictures() {
  const { model, lanes, select, selected } = useBoard()
  return (
    <>
      <header className="zone-head">
        <h1>{count(model.withPictures.length, 'bead')} with pictures</h1>
        <p>Screenshots and images a bead names, or that sit in a file or folder it links. Closed beads too.</p>
      </header>
      <div className="sheet">
        {model.withPictures.map((bead) => (
          <button
            key={bead.id}
            type="button"
            className={`tile${bead.status === 'closed' ? ' is-closed' : ''}`}
            aria-current={selected === bead.id}
            onClick={() => select(bead.id)}
            style={laneStyle(bead.lane, lanes)}
          >
            <img src={picUrl(bead.pic!)} alt="" loading="lazy" decoding="async" />
            <span className="tile-title">{bead.title}</span>
            <span className="tile-foot">
              <i className="lane-dot" />
              {bead.status === 'closed' ? 'closed' : ago(movedAt(bead))}
              {bead.pics > 1 ? `, ${bead.pics} pictures` : ''}
            </span>
          </button>
        ))}
      </div>
    </>
  )
}

function where(hit: SearchHit): string {
  if (hit.field === 'comment' && hit.comment) return `in a comment by ${hit.comment.by.self ? 'you' : hit.comment.by.name}, ${formatDate(hit.comment.created_at)}: `
  if (hit.field === 'notes') return 'in its notes: '
  return ''
}

function Results() {
  const { query, setQuery, model } = useBoard()
  const [scope, setScope] = useState<SearchScope>('all')
  const words = query.trim()
  const result = useQuery({
    queryKey: ['search', words, scope],
    queryFn: () => search(words, scope),
    placeholderData: (previous) => previous,
  })
  const hits = result.data?.hits ?? []
  return (
    <>
      <header className="zone-head">
        <h1>
          {result.data ? `${count(result.data.total, 'bead')} for “${words}”` : `Looking for “${words}”`}
        </h1>
        <p>Titles, descriptions, notes and every comment, closed beads included.</p>
        <div className="zone-tools">
          <nav className="seg" aria-label="Which beads to search">
            {(['all', 'open', 'closed'] as const).map((option) => (
              <button key={option} type="button" aria-pressed={scope === option} onClick={() => setScope(option)}>
                {option}
              </button>
            ))}
          </nav>
          <button type="button" className="back" onClick={() => setQuery('')}>
            Clear the search
          </button>
        </div>
      </header>
      {result.isError ? <p className="empty">The search failed: {result.error.message}</p> : null}
      {result.data && !hits.length ? (
        <p className="empty">Nothing matches. Fewer or different words usually do it: the search wants every word to appear.</p>
      ) : null}
      <section className="group">
        {hits.map((hit) => {
          const bead = model.byId.get(hit.id)
          if (!bead) return null
          return (
            <Row
              key={hit.id}
              bead={bead}
              say={
                <>
                  {where(hit)}
                  {highlightRuns(hit.excerpt, result.data?.terms ?? []).map((run, i) => (run.hit ? <mark key={i}>{run.text}</mark> : run.text))}
                </>
              }
            />
          )
        })}
      </section>
    </>
  )
}

export function ListZone() {
  const { view, query, wide, model } = useBoard()
  const searching = query.trim().length > 0
  const home = view.kind === 'home' ? model.homes.get(view.id) : undefined
  let body: ReactNode
  if (searching) body = <Results />
  else if (home) body = <HomeList home={home} />
  else if (view.kind === 'pictures') body = <Pictures />
  else if (view.kind === 'latest' || wide) body = <Latest />
  else body = <Strands />
  return (
    <section className="list" aria-label="Beads">
      {searching ? null : <Tabs />}
      {body}
    </section>
  )
}
