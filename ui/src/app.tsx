import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchSearch, fetchWall, img, type Hit, type Scope } from './api'
import { statusWord, useWall, WallContext, type Selection, type Source, type WallContextValue } from './context'
import { HomesBody, Lane, MovedBody, StageBody, stageTitle, TalkBody, TryBody, WantsBody } from './lanes'
import { buildModel, fitLanes, type LaneId } from './model'
import { Reader } from './reader'
import { useDebounced, useStored, useWindowWidth } from './store'
import { ago } from './time'

const typing = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)

function readHash(): Selection | null {
  const match = /^#b\/([^/]+)\/([a-z]+)$/.exec(window.location.hash)
  return match ? { id: decodeURIComponent(match[1]!), from: match[2] as Source } : null
}

export function App() {
  const wall = useQuery({ queryKey: ['wall'], queryFn: ({ signal }) => fetchWall(signal), refetchInterval: 20_000 })
  const [seen, setSeen] = useStored<Record<string, string>>('beadside-a:seen', {})
  const [recent, setRecent] = useStored<string[]>('beadside-a:recent', [])
  const [shut, setShut] = useStored<LaneId[]>('beadside-a:shut', [])
  const [keep, setKeep] = useState<LaneId | null>(null)
  const [selection, setSelection] = useState<Selection | null>(readHash)
  const [home, setHome] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [searching, setSearching] = useState(false)
  const [toastText, setToastText] = useState<{ text: string; at: number } | null>(null)
  const width = useWindowWidth()
  const input = useRef<HTMLInputElement>(null)
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(timer)
  }, [])

  // replies held as they were when the page loaded, so opening one does not pull the row away mid-read
  const [seenAtLoad] = useState(seen)
  const model = useMemo(() => (wall.data ? buildModel(wall.data, seenAtLoad, now) : null), [wall.data, seenAtLoad, now])

  const late = useDebounced(query.trim(), 140)
  const search = useQuery({
    queryKey: ['search', late, scope, wall.data?.generatedAt],
    queryFn: ({ signal }) => fetchSearch(late, scope, signal),
    enabled: late.length > 1,
    placeholderData: (previous) => previous,
  })
  const hits = late.length > 1 ? (search.data?.hits ?? []) : []
  const finding = searching || query.trim().length > 0

  const toast = useCallback((text: string) => setToastText({ text, at: Date.now() }), [])
  useEffect(() => {
    if (!toastText) return
    const timer = setTimeout(() => setToastText(null), 3200)
    return () => clearTimeout(timer)
  }, [toastText])

  const open = useCallback(
    (id: string, from: Source) => {
      setSelection({ id, from })
      window.history.replaceState(null, '', `#b/${encodeURIComponent(id)}/${from}`)
      setRecent((list) => [id, ...list.filter((other) => other !== id)].slice(0, 12))
      const reply = model?.byId.get(id)?.reply
      if (reply) setSeen((map) => ({ ...map, [id]: reply.at }))
    },
    [model, setRecent, setSeen],
  )
  const close = useCallback(() => {
    setSelection(null)
    window.history.replaceState(null, '', window.location.pathname)
  }, [])
  const showHome = useCallback((id: string | null) => {
    setHome(id)
    setShut((list) => list.filter((lane) => lane !== 'stage'))
    setKeep('stage')
  }, [setShut])

  const openLanes = useMemo(() => fitLanes(width, new Set(shut), keep), [width, shut, keep])
  const toggle = (lane: LaneId) => {
    if (openLanes.has(lane)) {
      setShut((list) => [...new Set([...list, lane])])
      if (keep === lane) setKeep(null)
    } else {
      setShut((list) => list.filter((other) => other !== lane))
      setKeep(lane)
    }
  }

  const endSearch = useCallback(() => {
    setQuery('')
    setSearching(false)
    input.current?.blur()
  }, [])

  // the keyboard walks the lane the open bead came from, in the order it is drawn
  useEffect(() => {
    const step = (delta: number) => {
      const from = selection?.from ?? (finding ? 'found' : 'wants')
      const rows = [...document.querySelectorAll<HTMLElement>(`[data-lane="${from}"] [data-bead]`)]
      const ids = rows.map((row) => row.dataset['bead']!)
      if (!ids.length) return
      const at = selection ? ids.indexOf(selection.id) : -1
      const next = at < 0 ? (delta > 0 ? 0 : ids.length - 1) : Math.min(ids.length - 1, Math.max(0, at + delta))
      open(ids[next]!, from)
      rows[next]?.scrollIntoView({ block: 'nearest' })
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const inSearch = event.target === input.current
      if (event.key === 'Escape') {
        if (selection && !inSearch) close()
        else if (finding) {
          endSearch()
          if (selection?.from === 'found') close()
        } else if (selection) close()
        else if (typing(event.target)) (event.target as HTMLElement).blur()
        return
      }
      if (inSearch && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        step(event.key === 'ArrowDown' ? 1 : -1)
        return
      }
      if (typing(event.target)) return
      if (event.key === '/' || event.key === 's') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      } else if (event.key === 'j' || event.key === 'ArrowDown') {
        event.preventDefault()
        step(1)
      } else if (event.key === 'k' || event.key === 'ArrowUp') {
        event.preventDefault()
        step(-1)
      } else if (event.key === 'n' && selection) {
        event.preventDefault()
        document.querySelector<HTMLTextAreaElement>('[data-note]')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selection, finding, open, close, endSearch])

  if (!model) {
    return (
      <div className="loading">
        <p>{wall.isError ? `The ledger could not be read: ${wall.error.message}. Is bd reachable from this server?` : 'Reading the ledger…'}</p>
      </div>
    )
  }

  const context: WallContextValue = { model, selection, open, close, home, showHome, toast, now }
  const stage = stageTitle(model, home)
  const { counts } = model.wall
  const laneProps = (lane: LaneId) => ({ id: lane, open: openLanes.has(lane), onToggle: () => toggle(lane) })
  const layoutKey = `${[...openLanes].join()}-${width}-${finding}`

  return (
    <WallContext.Provider value={context}>
      <header className="top">
        <div className={`search${finding ? ' is-on' : ''}`}>
          <input
            ref={input}
            type="search"
            value={query}
            placeholder="Find a bead you half remember"
            aria-label="search every bead, closed ones too"
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => setSearching(true)}
            onBlur={() => {
              if (!query.trim()) setSearching(false)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && hits[0] && selection?.from !== 'found') open(hits[0].card.id, 'found')
            }}
          />
          <kbd>/</kbd>
        </div>
        <p className="tally">
          <b>{model.wants.count}</b> {model.wants.count === 1 ? 'thing wants' : 'things want'} you. <b>{counts.open}</b> beads are open in {model.wall.homes.length} homes, {counts.closed} are done.
        </p>
        <p className="brand">
          beadside
          <span className="guard" title="every write stops at the server; nothing reaches bd">
            read-only prototype
          </span>
        </p>
      </header>

      <main className="wall">
        <Lane {...laneProps('wants')} title="wants you" count={model.wants.count} takeaway="Each of these moves again with one answer from you.">
          <WantsBody />
        </Lane>
        <Lane {...laneProps('try')} title="ready to try" count={model.tryCount} takeaway="Shipped. Only your eyes on the real thing are missing.">
          <TryBody />
        </Lane>
        <Lane {...laneProps('talk')} title="to talk through" count={model.talkCount} takeaway="These start with a conversation, not with work.">
          <TalkBody />
        </Lane>
        <Lane {...laneProps('moved')} title="what moved" count={model.movedToday} takeaway="Beads that moved today. Each row is the last thing said on one, newest first.">
          <MovedBody />
        </Lane>
        <Lane {...laneProps('homes')} title="homes" count={model.wall.homes.length} takeaway="Where everything lives. Pick one to lay it out.">
          <HomesBody />
        </Lane>
        <Lane {...laneProps('stage')} title={stage.title} count={stage.count} takeaway={stage.takeaway}>
          <StageBody />
        </Lane>
      </main>

      {finding && (
        <Found
          query={query.trim()}
          hits={hits}
          total={late.length > 1 ? (search.data?.total ?? 0) : 0}
          loading={search.isFetching}
          terms={search.data?.terms ?? []}
          scope={scope}
          onScope={setScope}
          recent={recent}
          onClose={endSearch}
        />
      )}
      {selection && <Reader selection={selection} layoutKey={layoutKey} />}
      {toastText && (
        <p className="toast" role="status" key={toastText.at}>
          {toastText.text}
        </p>
      )}
    </WallContext.Provider>
  )
}

