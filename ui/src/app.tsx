// beadside, prototype D. three zones, four on a wide screen: what is yours (the yellow field),
// the backlog as strands, a list, and the reader. everything is read from /api/wall; nothing here
// can write

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getSession, getWall, picUrl, type Picture } from './api'
import { BoardContext, type Board, type View } from './board'
import { Field } from './components/field'
import { ListZone } from './components/list'
import { Reader } from './components/reader'
import { Strands } from './components/strands'
import { buildModel } from './model'

const OPENED_KEY = 'beadside-proto-d:opened'
const WIDE = '(min-width: 2200px)'

function readOpened(): Record<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem(OPENED_KEY) ?? '{}') as unknown
    return stored && typeof stored === 'object' ? (stored as Record<string, string>) : {}
  } catch {
    return {}
  }
}

interface Route {
  bead: string | null
  view: View
}

function readRoute(): Route {
  const params = new URLSearchParams(location.hash.replace(/^#/, ''))
  const kind = params.get('v')
  const home = params.get('h')
  const view: View =
    kind === 'home' && home ? { kind: 'home', id: home } : kind === 'latest' || kind === 'pictures' ? { kind } : { kind: 'homes' }
  return { bead: params.get('b'), view }
}

function writeRoute(route: Route, replace: boolean): void {
  const params = new URLSearchParams()
  if (route.view.kind !== 'homes') params.set('v', route.view.kind)
  if (route.view.kind === 'home') params.set('h', route.view.id)
  if (route.bead) params.set('b', route.bead)
  const hash = `#${params.toString()}`
  if (hash === (location.hash || '#')) return
  if (replace) history.replaceState(null, '', hash)
  else history.pushState(null, '', hash)
}

/** a message as its first sentence, capitalised, and the rest */
function sentence(text: string): [string, string] {
  const cut = text.indexOf('. ')
  const head = cut === -1 ? text : text.slice(0, cut + 1)
  const rest = cut === -1 ? '' : text.slice(cut + 1)
  return [head.charAt(0).toUpperCase() + head.slice(1), rest ? ` ${rest.trim().charAt(0).toUpperCase()}${rest.trim().slice(1)}.` : '']
}

function useWide(): boolean {
  const [wide, setWide] = useState(() => matchMedia(WIDE).matches)
  useEffect(() => {
    const query = matchMedia(WIDE)
    const onChange = () => setWide(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return wide
}

function Lightbox({ pictures, index, onMove, onClose }: { pictures: Picture[]; index: number; onMove(index: number): void; onClose(): void }) {
  const picture = pictures[index]
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      if (event.key === 'ArrowRight') onMove((index + 1) % pictures.length)
      if (event.key === 'ArrowLeft') onMove((index - 1 + pictures.length) % pictures.length)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [index, pictures.length, onMove, onClose])
  if (!picture) return null
  return (
    <div className="lightbox" role="dialog" aria-label={picture.name} onClick={onClose}>
      <img src={picUrl(picture.path)} alt={picture.name} onClick={(event) => event.stopPropagation()} />
      <footer onClick={(event) => event.stopPropagation()}>
        <span>
          {index + 1} of {pictures.length}, {picture.name}
        </span>
        {pictures.length > 1 ? (
          <>
            <button type="button" onClick={() => onMove((index - 1 + pictures.length) % pictures.length)}>
              Previous
            </button>
            <button type="button" onClick={() => onMove((index + 1) % pictures.length)}>
              Next
            </button>
          </>
        ) : null}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </footer>
    </div>
  )
}

export function App() {
  const qc = useQueryClient()
  const session = useQuery({ queryKey: ['session'], queryFn: getSession, staleTime: Infinity })
  const [live, setLive] = useState(false)
  const wall = useQuery({ queryKey: ['wall'], queryFn: getWall, refetchInterval: live ? false : 30_000 })
  const wide = useWide()
  const searchRef = useRef<HTMLInputElement | null>(null)

  const [route, setRoute] = useState<Route>(readRoute)
  const [query, setQuery] = useState('')
  const [toastText, setToastText] = useState<string | null>(null)
  const [viewer, setViewer] = useState<{ pictures: Picture[]; index: number } | null>(null)
  // replies opened before this visit count as read; ones opened during it keep their place, dimmed
  const [openedBefore] = useState(readOpened)
  const [opened, setOpened] = useState<Record<string, string>>({})

  // the server says when the ledger moved; until it does, the wall polls
  useEffect(() => {
    if (typeof EventSource === 'undefined') return
    const source = new EventSource('/api/events')
    const refetch = () => {
      void qc.invalidateQueries({ queryKey: ['wall'] })
      void qc.invalidateQueries({ queryKey: ['bead'] })
      void qc.invalidateQueries({ queryKey: ['search'] })
    }
    source.addEventListener('state', (event) => {
      try {
        setLive((JSON.parse((event as MessageEvent<string>).data) as { live?: unknown }).live === true)
      } catch {
        setLive(false)
      }
      refetch()
    })
    source.addEventListener('changed', refetch)
    source.onerror = () => setLive(false)
    return () => source.close()
  }, [qc])

  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    addEventListener('hashchange', onHash)
    addEventListener('popstate', onHash)
    return () => {
      removeEventListener('hashchange', onHash)
      removeEventListener('popstate', onHash)
    }
  }, [])

  const lanes = useMemo(() => session.data?.config.lanes ?? [], [session.data])
  const token = session.data?.token ?? ''
  const model = useMemo(
    () => (wall.data ? buildModel(wall.data, lanes, { ...wall.data.seen, ...openedBefore }) : null),
    [wall.data, lanes, openedBefore],
  )

  const go = useCallback((next: Route, replace = false) => {
    writeRoute(next, replace)
    setRoute(next)
  }, [])

  // land on the first thing that waits on him, so the page opens on an answer and not a blank pane
  useEffect(() => {
    if (!model || route.bead) return
    const first = model.yours.answer[0] ?? model.yours.reply[0]
    if (first) go({ ...route, bead: first.bead.id }, true)
  }, [model, route, go])

  // opening a bead reads its reply; kept in this browser only, the real board's markers are not touched
  useEffect(() => {
    const bead = route.bead ? model?.byId.get(route.bead) : undefined
    if (!bead?.reply || opened[bead.id] === bead.reply.at) return
    const next = { ...opened, [bead.id]: bead.reply.at }
    setOpened(next)
    try {
      localStorage.setItem(OPENED_KEY, JSON.stringify({ ...openedBefore, ...next }))
    } catch {}
  }, [route.bead, model, opened, openedBefore])

  useEffect(() => {
    if (!toastText) return
    const timer = setTimeout(() => setToastText(null), 6000)
    return () => clearTimeout(timer)
  }, [toastText])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (typing || event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === '/') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }
      if (event.key !== 'j' && event.key !== 'k') return
      // j and k walk the rows on screen, the yellow field first, then the list
      const rows = [...document.querySelectorAll<HTMLElement>('.row[data-bead]')]
      if (!rows.length) return
      const at = rows.findIndex((row) => row.getAttribute('aria-current') === 'true')
      const next = rows[Math.min(rows.length - 1, Math.max(0, at + (event.key === 'j' ? 1 : -1)))]
      if (!next) return
      next.click()
      next.scrollIntoView({ block: 'nearest' })
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const board = useMemo<Board | null>(
    () =>
      model
        ? {
            model,
            lanes,
            selected: route.bead,
            select: (id) => go({ ...route, bead: id }),
            view: route.view,
            show: (view) => {
              setQuery('')
              go({ ...route, view })
            },
            query,
            setQuery,
            opened,
            wide,
            token,
            toast: setToastText,
            look: (pictures, index) => setViewer({ pictures, index }),
          }
        : null,
    [model, lanes, route, go, query, opened, wide, token],
  )

  if (wall.isError && !wall.data) {
    return (
      <main className="app is-down">
        <p>
          The backlog could not be read: {wall.error.message}. Is <code>bd</code> working in this repo?
        </p>
      </main>
    )
  }
  if (!board) {
    return (
      <main className="app is-down">
        <p>Reading the backlog</p>
      </main>
    )
  }

  return (
    <BoardContext.Provider value={board}>
      <main className={`app${wide ? ' is-wide' : ''}`}>
        <Field searchRef={searchRef} />
        {wide ? (
          <section className="list is-strands" aria-label="Homes">
            <Strands />
          </section>
        ) : null}
        <ListZone />
        <Reader />
      </main>
      {toastText ? (
        <div className="toast" role="status">
          <b>{sentence(toastText)[0]}</b>
          {sentence(toastText)[1]}
        </div>
      ) : null}
      {viewer ? (
        <Lightbox
          pictures={viewer.pictures}
          index={viewer.index}
          onMove={(index) => setViewer({ pictures: viewer.pictures, index })}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </BoardContext.Provider>
  )
}
