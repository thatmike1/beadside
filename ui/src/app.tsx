// beadside, prototype c: the wall of latest words. every bead is shown by its newest headline,
// what wants Mike comes first, then the week by day; homes, pictures and search reach the rest.

import { useQuery } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { fetchPictures, fetchSearch, fetchWall, thumb, write, type Dispatch, type PictureEntry, type WallData } from './api'
import { Sheet } from './components/sheet'
import { LaneMark, Tile } from './components/tile'
import { SHELVES, ago, cutWall, homeBeads, isFresh, when } from './model'
import { beadHref, go, pageHash, useRoute, type Page } from './route'

const SEEN_KEY = 'beadside-c:seen'
const LOOK_KEY = 'beadside-c:last-look'

function readSeen(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

// the visit before this one: tiles that moved after it carry a dot
const previousLook = (() => {
  try {
    return localStorage.getItem(LOOK_KEY)
  } catch {
    return null
  }
})()

export function App() {
  const route = useRoute()
  const wall = useQuery({ queryKey: ['wall'], queryFn: fetchWall, refetchInterval: 60_000 })
  const [seen] = useState(readSeen)
  const [readNow, setReadNow] = useState<Set<string>>(() => new Set())
  const [toastText, setToastText] = useState<string | null>(null)
  const order = useRef<string[]>([])
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(LOOK_KEY, new Date().toISOString()), 4000)
    return () => clearTimeout(t)
  }, [])

  const toast = useCallback((message: string) => {
    setToastText(message)
  }, [])
  useEffect(() => {
    if (!toastText) return
    const t = setTimeout(() => setToastText(null), 5200)
    return () => clearTimeout(t)
  }, [toastText])

  // opening a bead with an agent's answer marks it read, in this browser only
  useEffect(() => {
    if (!route.bead || !wall.data) return
    const d = wall.data.beads.find((b) => b.id === route.bead)
    if (!d?.reply) return
    const key = `${d.id}@${d.reply.at}`
    const all = readSeen()
    if (!all.has(key)) {
      all.add(key)
      localStorage.setItem(SEEN_KEY, JSON.stringify([...all]))
    }
    setReadNow((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }, [route.bead, wall.data])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)
      if (e.key === '/' && !typing) {
        e.preventDefault()
        search.current?.focus()
        search.current?.select()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const closeSheet = useCallback(() => go(pageHash(route.page)), [route.page])
  const step = useCallback(
    (delta: number) => {
      const ids = order.current
      if (!route.bead || ids.length === 0) return
      const at = ids.indexOf(route.bead)
      const next = ids[(at + delta + ids.length) % ids.length]
      if (next) go(`${pageHash(route.page)}?b=${encodeURIComponent(next)}`, true)
    },
    [route],
  )
  const setOrder = useCallback((ids: string[]) => {
    order.current = ids
  }, [])

  const q = route.page.name === 'search' ? route.page.q : ''

  // a new page starts at its top; opening or stepping through beads keeps the page where it is
  const pageKey = pageHash(route.page)
  const lastPage = useRef(pageKey)
  useEffect(() => {
    if (lastPage.current === pageKey) return
    const wasSearch = lastPage.current.startsWith('#/search/') && pageKey.startsWith('#/search/')
    lastPage.current = pageKey
    if (!wasSearch) window.scrollTo(0, 0)
  }, [pageKey])

  return (
    <div className={`app ${route.bead ? 'has-sheet' : ''}`}>
      <TopBar page={route.page} q={q} inputRef={search} toast={toast} data={wall.data} />
      <main className="page">
        {wall.isLoading && <p className="loading">reading the backlog…</p>}
        {wall.error && <p className="loading">could not read the backlog: {(wall.error as Error).message}</p>}
        {wall.data && (
          <PageView page={route.page} data={wall.data} seen={seen} readNow={readNow} setOrder={setOrder} />
        )}
      </main>
      {route.bead && <Sheet id={route.bead} onClose={closeSheet} onStep={step} toast={toast} />}
      {toastText && (
        <div className="toast" role="status">
          {toastText}
        </div>
      )}
    </div>
  )
}

function TopBar({
  page,
  q,
  inputRef,
  toast,
  data,
}: {
  page: Page
  q: string
  inputRef: React.RefObject<HTMLInputElement | null>
  toast: (m: string) => void
  data: WallData | undefined
}) {
  const [value, setValue] = useState(q)
  const [jot, setJot] = useState<string | null>(null)
  useEffect(() => setValue(q), [q])
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onChange = (next: string) => {
    setValue(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (next.trim()) go(pageHash({ name: 'search', q: next }), page.name === 'search')
      else if (page.name === 'search') go('#/')
    }, 180)
  }
  const nav = (name: Page['name'], hash: string, label: string) => (
    <a className={`nav ${page.name === name ? 'is-on' : ''}`} href={hash}>
      {label}
    </a>
  )
  return (
    <header className="top">
      <a className="mark" href="#/">
        beadside
      </a>
      <label className="find">
        <span className="sr">find a bead</span>
        <input
          ref={inputRef}
          value={value}
          placeholder="find the one you half-remember: a word, a name, an id"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onChange('')
              e.currentTarget.blur()
            }
          }}
        />
        <kbd>/</kbd>
      </label>
      <nav className="navs">
        {nav('wall', '#/', 'The wall')}
        {nav('homes', '#/homes', 'Homes')}
        {nav('pictures', '#/pictures', 'Pictures')}
      </nav>
      {jot === null ? (
        <button type="button" className="jot-open" onClick={() => setJot('')}>
          Jot a thought
        </button>
      ) : (
        <form
          className="jot"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!jot.trim()) return setJot(null)
            const r = await write('/api/capture', { title: jot })
            toast(r.saved ? 'thought filed' : r.message)
            setJot(null)
          }}
        >
          <input
            autoFocus
            value={jot}
            placeholder="a thought, filed as a random thought"
            onChange={(e) => setJot(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setJot(null)}
          />
        </form>
      )}
      <span className="proto-flag" title="this prototype never writes to bd">
        read-only prototype{data ? `, read ${when(data.generated)}` : ''}
      </span>
    </header>
  )
}

