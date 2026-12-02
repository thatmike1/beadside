// search results, open beads and done ones side by side, the matched words marked
import type { ReactNode } from 'react'
import { useSearch } from '../api'
import type { SearchHitView } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { ago, fold, plural } from '../format'
import type { Model } from '../model'

export function SearchView({ query, model, selected, onOpen }: { query: string; model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const { data, isFetching, error } = useSearch(query)
  if (error) return <p className="error">Search failed: {error.message}</p>
  if (!data) return <p className="quiet search-wait">Searching…</p>
  const hits = data.hits.filter((hit) => model.byId.has(hit.id))
  const open = hits.filter((hit) => model.byId.get(hit.id)!.status !== 'closed')
  const done = hits.filter((hit) => model.byId.get(hit.id)!.status === 'closed')
  const column = (title: string, note: string, list: SearchHitView[]) => (
    <section className="search-column">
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
          bead={model.byId.get(hit.id)!}
          model={model}
          selected={selected === hit.id}
          onOpen={onOpen}
          body={<Excerpt hit={hit} terms={data.terms} />}
        />
      ))}
    </section>
  )
  return (
    <div className={`search-view ${isFetching ? 'fetching' : ''}`}>
      <p className="search-summary">
        {data.total === 0 ? (
          <>Nothing matches “{data.query}”. Try fewer words, or a word from a comment.</>
        ) : (
          <>
            {plural(data.total, 'bead')} mention “{data.query}”{data.total > hits.length ? `, the best ${hits.length} shown` : ''}. Ids,
            titles, descriptions and every comment are searched.
          </>
        )}
      </p>
      {data.total > 0 && (
        <div className="search-columns">
          {column('Open', 'still in play', open)}
          {column('Done', 'closed beads, in case it is one of these', done)}
        </div>
      )}
    </div>
  )
}

const FIELD_WORD: Record<SearchHitView['field'], string> = {
  id: 'the id',
  title: 'the title',
  description: 'the description',
  notes: 'the notes',
  comment: 'a comment',
}

function Excerpt({ hit, terms }: { hit: SearchHitView; terms: string[] }) {
  return (
    <span className="row-state excerpt">
      <span className="where">
        In {FIELD_WORD[hit.field]}
        {hit.comment ? ` by ${hit.comment.name}, ${ago(hit.comment.at)}` : ''}:{' '}
      </span>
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
