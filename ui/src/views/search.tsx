// search results, open beads and done ones side by side, the matched words marked. each result
// says where it matched, and the counts above them narrow the results to one place: only the
// titles, only the comments. the arrow keys walk the results from the box and enter opens one, so
// typing never has to stop
import { AlignLeft, Hash, MessageSquare, NotebookPen, Type } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { useSearch } from '../api'
import type { SearchHitView } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { ago, fold, plural } from '../format'
import type { Model } from '../model'

const BOX = 'search-box'
const rowId = (id: string) => `hit-${id}`

export function SearchView({ query, model, selected, onOpen }: { query: string; model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const { data, isFetching, error } = useSearch(query)
  const [active, setActive] = useState(-1)
  const [only, setOnly] = useState<Field | null>(null)
  const found = data ? data.hits.filter((hit) => model.byId.has(hit.id)) : []
  // a field picked for words that no longer match there shows everything again
  const narrowed = only !== null && found.some((hit) => hit.field === only)
  const hits = narrowed ? found.filter((hit) => hit.field === only) : found
  const open = hits.filter((hit) => model.byId.get(hit.id)!.status !== 'closed')
  const done = hits.filter((hit) => model.byId.get(hit.id)!.status === 'closed')
  const order = [...open, ...done].map((hit) => hit.id)
  const orderKey = order.join(' ')
  const activeId = active >= 0 ? (order[active] ?? null) : null

  // new results: nothing is picked until an arrow is pressed
  useEffect(() => setActive(-1), [orderKey])
  // new words start from every match again
  useEffect(() => setOnly(null), [query])

  // the box keeps focus; the arrows move a highlight through the results
  useEffect(() => {
    const box = document.getElementById(BOX) as HTMLInputElement | null
    if (!box) return
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || !order.length) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive((at) => (at < 0 ? (step > 0 ? 0 : order.length - 1) : (at + step + order.length) % order.length))
      } else if (event.key === 'Enter' && activeId) {
        event.preventDefault()
        onOpen(activeId)
      }
    }
    box.addEventListener('keydown', onKey)
    return () => box.removeEventListener('keydown', onKey)
  }, [orderKey, activeId, onOpen, order.length])

  // the box points at the highlighted row, and the row scrolls into view
  useEffect(() => {
    const box = document.getElementById(BOX)
    if (!box) return
    if (activeId) {
      box.setAttribute('aria-activedescendant', rowId(activeId))
      document.getElementById(rowId(activeId))?.scrollIntoView({ block: 'nearest' })
    } else box.removeAttribute('aria-activedescendant')
    return () => box.removeAttribute('aria-activedescendant')
  }, [activeId])

  if (error) return <p className="error">Search failed: {error.message}</p>
  if (!data) return <p className="quiet search-wait">Searching…</p>

  const column = (title: string, note: string, list: SearchHitView[]) => (
    <section className="search-column" role="group" aria-label={title}>
      <header className="section-head">
        <h2>
          {title} <span className="group-count">{list.length}</span>
        </h2>
        <p className="takeaway">{note}</p>
      </header>
      {list.length === 0 && <p className="quiet">None here.</p>}
      {list.map((hit) => (
        <BeadRow
          key={hit.id}
          id={rowId(hit.id)}
          active={hit.id === activeId}
          bead={model.byId.get(hit.id)!}
          model={model}
          selected={selected === hit.id}
          onOpen={onOpen}
          titleText={mark(model.byId.get(hit.id)!.title, data.terms)}
          body={<Excerpt hit={hit} terms={data.terms} />}
        />
      ))}
    </section>
  )
  return (
    <div className={`search-view ${isFetching ? 'fetching' : ''}`} id="search-results">
      <div className="search-summary">
        {data.total === 0 ? (
          <p>
            Nothing matches <q className="search-q">{data.query}</q>. Try fewer words, or a word from a comment.
          </p>
        ) : (
          <>
            <p className="search-count">
              <b>{plural(data.total, 'bead')}</b> {data.total === 1 ? 'mentions' : 'mention'} <q className="search-q">{data.query}</q>
              {data.total > found.length ? `, the best ${found.length} shown` : ''}
            </p>
            <Where hits={found} only={narrowed ? only : null} onPick={(field) => setOnly((now) => (now === field ? null : field))} />
            <p className="search-keys">
              <kbd>↑</kbd>
              <kbd>↓</kbd> to move, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to clear
            </p>
          </>
        )}
      </div>
      {data.total > 0 && (
        <div className="search-columns">
          {column('Open', 'still in play', open)}
          {column('Done', 'closed beads, in case it is one of these', done)}
        </div>
      )}
    </div>
  )
}