function PageView({
  page,
  data,
  seen,
  readNow,
  setOrder,
}: {
  page: Page
  data: WallData
  seen: ReadonlySet<string>
  readNow: ReadonlySet<string>
  setOrder: (ids: string[]) => void
}) {
  switch (page.name) {
    case 'wall':
      return <WallPage data={data} seen={seen} readNow={readNow} setOrder={setOrder} />
    case 'homes':
      return <HomesPage data={data} setOrder={setOrder} />
    case 'home':
      return <HomePage data={data} id={page.id} setOrder={setOrder} />
    case 'pictures':
      return <PicturesPage setOrder={setOrder} />
    case 'shelf':
      return <ShelfPage data={data} kind={page.kind} seen={seen} setOrder={setOrder} />
    case 'search':
      return <SearchPage q={page.q} setOrder={setOrder} />
  }
}

/** the newest things that want you get tiles; the rest sit under them one line each */
const YOURS_TILES = 9

const fresh = (d: Dispatch) => !!previousLook && d.updated_at > previousLook

function Band({
  rail,
  children,
  tone,
}: {
  rail: ReactNode
  children: ReactNode
  tone?: 'yours' | 'day' | 'quiet'
}) {
  return (
    <section className={`band ${tone ? `band--${tone}` : ''}`}>
      <div className="rail">{rail}</div>
      <div className="band-body">{children}</div>
    </section>
  )
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

function WallPage({
  data,
  seen,
  readNow,
  setOrder,
}: {
  data: WallData
  seen: ReadonlySet<string>
  readNow: ReadonlySet<string>
  setOrder: (ids: string[]) => void
}) {
  const cut = useMemo(() => cutWall(data.beads, seen), [data.beads, seen])
  useEffect(() => {
    setOrder([...cut.now, ...cut.days.flatMap((d) => d.beads)].map((d) => d.id))
  }, [cut, setOrder])
  const replies = cut.now.filter((d) => d.yours?.kind === 'reply').length
  const decide = cut.now.filter((d) => d.yours?.kind === 'decide').length
  const due = cut.now.filter((d) => d.yours?.kind === 'due').length
  const parts = [
    replies && `${plural(replies, 'answer')} to your notes`,
    decide && `${plural(decide, 'call')} only you can make`,
    due && `${due} due this week`,
  ].filter(Boolean)
  const moved = cut.days.reduce((n, d) => n + d.beads.length, 0)

  return (
    <>
      <Band
        tone="yours"
        rail={
          <>
            <p className="rail-n">{cut.now.length}</p>
            <h2 className="rail-h">{cut.now.length === 1 ? 'wants you' : 'want you'}</h2>
            <p className="rail-line">{parts.join(', ') || 'nothing is waiting on you'}</p>
          </>
        }
      >
        <div className="grid grid--yours">
          {cut.now.slice(0, YOURS_TILES).map((d) => (
            <Tile key={d.id} d={d} size="big" dim={!!d.reply && readNow.has(`${d.id}@${d.reply.at}`)} />
          ))}
        </div>
        {cut.now.length > YOURS_TILES && (
          <div className="yours-rest">
            <h3>{cut.now.length - YOURS_TILES} older ones</h3>
            <ul className="rows">
              {cut.now.slice(YOURS_TILES).map((d) => (
                <li key={d.id}>
                  <a className={`row ${d.reply && readNow.has(`${d.id}@${d.reply.at}`) ? 'tile--dim' : ''}`} href={beadHref(d.id)}>
                    <span className="row-title">
                      <span className="row-why">{d.yours?.kind === 'reply' ? 'answered' : d.yours?.kind === 'due' ? 'due' : 'your call'}</span>
                      {d.title}
                    </span>
                    <span className="row-word">{d.word.text}</span>
                    <span className="row-age">{ago(d.yours?.since ?? d.updated_at)}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="also">
          {cut.answeredClosed.length > 0 && (
            <a className="also-item" href="#/shelf/answered">
              <b>{cut.answeredClosed.length}</b> answered and closed
            </a>
          )}
          {SHELVES.map((s) => {
            const n = cut.shelves[s.kind]?.length ?? 0
            return n ? (
              <a key={s.kind} className="also-item" href={`#/shelf/${s.kind}`} title={s.line}>
                <b>{n}</b> {s.title}
              </a>
            ) : null
          })}
          {cut.pinned.map((d) => (
            <a key={d.id} className="also-item also-pin" href={beadHref(d.id)} title="pinned, stays open">
              pinned: {d.title}
            </a>
          ))}
        </div>
      </Band>

      {cut.days.map((day, i) => (
        <Band
          key={day.day}
          tone="day"
          rail={
            <>
              <h2 className="rail-day">{day.label}</h2>
              <p className="rail-line">
                {new Date(`${day.day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })},{' '}
                {plural(day.beads.length, 'bead')} moved
              </p>
              {i === 0 && <p className="rail-hint">each line is the bead's latest word; its title sits under it</p>}
            </>
          }
        >
          <div className="grid">
            {day.beads
              .filter((d) => d.status !== 'closed')
              .map((d) => (
                <Tile key={d.id} d={d} fresh={fresh(d)} />
              ))}
          </div>
          <ClosedList beads={day.beads.filter((d) => d.status === 'closed')} />
        </Band>
      ))}

      <Band
        tone="quiet"
        rail={
          <>
            <p className="rail-n">{cut.quiet}</p>
            <h2 className="rail-h">quiet</h2>
          </>
        }
      >
        <p className="end">
          That is the week: {plural(moved, 'bead')} moved. {cut.quiet} open beads did not move in it, and they stay off the
          wall. Find one by <a href="#/homes">its home</a>, by <a href="#/pictures">a picture you remember</a>, or by
          typing a word from it into the search at the top.
        </p>
      </Band>
    </>
  )
}

/** a day's closed beads, one line each: done is news, but small news */
function ClosedList({ beads }: { beads: Dispatch[] }) {
  if (beads.length === 0) return null
  return (
    <div className="closed-list">
      <h3>Closed, {beads.length}</h3>
      <ul className="rows">
        {beads.map((d) => (
          <li key={d.id}>
            <a className="row" href={beadHref(d.id)}>
              <span className="row-title">
                <LaneMark d={d} /> {d.title}
              </span>
              <span className="row-word">{d.word.text}</span>
              <span className="row-age">{d.home?.title ?? ''}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

function HomesPage({ data, setOrder }: { data: WallData; setOrder: (ids: string[]) => void }) {
  const pics = useQuery({ queryKey: ['pictures'], queryFn: fetchPictures })
  const homes = useMemo(() => {
    const list = [...data.homes, { id: 'none', title: 'No home yet', lane: null }]
    return list
      .map((h) => {
        const beads = homeBeads(data.beads, h.id === 'none' ? null : h.id)
        const self = data.beads.find((b) => b.id === h.id) ?? null
        const want = beads.filter((b) => b.yours && ['reply', 'decide', 'due'].includes(b.yours.kind)).length
        const moved = beads.filter((b) => isFresh(b)).length
        const lastTouched = beads[0]?.updated_at ?? self?.updated_at ?? ''
        const pictures = (pics.data?.pictures ?? []).filter((p) =>
          h.id === 'none' ? false : p.home?.id === h.id || p.id === h.id,
        )
        return { ...h, beads, self, want, moved, lastTouched, pictures }
      })
      .filter((h) => h.beads.length > 0 || h.self)
      .sort((a, b) => (a.lastTouched < b.lastTouched ? 1 : -1))
  }, [data, pics.data])
  useEffect(() => setOrder(homes.flatMap((h) => (h.self ? [h.self.id] : []))), [homes, setOrder])
  return (
    <Band
      rail={
        <>
          <p className="rail-n">{homes.length}</p>
          <h2 className="rail-h">homes</h2>
          <p className="rail-line">every open bead lives in one; the most recently busy come first</p>
        </>
      }
    >
      <div className="homes">
        {homes.map((h) => (
          <a
            key={h.id}
            className="home"
            href={`#/home/${encodeURIComponent(h.id)}`}
            style={{ '--lane': h.lane?.color ?? 'var(--ink-3)' } as CSSProperties}
          >
            <span className="home-name">{h.title}</span>
            <span className="home-counts">
              {h.beads.length} open
              {h.moved > 0 && `, ${h.moved} moved this week`}
              {h.want > 0 && (
                <>
                  , <b className="home-want">{h.want} want you</b>
                </>
              )}
            </span>
            {h.beads[0] && (
              <span className="home-latest">
                <span className="home-latest-word">{h.beads[0].word.text}</span>
                <span className="home-latest-when">{ago(h.beads[0].updated_at)}</span>
              </span>
            )}
            {h.pictures.length > 0 && (
              <span className="home-strip">
                {h.pictures.slice(0, 5).map((p) => (
                  <img key={p.picture.src} src={thumb(p.picture.src, 240)} alt="" loading="lazy" />
                ))}
              </span>
            )}
          </a>
        ))}
      </div>
    </Band>
  )
}

function HomePage({ data, id, setOrder }: { data: WallData; id: string; setOrder: (ids: string[]) => void }) {
  const self = data.beads.find((b) => b.id === id) ?? null
  const beads = useMemo(() => homeBeads(data.beads, id === 'none' ? null : id), [data.beads, id])
  const lively = beads.filter((b) => isFresh(b) || (b.yours && ['reply', 'decide', 'due'].includes(b.yours.kind)))
  const quiet = beads.filter((b) => !lively.includes(b))
  useEffect(() => setOrder([...lively, ...quiet].map((b) => b.id)), [lively, quiet, setOrder])
  const title = self?.title ?? (id === 'none' ? 'No home yet' : id)
  return (
    <>
      <Band
        rail={
          <>
            <a className="rail-back" href="#/homes">
              all homes
            </a>
            <h2 className="rail-home">{title}</h2>
            <p className="rail-line">
              {beads.length} open, {lively.length} moved this week or want you
            </p>
            {self && (
              <a className="rail-link" href={beadHref(self.id)}>
                read the home's own bead
              </a>
            )}
          </>
        }
      >
        {self && self.word.source === 'comment' && (
          <p className="home-word">
            <LaneMark d={self} /> {self.word.text} <span className="quiet">({ago(self.word.at)})</span>
          </p>
        )}
        {lively.length > 0 ? (
          <div className="grid">
            {lively.map((d) => (
              <Tile key={d.id} d={d} showHome={false} fresh={fresh(d)} />
            ))}
          </div>
        ) : (
          <p className="quiet">Nothing here moved this week.</p>
        )}
      </Band>
      {quiet.length > 0 && (
        <Band
          tone="quiet"
          rail={
            <>
              <p className="rail-n">{quiet.length}</p>
              <h2 className="rail-h">quieter</h2>
              <p className="rail-line">untouched for a week or more, newest first</p>
            </>
          }
        >
          <ul className="rows">
            {quiet.map((d) => (
              <li key={d.id}>
                <a className="row" href={beadHref(d.id)}>
                  <span className="row-title">{d.title}</span>
                  <span className="row-word">{d.word.source === 'comment' ? d.word.text : 'no update yet'}</span>
                  <span className="row-age">
                    {d.yours ? `${d.yours.kind === 'try' ? 'ready to try' : d.yours.kind === 'talk' ? 'talk first' : d.yours.kind}, ` : ''}
                    {ago(d.updated_at)}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </Band>
      )}
    </>
  )
}

function PicturesPage({ setOrder }: { setOrder: (ids: string[]) => void }) {
  const { data, isLoading } = useQuery({ queryKey: ['pictures'], queryFn: fetchPictures })
  const [openOnly, setOpenOnly] = useState(false)
  const list = useMemo(
    () => (data?.pictures ?? []).filter((p) => !openOnly || p.status !== 'closed'),
    [data, openOnly],
  )
  useEffect(() => setOrder([...new Set(list.map((p) => p.id))]), [list, setOrder])
  const byMonth = useMemo(() => {
    const groups: { month: string; items: PictureEntry[] }[] = []
    for (const p of list) {
      const month = new Date(p.picture.at).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
      const last = groups.at(-1)
      if (last?.month === month) last.items.push(p)
      else groups.push({ month, items: [p] })
    }
    return groups
  }, [list])
  return (
    <Band
      rail={
        <>
          <p className="rail-n">{list.length}</p>
          <h2 className="rail-h">pictures</h2>
          <p className="rail-line">every screenshot and photo a bead names that is on this machine, newest first</p>
          <label className="rail-toggle">
            <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} /> open beads only
          </label>
        </>
      }
    >
      {isLoading && <p className="loading">finding pictures…</p>}
      {byMonth.map((g) => (
        <div key={g.month} className="sheet-month">
          <h3 className="month">{g.month}</h3>
          <div className="contact">
            {g.items.map((p) => (
              <a key={p.picture.src} className={`shot ${p.status === 'closed' ? 'is-closed' : ''}`} href={beadHref(p.id)}>
                <img src={thumb(p.picture.src, 480)} alt={p.picture.ref} loading="lazy" />
                <span className="shot-cap">
                  <span className="shot-title">{p.title}</span>
                  <span className="shot-meta">
                    {p.home?.title ?? 'no home'}, {when(p.picture.at)}
                    {p.status === 'closed' ? ', closed' : ''}
                  </span>
                </span>
              </a>
            ))}
          </div>
        </div>
      ))}
    </Band>
  )
}

function ShelfPage({
  data,
  kind,
  seen,
  setOrder,
}: {
  data: WallData
  kind: string
  seen: ReadonlySet<string>
  setOrder: (ids: string[]) => void
}) {
  const cut = useMemo(() => cutWall(data.beads, seen), [data.beads, seen])
  const shelf = SHELVES.find((s) => s.kind === kind)
  const list = kind === 'answered' ? cut.answeredClosed : (cut.shelves[kind] ?? [])
  useEffect(() => setOrder(list.map((d) => d.id)), [list, setOrder])
  const title = kind === 'answered' ? 'answered and closed' : (shelf?.title ?? kind)
  const line =
    kind === 'answered' ? 'an agent answered your note and the bead closed; open one to mark it read' : (shelf?.line ?? '')
  return (
    <Band
      rail={
        <>
          <a className="rail-back" href="#/">
            the wall
          </a>
          <p className="rail-n">{list.length}</p>
          <h2 className="rail-h">{title}</h2>
          <p className="rail-line">{line}</p>
        </>
      }
    >
      {list.length === 0 ? (
        <p className="quiet">Nothing on this shelf.</p>
      ) : (
        <div className="grid">
          {list.map((d) => (
            <Tile key={d.id} d={d} fresh={fresh(d)} />
          ))}
        </div>
      )}
    </Band>
  )
}

/** lowercase with diacritics stripped one unit at a time, so indexes match the source (as search.ts folds) */
function fold(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    out += (ch.normalize('NFD')[0] ?? ch).toLowerCase()[0] ?? ch
  }
  return out
}

/** marks every place a search term matched, čert found by cert included */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const folded = fold(text)
  const marks: [number, number][] = []
  for (const term of terms) {
    if (!term) continue
    for (let at = folded.indexOf(term); at >= 0; at = folded.indexOf(term, at + term.length)) marks.push([at, at + term.length])
  }
  marks.sort((a, b) => a[0] - b[0])
  const out: ReactNode[] = []
  let from = 0
  for (const [start, end] of marks) {
    if (start < from) continue
    out.push(text.slice(from, start), <mark key={start}>{text.slice(start, end)}</mark>)
    from = end
  }
  out.push(text.slice(from))
  return <>{out}</>
}

const FIELD_WORD: Record<string, string> = {
  id: 'the id',
  title: 'the title',
  description: 'the description',
  notes: 'the notes',
  comment: 'a comment',
}

function SearchPage({ q, setOrder }: { q: string; setOrder: (ids: string[]) => void }) {
  const { data, isFetching } = useQuery({ queryKey: ['search', q], queryFn: () => fetchSearch(q), placeholderData: (p) => p })
  useEffect(() => setOrder((data?.hits ?? []).map((h) => h.dispatch.id)), [data, setOrder])
  const open = (data?.hits ?? []).filter((h) => h.dispatch.status !== 'closed')
  const closed = (data?.hits ?? []).filter((h) => h.dispatch.status === 'closed')
  const tiles = (hits: typeof open) => (
    <div className="grid">
      {hits.map((h) => (
        <Tile
          key={h.dispatch.id}
          d={h.dispatch}
          extra={
            h.field !== 'title' && h.field !== 'id' ? (
              <span className="tile-excerpt">
                <span className="tile-excerpt-where">found in {FIELD_WORD[h.field] ?? h.field}: </span>
                <Highlight text={h.excerpt} terms={data?.terms ?? []} />
              </span>
            ) : null
          }
        />
      ))}
    </div>
  )
  return (
    <>
      <Band
        rail={
          <>
            <p className="rail-n">{data?.total ?? '…'}</p>
            <h2 className="rail-h">{data?.total === 1 ? 'match' : 'matches'}</h2>
            <p className="rail-line">
              for “{q}”{isFetching ? ', looking…' : ''}; open beads first, closed and parked ones below
            </p>
          </>
        }
      >
        {data && data.total === 0 && <p className="quiet">No bead mentions that. Try a shorter word, or a name.</p>}
        {tiles(open)}
      </Band>
      {closed.length > 0 && (
        <Band
          tone="quiet"
          rail={
            <>
              <p className="rail-n">{closed.length}</p>
              <h2 className="rail-h">closed</h2>
            </>
          }
        >
          {tiles(closed)}
        </Band>
      )}
    </>
  )
}