function marked(text: string, terms: readonly string[]) {
  if (!terms.length) return text
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean)
  if (!escaped.length) return text
  const parts = text.split(new RegExp(`(${escaped.join('|')})`, 'gi'))
  return parts.map((part, at) => (at % 2 ? <mark key={at}>{part}</mark> : part))
}

interface FoundProps {
  query: string
  hits: Hit[]
  total: number
  loading: boolean
  terms: string[]
  scope: Scope
  onScope(scope: Scope): void
  recent: string[]
  onClose(): void
}

const WHERE: Record<Hit['field'], string> = { id: 'the id', title: 'the title', description: 'the description', notes: 'the notes', comment: 'a comment' }

/** search results, laid over the left of the wall; the reader opens beside them */
function Found({ query, hits, total, loading, terms, scope, onScope, recent, onClose }: FoundProps) {
  const { model, selection, open, now } = useWall()
  const recents = recent.flatMap((id) => model.byId.get(id) ?? [])
  return (
    <section className="found" data-lane="found" aria-label="search results">
      <header className="found-head">
        <h2>{query.length > 1 ? (loading && !hits.length ? 'looking…' : `${total} found`) : 'opened lately'}</h2>
        <div className="scopes" role="group" aria-label="which beads to search">
          {(['all', 'open', 'closed'] as const).map((value) => (
            <button type="button" key={value} className={scope === value ? 'is-on' : ''} aria-pressed={scope === value} onMouseDown={(event) => event.preventDefault()} onClick={() => onScope(value)}>
              {value === 'closed' ? 'done' : value}
            </button>
          ))}
        </div>
        <button type="button" className="quiet-button" onMouseDown={(event) => event.preventDefault()} onClick={onClose}>
          close
        </button>
      </header>
      <div className="found-body">
        {query.length > 1 ? (
          hits.length ? (
            hits.map((hit) => {
              const current = selection?.id === hit.card.id && selection.from === 'found'
              return (
                <button type="button" key={hit.card.id} className={`row as-hit${current ? ' is-current' : ''}`} data-bead={hit.card.id} onMouseDown={(event) => event.preventDefault()} onClick={() => open(hit.card.id, 'found')}>
                  <span className="row-text">
                    <span className="row-lead">{marked(hit.card.title, terms)}</span>
                    {hit.field !== 'title' && hit.excerpt && <span className="row-under row-sentence">{marked(hit.excerpt, terms)}</span>}
                    <span className="row-meta">
                      <span className={`status-word status-${hit.card.status}`}>{statusWord(hit.card.status)}</span>
                      <span className="who">
                        {hit.home ? `${hit.home}, ` : ''}in {WHERE[hit.field]}
                        {hit.commentBy ? ` by ${hit.commentBy}` : ''}, {ago(hit.card.moved, now)}
                      </span>
                    </span>
                  </span>
                  {hit.card.thumb && (
                    <span className="row-thumb">
                      <img src={img(hit.card.thumb, 360)} alt="" loading="lazy" />
                    </span>
                  )}
                </button>
              )
            })
          ) : loading ? null : (
            <p className="empty">No bead says "{query}". Try fewer words, or one word from the title.</p>
          )
        ) : recents.length ? (
          recents.map((card) => (
            <button type="button" key={card.id} className="row as-bare" data-bead={card.id} onMouseDown={(event) => event.preventDefault()} onClick={() => open(card.id, 'found')}>
              <span className="row-text">
                <span className="row-lead">{card.title}</span>
                <span className="row-meta">
                  <span className="status-word">{statusWord(card.status)}</span>
                  <span className="who">{ago(card.moved, now)}</span>
                </span>
              </span>
            </button>
          ))
        ) : (
          <p className="empty">Type a word or two. Titles, descriptions, notes and every comment are searched, finished beads too.</p>
        )}
      </div>
    </section>
  )
}
