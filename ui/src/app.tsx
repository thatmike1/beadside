// the shell: masthead with search, the current view, and the reader beside it
import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useBoard } from './api'
import { LightboxProvider } from './components/lightbox'
import { Reader } from './components/reader'
import { ToastHost } from './components/toast-host'
import { buildModel } from './model'
import { useRoute } from './route'
import { seenHold, useSeenHold } from './seen-hold'
import { Front } from './views/front'
import { HomeView } from './views/home'
import { LooseEndsView } from './views/loose-ends'
import { PicturesView } from './views/pictures'
import { RunThrough } from './views/run-through'
import { SearchView } from './views/search'
import { ThoughtsView } from './views/thoughts'

export function App() {
  const { data, error, dataUpdatedAt } = useBoard()
  const [route, go] = useRoute()
  const hold = useSeenHold()
  const model = useMemo(() => (data ? buildModel(data, hold) : null), [data, hold])
  // replies read this visit leave the lane on a view switch
  useEffect(() => seenHold.reset(), [route.view])
  const [draft, setDraft] = useState(route.q)
  const searchBox = useRef<HTMLInputElement>(null)

  // lane colours come from the repo's config
  useEffect(() => {
    for (const lane of data?.lanes ?? []) document.documentElement.style.setProperty(`--lane-${lane.label}`, lane.color)
  }, [data?.lanes])

  // a new view starts at its top
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [route.view, route.arg])

  // the box leads, the hash follows a beat behind, so typing never waits on history
  useEffect(() => {
    setDraft(route.q)
  }, [route.q])
  useEffect(() => {
    if (draft === route.q) return
    const timer = setTimeout(() => go({ q: draft }, { replace: route.q !== '' && draft !== '' }), 140)
    return () => clearTimeout(timer)
  }, [draft, route.q, go])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      if (event.key === 'Escape') {
        if (typing && target !== searchBox.current) {
          ;(target as HTMLElement).blur()
          return
        }
        if (route.bead) go({ bead: null })
        else if (route.q || draft) {
          setDraft('')
          go({ q: '' })
          searchBox.current?.blur()
        }
        return
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return
      // the run-through owns its keys (1 2 3 s j k)
      if (route.view === 'try' && !route.q && event.key !== '/') return
      if (event.key === '/') {
        event.preventDefault()
        searchBox.current?.focus()
        searchBox.current?.select()
      } else if (event.key.length === 1 && /\S/.test(event.key)) {
        // start typing anywhere and it lands in search
        searchBox.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [route.bead, route.q, route.view, draft, go])

  const open = (id: string) => go({ bead: id })
  const toHome = (id: string) => go({ view: 'home', arg: id, q: '' })
  const toFront = () => go({ view: 'front', arg: null, q: '' })

  if (error && !model) {
    return (
      <div className="boot error">
        <h1>The board could not read the backlog.</h1>
        <p>{error.message}. Check that bd answers in the repo, then reload.</p>
      </div>
    )
  }
  if (!model) {
    return (
      <div className="boot">
        <p>Reading the backlog…</p>
      </div>
    )
  }

  const searching = route.q.trim().length > 0
  const selected = route.bead
  let view: React.ReactNode
  if (searching) view = <SearchView query={route.q} model={model} selected={selected} onOpen={open} />
  else if (route.view === 'home' && route.arg) view = <HomeView id={route.arg} model={model} selected={selected} onOpen={open} onFront={toFront} />
  else if (route.view === 'pictures') view = <PicturesView model={model} />
  else if (route.view === 'thoughts') view = <ThoughtsView model={model} selected={selected} onOpen={open} />
  else if (route.view === 'loose') view = <LooseEndsView model={model} selected={selected} onOpen={open} />
  else if (route.view === 'try') view = <RunThrough model={model} onOpen={open} onHome={toHome} />
  else view = <Front model={model} selected={selected} onOpen={open} onHome={toHome} />

  const tab = (name: 'front' | 'pictures' | 'thoughts', label: React.ReactNode, className = '') => (
    <button
      type="button"
      className={`press ${className}`}
      aria-current={!searching && route.view === name ? 'page' : undefined}
      onClick={() => {
        setDraft('')
        go({ view: name, arg: null, q: '' })
      }}
    >
      {label}
    </button>
  )

  return (
    <LightboxProvider onOpenBead={open}>
      <div className={`app ${selected ? 'has-reader' : ''}`}>
        <div className="main">
          <nav className="masthead">
            <div className="tabs">
              {tab('front', 'beadside', 'home-tab')}
              {tab('pictures', 'Pictures')}
              {tab('thoughts', `${model.thoughts.length} Thoughts`)}
              {model.tries.length > 0 && (
                <button
                  type="button"
                  className="press try-mark"
                  aria-current={!searching && route.view === 'try' ? 'page' : undefined}
                  onClick={() => {
                    setDraft('')
                    go({ view: 'try', arg: null, q: '' })
                  }}
                  title="Shipped work only you can check on the real thing. Go through them in one sitting."
                >
                  <span className="try-diamond" aria-hidden="true" />
                  {`${model.tries.length} ready to try`}
                </button>
              )}
            </div>
            <label className="search">
              <span className="visually-hidden">Search every bead</span>
              <Search className="search-icon" size={17} strokeWidth={2.25} aria-hidden="true" />
              <input
                ref={searchBox}
                type="search"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Find a bead: any word from its title, description or comments"
                autoComplete="off"
                spellCheck={false}
              />
              <kbd>/</kbd>
            </label>
            <span className="freshness" title="the board re-reads the backlog every 30 seconds">
              Read {new Date(dataUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
              <span className="proto-flag">prototype round 2, read-only</span>
            </span>
          </nav>
          <main className="view">{view}</main>
        </div>
        <ToastHost />
        {selected && (
          <>
            <div className="scrim" onClick={() => go({ bead: null })} />
            <Reader id={selected} model={model} onClose={() => go({ bead: null })} onOpen={open} onHome={toHome} />
          </>
        )}
      </div>
    </LightboxProvider>
  )
}