type Field = SearchHitView['field']

const FIELD: Record<Field, { word: string; many: string; Icon: typeof Type }> = {
  title: { word: 'title', many: 'titles', Icon: Type },
  description: { word: 'description', many: 'descriptions', Icon: AlignLeft },
  comment: { word: 'comment', many: 'comments', Icon: MessageSquare },
  notes: { word: 'notes', many: 'notes', Icon: NotebookPen },
  id: { word: 'id', many: 'ids', Icon: Hash },
}
const FIELD_ORDER: Field[] = ['title', 'description', 'comment', 'notes', 'id']

/**
 * where the results matched, as a row of counts: 6 in titles, 15 in comments. each count is a
 * toggle that shows only the results matched there; pressing it again shows them all. a press
 * leaves the focus in the search box, so the arrows and typing carry on
 */
function Where({ hits, only, onPick }: { hits: SearchHitView[]; only: Field | null; onPick: (field: Field) => void }) {
  const counts = new Map<Field, number>()
  for (const hit of hits) counts.set(hit.field, (counts.get(hit.field) ?? 0) + 1)
  const fields = FIELD_ORDER.filter((f) => counts.get(f))
  if (!fields.length) return null
  // one place only: nothing to narrow, so the count stays a plain label
  if (fields.length === 1) {
    const field = fields[0]!
    return (
      <p className="search-where">
        <span className={`field f-${field}`}>
          <WhereLabel field={field} n={counts.get(field)!} />
        </span>
      </p>
    )
  }
  return (
    <div className={`search-where ${only ? 'narrowed' : ''}`} role="group" aria-label="Show only the results matched in">
      {fields.map((field) => (
        <button
          key={field}
          type="button"
          className={`field f-${field} where-pick`}
          aria-pressed={only === field}
          title={only === field ? 'Show every match again' : `Show only the matches in ${FIELD[field].many}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(field)}
        >
          <WhereLabel field={field} n={counts.get(field)!} />
        </button>
      ))}
      {only && (
        <button type="button" className="where-all" onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(only)}>
          show all {hits.length}
        </button>
      )}
    </div>
  )
}

function WhereLabel({ field, n }: { field: Field; n: number }) {
  const { Icon } = FIELD[field]
  return (
    <>
      <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
      {n} in {n === 1 ? (field === 'notes' ? 'the notes' : `a ${FIELD[field].word}`) : FIELD[field].many}
    </>
  )
}

function Excerpt({ hit, terms }: { hit: SearchHitView; terms: string[] }) {
  const { Icon } = FIELD[hit.field]
  return (
    <span className="row-state excerpt">
      <span className={`field f-${hit.field}`}>
        <Icon size={12} strokeWidth={2.5} aria-hidden="true" />
        {hit.field === 'comment' && hit.comment ? `${hit.comment.name}, ${ago(hit.comment.at)}` : FIELD[hit.field].word}
      </span>{' '}
      {mark(hit.excerpt, terms)}
    </span>
  )
}

/** wraps every occurrence of a term in <mark>, matching without case or accents */
export function mark(text: string, terms: string[]): ReactNode[] {
  if (!terms.length || !text) return [text]
  const folded = fold(text)
  const ranges: [number, number][] = []
  for (const term of terms) {
    let at = folded.indexOf(term)
    while (at >= 0 && term) {
      ranges.push([at, at + term.length])
      at = folded.indexOf(term, at + term.length)
    }
  }
  ranges.sort((a, b) => a[0] - b[0])
  const out: ReactNode[] = []
  let from = 0
  for (const [start, end] of ranges) {
    if (start < from) continue
    if (start > from) out.push(text.slice(from, start))
    out.push(<mark key={start}>{text.slice(start, end)}</mark>)
    from = end
  }
  if (from < text.length) out.push(text.slice(from))
  return out
}
