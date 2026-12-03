// the shell: masthead with search, the current view, and the reader beside it
import { Search, X } from 'lucide-react'
import { useIsFetching } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useBoard } from './api'
import { useLive } from './live'
import { LightboxProvider } from './components/lightbox'
import { shrinkMaxPanel } from './components/max-panel'
import { Reader } from './components/reader'
import { SettingsButton } from './components/settings-panel'
import { ToastHost } from './components/toast-host'
import { isTyping, topLayer } from './layers'
import { laneInk } from './home-mark'
import { buildModel } from './model'
import { resolveLegacy, useRoute, type Maxed } from './route'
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
  const live = useLive()
  const [route, go] = useRoute()
  const hold = useSeenHold()
  const model = useMemo(() => (data ? buildModel(data, hold) : null), [data, hold])
  // replies read this visit leave the lane on a view switch
  useEffect(() => seenHold.reset(), [route.view])
  const [draft, setDraft] = useState(route.q)
  const searchBox = useRef<HTMLInputElement>(null)
  const seeking = useIsFetching({ queryKey: ['search'] }) > 0

  // lane colours come from the repo's config
  useEffect(() => {
    for (const lane of data?.lanes ?? []) document.documentElement.style.setProperty(`--lane-${lane.label}`, laneInk(lane.color))
  }, [data?.lanes])

  // a link in master's form (`#<short id>`, `#<full id>`) opens its bead in the reader, and the
  // address takes this board's form in place, so back does not land on it again
  useEffect(() => {
    if (!route.legacy || !data) return
    go({ bead: resolveLegacy(route.legacy, data.beads.map((b) => b.id), data.repo) }, { replace: true })
  }, [route.legacy, data, go])

  // a new view starts at its top
  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [route.view, route.arg])

  // so do search results, however search was opened: they take the view's place under the sticky
  // masthead, and a board scrolled far down would leave them starting above the screen
  const searching = route.q.trim().length > 0
  useLayoutEffect(() => {
    if (searching) window.scrollTo({ top: 0 })
  }, [searching])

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
      const typing = isTyping(target)
      // the lightbox, the settings panel and the reader's manage panel close themselves; under
      // them nothing else moves
      const top = topLayer()
      if (event.key === 'Escape') {
        if (top === 'lightbox' || top === 'settings' || top === 'manage') return
        if (typing && target !== searchBox.current) {
          ;(target as HTMLElement).blur()
          return
        }
        // one layer per press, topmost first: the reader, the search words, a maximized panel
        if (top === 'reader') go({ bead: null })
        else if (route.q || draft) {
          setDraft('')
          go({ q: '' })
          searchBox.current?.blur()
        } else if (top === 'max' || route.max) {
          // the same shrink the restore button plays; a second press while it plays restores at once
          if (!shrinkMaxPanel()) restore()
        }
        return
      }
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return
      // nothing types into a search box hidden under the lightbox, the settings, the manage panel or
      // a maximized panel
      if (top === 'lightbox' || top === 'settings' || top === 'manage' || top === 'max') return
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
  })

  const open = (id: string) => go({ bead: id })
  // maximizing pushes a history entry marked as ours, so restoring steps back over it and the
  // back button and the restore button land in the same place
  const maximize = (which: Maxed) => go({ max: which }, { state: { maxFrom: true } })
  // one restore per maximized entry: escape during the shrink, then the shrink's own finish, must
  // not step back twice
  const restoring = useRef<string | null>(null)
  useEffect(() => {
    restoring.current = null
  }, [route.max, route.view])
  function restore() {
    const at = window.location.hash
    if (restoring.current === at) return
    restoring.current = at
    const state = window.history.state as { maxFrom?: boolean } | null
    if (state?.maxFrom) window.history.back()
    else go({ max: null }, { replace: true })
  }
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

  const selected = route.bead
  let view: React.ReactNode
  if (searching) view = <SearchView query={route.q} model={model} selected={selected} onOpen={open} />
  else if (route.view === 'home' && route.arg) view = <HomeView id={route.arg} model={model} selected={selected} onOpen={open} onFront={toFront} />
  else if (route.view === 'pictures') view = <PicturesView model={model} />
  else if (route.view === 'thoughts') view = <ThoughtsView model={model} selected={selected} onOpen={open} />
  else if (route.view === 'loose') view = <LooseEndsView model={model} selected={selected} onOpen={open} />
  else if (route.view === 'try') view = <RunThrough model={model} onOpen={open} onHome={toHome} />
  else view = <Front model={model} selected={selected} onOpen={open} onHome={toHome} max={route.max} onMax={maximize} onRestore={restore} onLoose={() => go({ view: 'loose', arg: null, q: '' })} />

  const tab = (name: 'front' | 'pictures' | 'thoughts', label: React.ReactNode, className = '') => (
    <button
      type="button"
      className={`press ${className}`}
      aria-current={!searching && route.view === name ? 'page' : undefined}
      onClick={() => {
        setDraft('')
        // the front page tab also lets go of a maximized lane: it names the whole page
        go({ view: name, arg: null, q: '', max: null })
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
            <div className={`search ${draft ? 'has-words' : ''} ${seeking ? 'seeking' : ''}`}>
              <label htmlFor="search-box" className="visually-hidden">
                Search every bead
              </label>
              <Search className="search-icon" size={17} strokeWidth={2.25} aria-hidden="true" />
              <input
                id="search-box"
                ref={searchBox}
                type="search"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Find a bead: any word from its title, description or comments"
                autoComplete="off"
                spellCheck={false}
                role="combobox"
                aria-expanded={searching}
                aria-controls="search-results"
                aria-autocomplete="list"
              />
              {draft ? (
                <button
                  type="button"
                  className="search-clear"
                  aria-label="Clear the search"
                  onClick={() => {
                    setDraft('')
                    go({ q: '' })
                    searchBox.current?.focus()
                  }}
                >
                  <X size={15} strokeWidth={2.5} aria-hidden="true" />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
              <span className="search-trace" aria-hidden="true" />
            </div>
            {/* the far corner: whether the board is live, then settings, last of all */}
            <div className="mast-end">
              <span
                className="freshness"
                data-live={live || undefined}
                title={live ? 'the board follows the backlog as it changes' : 'the board re-reads the backlog every 30 seconds'}
              >
                {data?.readOnly && <span className="read-only-flag">read-only</span>}
                <span className="fresh-word">{live ? 'Live' : `Read ${new Date(dataUpdatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`}</span>
              </span>
              <SettingsButton />
            </div>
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
