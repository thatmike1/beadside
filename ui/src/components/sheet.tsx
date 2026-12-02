// the reading sheet: one bead, latest word first, pictures next, the earlier thread folded to
// headlines, and what the bead is for at the end. writes stay clickable and come back unsaved.

import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { fetchBead, thumb, write, type CommentView, type Detail, type Picture } from '../api'
import { ago, when } from '../model'
import { beadHref } from '../route'
import { MarkdownText } from './markdown'
import { LaneMark } from './tile'

const STATUS_WORD: Record<string, string> = {
  open: 'open',
  in_progress: 'in progress',
  blocked: 'blocked',
  deferred: 'snoozed',
  pinned: 'pinned',
  closed: 'closed',
}

function firstLine(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find((l) => l && !/^[0-9a-f-]{20,}:?$/i.test(l)) ?? ''
  return line.replace(/[*_`#>]/g, '').slice(0, 220)
}

function Earlier({ c, picture }: { c: CommentView; picture: (ref: string) => string | null }) {
  const [open, setOpen] = useState(false)
  return (
    <li className={`earlier ${open ? 'is-open' : ''}`}>
      <button type="button" className="earlier-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className={`earlier-by by-${c.by.kind}`}>{c.by.self ? 'you' : c.by.name}</span>
        <span className="earlier-when">{when(c.at)}</span>
        {!open && <span className="earlier-line">{firstLine(c.text)}</span>}
      </button>
      {open && <MarkdownText className="earlier-body" text={c.text} picture={picture} />}
    </li>
  )
}

export function Sheet({
  id,
  onClose,
  onStep,
  toast,
}: {
  id: string
  onClose: () => void
  onStep: (delta: number) => void
  toast: (message: string) => void
}) {
  const { data, error, isLoading } = useQuery({ queryKey: ['bead', id], queryFn: () => fetchBead(id) })
  const [light, setLight] = useState<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
    setLight(null)
  }, [id])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA)$/.test(e.target.tagName)
      if (e.key === 'Escape') {
        if (light !== null) setLight(null)
        else if (typing) (e.target as HTMLElement).blur()
        else onClose()
        return
      }
      if (typing) return
      if (light !== null && data) {
        if (e.key === 'ArrowRight') setLight((light + 1) % data.pictures.length)
        if (e.key === 'ArrowLeft') setLight((light - 1 + data.pictures.length) % data.pictures.length)
        return
      }
      if (e.key === 'j' || e.key === 'ArrowDown' && e.altKey) onStep(1)
      if (e.key === 'k' || e.key === 'ArrowUp' && e.altKey) onStep(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [light, data, onClose, onStep])

  return (
    <div className="sheet-wrap" role="dialog" aria-modal="true" aria-label="bead">
      <button type="button" className="sheet-backdrop" aria-label="close" onClick={onClose} />
      <div className="sheet" ref={scroller}>
        <div className="sheet-bar">
          <button type="button" className="sheet-close" onClick={onClose}>
            close <kbd>esc</kbd>
          </button>
          <span className="sheet-step">
            <button type="button" onClick={() => onStep(-1)}>
              previous <kbd>k</kbd>
            </button>
            <button type="button" onClick={() => onStep(1)}>
              next <kbd>j</kbd>
            </button>
          </span>
        </div>
        {isLoading && <p className="sheet-loading">reading {id}…</p>}
        {error && <p className="sheet-loading">could not read {id}: {String((error as Error).message)}</p>}
        {data && <SheetBody d={data} toast={toast} onLight={setLight} />}
      </div>
      {data && light !== null && data.pictures[light] && (
        <Lightbox pictures={data.pictures} index={light} onClose={() => setLight(null)} onMove={setLight} />
      )}
    </div>
  )
}

function SheetBody({ d, toast, onLight }: { d: Detail; toast: (m: string) => void; onLight: (i: number) => void }) {
  const b = d.dispatch
  const [latest, ...earlier] = d.comments
  const pictureFor = useMemo(() => {
    const map = new Map(d.pictures.map((p) => [p.ref, p.src]))
    return (ref: string) => map.get(ref) ?? map.get(ref.replace(/^\.?\//, '')) ?? null
  }, [d.pictures])
  const latestRest = latest ? restOf(latest.text, b.word.text) : ''
  const [descOpen, setDescOpen] = useState(d.comments.length === 0)

  return (
    <article className="read" style={{ '--lane': b.lane?.color ?? 'var(--ink-2)' } as CSSProperties}>
      <div className="read-main">
        <p className="read-kick">
          <LaneMark d={b} />
          {b.home ? (
            <a href={`#/home/${encodeURIComponent(b.home.id)}`}>{b.home.title}</a>
          ) : (
            <span>{b.type === 'epic' ? 'a home' : 'no home'}</span>
          )}
          <span className={`read-status st-${b.status}`}>{STATUS_WORD[b.status] ?? b.status}</span>
          <button type="button" className="read-id" title="copy the id" onClick={() => copy(b.id, toast)}>
            {b.short}
          </button>
        </p>
        <h1 className="read-title">{b.title}</h1>

        <section className="read-latest">
          <p className="read-latest-by">
            {b.word.source === 'comment' ? (
              <>
                latest word from <b>{b.word.by?.self ? 'you' : b.word.by?.name}</b>, {when(b.word.at)}
                <span className="read-age"> ({ago(b.word.at)})</span>
              </>
            ) : (
              'nobody has written on it yet; this is how it was filed'
            )}
          </p>
          <p className={`read-word ${b.word.text.length > 130 ? 'is-long' : ''}`}>{b.word.text}</p>
          {latest && latestRest && <MarkdownText className="read-rest" text={latestRest} picture={pictureFor} />}
          {b.status === 'closed' && b.close_reason && b.close_reason !== 'Closed' && (
            <p className="read-closed">closed {b.closed_at ? when(b.closed_at) : ''}: {b.close_reason}</p>
          )}
        </section>

        {d.pictures.length > 0 && (
          <section className="read-pics">
            {d.pictures.map((p, i) => (
              <button type="button" key={p.src} className={`read-pic ${i === 0 ? 'is-lead' : ''}`} onClick={() => onLight(i)}>
                <img src={i === 0 ? p.src : thumb(p.src, 480)} alt={p.ref} loading="lazy" />
                <span className="read-pic-cap">{p.ref.split('/').pop()}</span>
              </button>
            ))}
          </section>
        )}
        {d.missing.length > 0 && (
          <p className="read-missing">
            {d.missing.length === 1 ? 'One picture it names is' : `${d.missing.length} pictures it names are`} not on
            this machine: {d.missing.slice(0, 6).join(', ')}
            {d.missing.length > 6 ? ', …' : ''}
          </p>
        )}

        {earlier.length > 0 && (
          <section className="read-earlier">
            <h2>Earlier, newest first</h2>
            <ol>
              {earlier.map((c) => (
                <Earlier key={c.id} c={c} picture={pictureFor} />
              ))}
            </ol>
          </section>
        )}

        <section className="read-what">
          <button type="button" className="read-what-head" onClick={() => setDescOpen(!descOpen)} aria-expanded={descOpen}>
            <h2>What it was filed as</h2>
            <span>{descOpen ? 'fold' : `opened ${when(b.created_at)}, read the description`}</span>
          </button>
          {descOpen && (
            <>
              {d.description ? <MarkdownText text={d.description} picture={pictureFor} /> : <p className="quiet">no description</p>}
              {d.acceptance && (
                <>
                  <h3>Done when</h3>
                  <MarkdownText text={d.acceptance} />
                </>
              )}
              {d.notes && (
                <>
                  <h3>Notes</h3>
                  <MarkdownText text={d.notes} picture={pictureFor} />
                </>
              )}
            </>
          )}
        </section>
      </div>

      <aside className="read-side">
        <NoteBox id={b.id} toast={toast} />
        <Actions d={d} toast={toast} />
        {d.tryKit && <TryKitView d={d} toast={toast} />}
        {d.children.length > 0 && (
          <section className="side-block">
            <h2>{b.type === 'epic' ? `Lives here, ${d.children.filter((c) => c.status !== 'closed').length} open` : 'Children'}</h2>
            <ul className="side-list">
              {d.children
                .filter((c) => c.status !== 'closed')
                .slice(0, 30)
                .map((c) => (
                  <li key={c.id}>
                    <a href={beadHref(c.id)}>{c.title}</a>
                  </li>
                ))}
            </ul>
            {b.type === 'epic' && <a className="side-more" href={`#/home/${encodeURIComponent(b.id)}`}>open the home</a>}
          </section>
        )}
        {d.links.length > 0 && (
          <section className="side-block">
            <h2>Linked</h2>
            <ul className="side-list">
              {d.links.map((l) => (
                <li key={`${l.type}-${l.id}`}>
                  <span className="side-rel">{linkWord(l.type, l.outgoing)}</span> <a href={beadHref(l.id)}>{l.title}</a>
                  {l.status === 'closed' && <span className="side-closed"> (closed)</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="side-block side-facts">
          <h2>Facts</h2>
          <dl>
            <dt>status</dt>
            <dd>{STATUS_WORD[b.status]}</dd>
            <dt>priority</dt>
            <dd>p{b.priority}</dd>
            <dt>kind</dt>
            <dd>{b.type}</dd>
            <dt>labels</dt>
            <dd>{b.labels.join(', ') || 'none'}</dd>
            <dt>opened</dt>
            <dd>{when(b.created_at)}</dd>
            <dt>touched</dt>
            <dd>{when(b.updated_at)}</dd>
            {b.due_at && (
              <>
                <dt>due</dt>
                <dd>{when(b.due_at)}</dd>
              </>
            )}
            <dt>id</dt>
            <dd>{b.id}</dd>
          </dl>
        </section>
      </aside>
    </article>
  )
}

/** inline markdown to plain text, the way the server cut the headline */
function plainish(line: string): string {
  return line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

/** the latest comment minus its headline sentence, so the headline is not read twice */
function restOf(text: string, headline: string): string {
  const cut = headline.endsWith('…')
  const head = headline.replace(/…$/, '')
  const key = head.slice(0, 25)
  const lines = text.split('\n')
  const at = lines.findIndex((l) => plainish(l).includes(key))
  if (at < 0) return text
  const line = plainish(lines[at]!)
  const remaining = line.slice(line.indexOf(key) + head.length).replace(/^[.!?]?\s*/, '')
  return [remaining ? (cut ? `…${remaining}` : remaining) : '', ...lines.slice(at + 1)].join('\n').trim()
}

function linkWord(type: string, outgoing: boolean): string {
  switch (type) {
    case 'blocks':
      return outgoing ? 'waits on' : 'blocks'
    case 'supersedes':
      return outgoing ? 'replaces' : 'replaced by'
    case 'duplicates':
      return outgoing ? 'duplicates' : 'duplicated by'
    case 'discovered-from':
      return outgoing ? 'found while doing' : 'led to'
    default:
      return 'related to'
  }
}

function copy(text: string, toast: (m: string) => void) {
  void navigator.clipboard?.writeText(text).then(
    () => toast(`copied ${text}`),
    () => toast(text),
  )
}

function NoteBox({ id, toast }: { id: string; toast: (m: string) => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setText(''), [id])
  const send = async () => {
    if (!text.trim()) return
    setBusy(true)
    const result = await write(`/api/bead/${encodeURIComponent(id)}/note`, { text })
    setBusy(false)
    toast(result.saved ? 'note sent' : result.message)
  }
  return (
    <section className="side-block note">
      <h2>Leave a note</h2>
      <textarea
        value={text}
        placeholder="the next session that opens this bead reads it first"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
        }}
        rows={4}
      />
      <button type="button" className="btn btn--ink" disabled={busy || !text.trim()} onClick={() => void send()}>
        Send note <kbd>ctrl enter</kbd>
      </button>
    </section>
  )
}

function Actions({ d, toast }: { d: Detail; toast: (m: string) => void }) {
  const id = encodeURIComponent(d.dispatch.id)
  if (d.dispatch.status === 'closed') return null
  const run = async (path: string, done: string) => {
    const result = await write(path)
    toast(result.saved ? done : result.message)
  }
  return (
    <section className="side-block actions">
      <button type="button" className="btn" onClick={() => void run(`/api/bead/${id}/close`, 'closed')}>
        Close it
      </button>
      <button type="button" className="btn" onClick={() => void run(`/api/bead/${id}/snooze`, 'snoozed for four weeks')}>
        Snooze four weeks
      </button>
    </section>
  )
}

function TryKitView({ d, toast }: { d: Detail; toast: (m: string) => void }) {
  const kit = d.tryKit!
  const id = encodeURIComponent(d.dispatch.id)
  const verdict = async (result: string) => {
    const r = await write(`/api/bead/${id}/verdict`, { result })
    toast(r.saved ? 'verdict saved' : r.message)
  }
  return (
    <section className="side-block trykit">
      <h2>Try it{kit.app ? ` in ${kit.app}` : ''}</h2>
      {kit.expect && <p>{kit.expect}</p>}
      {kit.steps && kit.steps.length > 0 && (
        <ol>
          {kit.steps.map((s) => (
            <li key={s.id}>{s.title}</li>
          ))}
        </ol>
      )}
      {kit.last && <p className="quiet">last check {when(kit.last.at)}: {kit.last.result}</p>}
      <div className="trykit-verdicts">
        <button type="button" className="btn btn--ink" onClick={() => void verdict('works')}>
          Works
        </button>
        <button type="button" className="btn" onClick={() => void verdict('broken')}>
          Still broken
        </button>
        <button type="button" className="btn" onClick={() => void verdict('cant')}>
          Couldn't check
        </button>
      </div>
    </section>
  )
}

function Lightbox({
  pictures,
  index,
  onClose,
  onMove,
}: {
  pictures: Picture[]
  index: number
  onClose: () => void
  onMove: (i: number) => void
}) {
  const p = pictures[index]!
  return (
    <div className="lightbox" onClick={onClose}>
      <img src={p.src} alt={p.ref} onClick={(e) => e.stopPropagation()} />
      <p className="lightbox-cap">
        {p.ref} {pictures.length > 1 && `(${index + 1} of ${pictures.length}, arrows move)`}
      </p>
      {pictures.length > 1 && (
        <>
          <button
            type="button"
            className="lightbox-nav prev"
            onClick={(e) => {
              e.stopPropagation()
              onMove((index - 1 + pictures.length) % pictures.length)
            }}
          >
            previous
          </button>
          <button
            type="button"
            className="lightbox-nav next"
            onClick={(e) => {
              e.stopPropagation()
              onMove((index + 1) % pictures.length)
            }}
          >
            next
          </button>
        </>
      )}
    </div>
  )
}
