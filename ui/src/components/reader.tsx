// the open bead: its latest state first, then what it is, its pictures, what it asks of you, a
// note box, and the rest of its story below. anything that opens says so with a chevron and how
// much more there is, and grows open instead of jumping
import { ChevronDown } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pictureUrl, useDetail, write, type WriteResult } from '../api'
import type { BeadDetail, CommentView, LinkView } from '../board-types'
import { ago, fullDate, plural } from '../format'
import { WAIT_COPY, type Model } from '../model'
import { HomeIcon } from '../home-mark'
import { useLightbox } from './lightbox'
import { MarkdownText } from './markdown'

export function Reader({
  id,
  model,
  onClose,
  onOpen,
  onHome,
}: {
  id: string
  model: Model
  onClose: () => void
  onOpen: (id: string) => void
  onHome: (id: string) => void
}) {
  const { data, error, isLoading } = useDetail(id)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
  }, [id])
  const summary = model.byId.get(id)

  return (
    <aside className="reader" aria-label="bead">
      <div className="reader-scroll" ref={scroller}>
        <ReaderTop id={id} model={model} onClose={onClose} onHome={onHome} />
        {summary && <h1 className="reader-title">{summary.title}</h1>}
        {isLoading && !data && <p className="quiet">Reading the bead…</p>}
        {error && <p className="error">Could not read this bead: {error.message}</p>}
        {data && <ReaderBody key={id} detail={data} model={model} onOpen={onOpen} onHome={onHome} />}
      </div>
    </aside>
  )
}

function ReaderTop({ id, model, onClose, onHome }: { id: string; model: Model; onClose: () => void; onHome: (id: string) => void }) {
  const bead = model.byId.get(id)
  const home = model.homeOf(id)
  const lane = model.laneOf(home?.lane ?? bead?.lane ?? null)
  const [copied, setCopied] = useState(false)
  return (
    <div className="reader-top">
      <div className="crumbs">
        {lane && (
          <span className="lane-mark" style={{ color: `var(--lane-${lane.label})` }}>
            {lane.label}
          </span>
        )}
        {home && home.id !== id && (
          <button type="button" className="crumb-home" style={{ color: home.mark.color }} onClick={() => onHome(home.id)}>
            <HomeIcon mark={home.mark} size="small" />
            {home.title}
          </button>
        )}
        {bead && (bead.children > 0 || bead.type === 'epic') && (
          <button type="button" className="link" onClick={() => onHome(id)}>
            Open as a home
          </button>
        )}
      </div>
      <div className="reader-tools">
        {bead && (
          <button
            type="button"
            className="id"
            title="copy the full id"
            onClick={() => {
              void navigator.clipboard?.writeText(bead.id)
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            }}
          >
            {copied ? 'copied' : bead.short}
          </button>
        )}
        <button type="button" className="close" onClick={onClose} aria-label="close the bead (Esc)">
          Close
        </button>
      </div>
    </div>
  )
}

function ReaderBody({
  detail,
  model,
  onOpen,
  onHome,
}: {
  detail: BeadDetail
  model: Model
  onOpen: (id: string) => void
  onHome: (id: string) => void
}) {
  const { summary } = detail
  const lightbox = useLightbox()
  const showPicture = (key: string) => {
    const index = detail.pictures.findIndex((p) => p.key === key)
    lightbox.show(detail.pictures, Math.max(0, index), summary.title, null)
  }
  const latest = detail.comments.at(-1) ?? null
  const earlier = detail.comments.slice(0, -1).reverse()
  const copy = summary.wait ? WAIT_COPY[summary.wait] : null

  return (
    <div className="reader-grid">
      <div className="reader-main">
        <div className="reader-facts">
          {copy && <span className={`tape w-${summary.wait}`}>{copy.tape}</span>}
          <span>{statusSentence(detail)}</span>
        </div>

        <section className="now">
          {latest ? (
            <Latest comment={latest} detail={detail} onPicture={showPicture} />
          ) : (
            <>
              <p className="now-who">No updates yet</p>
              {!detail.description && <p className="now-headline">The bead has no description either.</p>}
            </>
          )}
        </section>

        {detail.description && (
          <section className="what">
            <h2>What it is</h2>
            <Clamp>
              <MarkdownText text={detail.description} refs={detail.refs} onPicture={showPicture} />
            </Clamp>
          </section>
        )}

        <div className="pics-inline">
          <PictureBlock detail={detail} onPicture={showPicture} />
        </div>

        {detail.ask && <AskBlock detail={detail} />}
        {detail.tryKit && <TryBlock detail={detail} />}

        <NoteBox detail={detail} />

        {(detail.notes || detail.design || detail.acceptance) && (
          <Fold title="Notes, design and acceptance">
            {detail.notes && <MarkdownText text={detail.notes} refs={detail.refs} onPicture={showPicture} />}
            {detail.design && <MarkdownText text={detail.design} refs={detail.refs} onPicture={showPicture} />}
            {detail.acceptance && <MarkdownText text={detail.acceptance} refs={detail.refs} onPicture={showPicture} />}
          </Fold>
        )}

        {earlier.length > 0 && (
          <section className="history">
            <h2>Earlier updates</h2>
            <p className="takeaway">
              {plural(earlier.length, 'update')} before the latest, newest first. The ones with a chevron open.
            </p>
            {earlier.map((comment) => (
              <EarlierComment key={comment.id} comment={comment} detail={detail} onPicture={showPicture} />
            ))}
          </section>
        )}
      </div>

      <div className="reader-side">
        <div className="pics-side">
          <PictureBlock detail={detail} onPicture={showPicture} />
        </div>
        <Links links={detail.links} model={model} onOpen={onOpen} onHome={onHome} />
        <ReaderActions detail={detail} />
        <p className="quiet small facts">
          Filed {fullDate(summary.created)}
          {summary.closed ? `, done ${fullDate(summary.closed)}` : ''}. Labels: {summary.labels.join(', ') || 'none'}.
        </p>
      </div>
    </div>
  )
}

function PictureBlock({ detail, onPicture }: { detail: BeadDetail; onPicture: (key: string) => void }) {
  return (
    <>
    {detail.pictures.length > 0 && (
      <section className="pictures">
        <h2>Pictures</h2>
        <div className="picture-hero">
          <button type="button" onClick={() => onPicture(detail.pictures[0]!.key)}>
            <img src={pictureUrl(detail.pictures[0]!.key, 960)} alt={detail.pictures[0]!.name} />
          </button>
          <span className="caption">
            {detail.pictures[0]!.name}, from the {detail.pictures[0]!.from} {ago(detail.pictures[0]!.at)}
          </span>
        </div>
        {detail.pictures.length > 1 && (
          <div className="picture-strip">
            {detail.pictures.slice(1, 13).map((picture) => (
              <button key={picture.key} type="button" onClick={() => onPicture(picture.key)} title={picture.name}>
                <img src={pictureUrl(picture.key, 240)} alt={picture.name} loading="lazy" />
              </button>
            ))}
            {detail.pictures.length > 13 && (
              <button type="button" className="more-pictures" onClick={() => onPicture(detail.pictures[13]!.key)}>
                +{detail.pictures.length - 13}
              </button>
            )}
          </div>
        )}
        {detail.missing.length > 0 && (
          <p className="quiet small" title={detail.missing.join('\n')}>
            {plural(detail.missing.length, 'more picture')} named in the text {detail.missing.length === 1 ? 'is' : 'are'} not on this
            machine
          </p>
        )}
      </section>
    )}
    {detail.pictures.length === 0 && detail.missing.length > 0 && (
      <p className="quiet small" title={detail.missing.join('\n')}>
        The text names {plural(detail.missing.length, 'picture')} that {detail.missing.length === 1 ? 'is' : 'are'} not on this machine.
      </p>
    )}
    </>
  )
}

function statusSentence(detail: BeadDetail): string {
  const s = detail.summary
  const parts: string[] = []
  if (s.status === 'closed') parts.push(`Done ${ago(s.closed)}${detail.closeReason ? `: ${detail.closeReason}` : ''}`)
  else if (s.status === 'in_progress') parts.push('An agent is on it')
  else if (s.status === 'blocked') parts.push('Blocked')
  else if (s.status === 'deferred') parts.push('Snoozed')
  else if (s.status === 'pinned') parts.push('Pinned, stays open')
  else parts.push('Open')
  parts.push(`filed ${ago(s.created)}`)
  if (s.comments) parts.push(plural(s.comments, 'update'))
  return parts.join(', ')
}

function Latest({ comment, detail, onPicture }: { comment: CommentView; detail: BeadDetail; onPicture: (key: string) => void }) {
  const [open, setOpen] = useState(false)
  const mine = comment.who === 'mike'
  return (
    <>
      <p className="now-who">
        {mine ? 'Your note' : `Latest from ${comment.name}`}, <span title={fullDate(comment.at)}>{ago(comment.at)}</span>
        {mine && detail.summary.unreadNote && <span className="unread"> not read by an agent yet</span>}
      </p>
      <p className="now-headline">{comment.headline}</p>
      {comment.rest && (
        <>
          <Reveal open={open}>
            <MarkdownText className="now-rest" text={comment.rest} refs={detail.refs} onPicture={onPicture} />
          </Reveal>
          <button type="button" className="expander" aria-expanded={open} onClick={() => setOpen(!open)}>
            <Chevron open={open} />
            {open ? 'Fold the update' : 'Read the whole update'}
            {!open && <span className="expander-size">{moreWords(comment.rest)}</span>}
          </button>
        </>
      )}
    </>
  )
}

function EarlierComment({ comment, detail, onPicture }: { comment: CommentView; detail: BeadDetail; onPicture: (key: string) => void }) {
  const [open, setOpen] = useState(false)
  const opens = Boolean(comment.rest)
  return (
    <article className={`earlier who-${comment.who} ${opens ? 'opens' : ''} ${open ? 'open' : ''}`}>
      <button type="button" className="earlier-head" onClick={() => setOpen(!open)} aria-expanded={opens ? open : undefined} disabled={!opens}>
        <span className="earlier-text">
          <span className="earlier-who">
            {comment.who === 'mike' ? 'You' : comment.name} <span title={fullDate(comment.at)}>{ago(comment.at)}</span>
            {opens && <span className="earlier-size">{moreWords(comment.rest!)}</span>}
          </span>
          <span className="earlier-headline">{comment.headline}</span>
        </span>
        {opens && <Chevron open={open} />}
      </button>
      {opens && (
        <Reveal open={open}>
          <MarkdownText className="earlier-rest" text={comment.rest!} refs={detail.refs} onPicture={onPicture} />
        </Reveal>
      )}
    </article>
  )
}

function moreWords(text: string): string {
  const words = text.trim().split(/\s+/).length
  return `${words} more ${words === 1 ? 'word' : 'words'}`
}

function Chevron({ open }: { open: boolean }) {
  return (
    <span className={`chev ${open ? 'open' : ''}`} aria-hidden="true">
      <ChevronDown size={15} strokeWidth={2.5} />
    </span>
  )
}

/** grows open from nothing: the grid row goes from 0fr to 1fr, so no height is measured. closed
 * content stays in the page but out of reach (inert) */
function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  return (
    <div className={`reveal ${open ? 'open' : ''}`} inert={!open || undefined}>
      <div className="reveal-inner">{children}</div>
    </div>
  )
}

const CLAMP_PX = 260

/** a long text shows its first part with a fade, then grows to its full height on request */
function Clamp({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  const [height, setHeight] = useState<string>(`${CLAMP_PX}px`)
  useLayoutEffect(() => {
    const el = box.current
    if (el) setLong(el.scrollHeight > CLAMP_PX + 80)
  }, [children])
  const toggle = () => {
    const el = box.current
    if (!el) return
    if (!open) {
      setHeight(`${el.scrollHeight}px`)
      setOpen(true)
    } else {
      // from its real height back down, so the close animates too
      setHeight(`${el.scrollHeight}px`)
      requestAnimationFrame(() => requestAnimationFrame(() => setHeight(`${CLAMP_PX}px`)))
      setOpen(false)
    }
  }
  return (
    <div className={`clamp ${long ? 'long' : ''} ${open ? 'open' : ''}`}>
      <div
        className="clamp-body"
        ref={box}
        style={long ? { maxHeight: height } : undefined}
        onTransitionEnd={(e) => {
          if (e.target === box.current && open) setHeight('none')
        }}
      >
        {children}
      </div>
      {long && (
        <button type="button" className="expander" aria-expanded={open} onClick={toggle}>
          <Chevron open={open} />
          {open ? 'Show less' : 'Show all of it'}
        </button>
      )}
    </div>
  )
}

function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <section className={`fold ${open ? 'open' : ''}`}>
      <button type="button" className="fold-head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h2>{title}</h2>
        <Chevron open={open} />
      </button>
      <Reveal open={open}>
        <div className="fold-body">{children}</div>
      </Reveal>
    </section>
  )
}

function WriteNotice({ result }: { result: WriteResult | null }) {
  if (!result) return null
  return (
    <p className={`write-notice ${result.saved ? 'ok' : 'refused'}`} role="status">
      {result.message}
    </p>
  )
}

function NoteBox({ detail }: { detail: BeadDetail }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<WriteResult | null>(null)
  const [sending, setSending] = useState(false)
  const id = detail.summary.id
  const clears = detail.summary.labels.includes('needs-mike')
  const send = async () => {
    if (!text.trim()) return
    setSending(true)
    setResult(await write(`/api/beads/${encodeURIComponent(id)}/note`, { text }))
    setSending(false)
  }
  return (
    <section className="note-box">
      <h2>Leave a note</h2>
      <p className="takeaway">The next agent on this bead reads it first{clears ? ', and it clears “needs you”' : ''}.</p>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setResult(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send()
        }}
        placeholder={detail.summary.wait === 'decide' ? 'Your call, in a sentence or two' : 'What should happen next'}
        rows={3}
      />
      <div className="note-actions">
        <button type="button" className="primary" disabled={!text.trim() || sending} onClick={() => void send()}>
          {sending ? 'Sending…' : 'Send note'}
        </button>
        <span className="quiet small">Ctrl+Enter sends</span>
      </div>
      <WriteNotice result={result} />
    </section>
  )
}

function AskBlock({ detail }: { detail: BeadDetail }) {
  const ask = detail.ask!
  const [result, setResult] = useState<WriteResult | null>(null)
  return (
    <section className="ask">
      <h2>{ask.question}</h2>
      {ask.why && <p className="takeaway">{ask.why}</p>}
      <div className="chips">
        {ask.options.map((option) => (
          <button
            key={option.k}
            type="button"
            className={`chip ${ask.lean === option.k ? 'lean' : ''}`}
            onClick={async () =>
              setResult(await write(`/api/beads/${encodeURIComponent(detail.summary.id)}/note`, { text: `Answer: ${option.k}` }))
            }
          >
            {option.k}
            {option.sub && <small>{option.sub}</small>}
            {ask.lean === option.k && <small>the agent leans here</small>}
          </button>
        ))}
      </div>
      <WriteNotice result={result} />
    </section>
  )
}

function TryBlock({ detail }: { detail: BeadDetail }) {
  const kit = detail.tryKit!
  const [result, setResult] = useState<WriteResult | null>(null)
  const verdict = async (value: string) =>
    setResult(await write(`/api/beads/${encodeURIComponent(detail.summary.id)}/verdict`, { verdict: value }))
  return (
    <section className="try">
      <h2>{kit.title}</h2>
      {kit.expect && <p className="takeaway">Works when: {kit.expect}</p>}
      {kit.steps.length > 0 && (
        <ol className="steps">
          {kit.steps.map((step) => (
            <li key={step.id}>
              {step.title}
              {step.note && <small>{step.note}</small>}
            </li>
          ))}
        </ol>
      )}
      {kit.kit.length > 0 && (
        <ul className="kit">
          {kit.kit.map((item, index) => (
            <li key={index}>
              <span className="kit-label">{item.label}</span>
              {item.href ? (
                <a href={item.href} target="_blank" rel="noreferrer">
                  {item.value}
                </a>
              ) : (
                <code>{item.value}</code>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="chips">
        <button type="button" className="chip good" onClick={() => void verdict('works')}>
          Works
        </button>
        <button type="button" className="chip bad" onClick={() => void verdict('broken')}>
          Still broken
        </button>
        <button type="button" className="chip" onClick={() => void verdict('cant')}>
          Couldn’t check
        </button>
      </div>
      <WriteNotice result={result} />
    </section>
  )
}

function ReaderActions({ detail }: { detail: BeadDetail }) {
  const [result, setResult] = useState<WriteResult | null>(null)
  if (detail.summary.status === 'closed') return null
  const id = encodeURIComponent(detail.summary.id)
  return (
    <section className="actions">
      <button type="button" className="quiet-button" onClick={async () => setResult(await write(`/api/beads/${id}/snooze`, {}))}>
        Snooze four weeks
      </button>
      <button type="button" className="quiet-button" onClick={async () => setResult(await write(`/api/beads/${id}/close`, {}))}>
        Close it
      </button>
      <WriteNotice result={result} />
    </section>
  )
}

const LINK_ORDER = ['part of', 'blocked by', 'blocks', 'contains', 'superseded by', 'supersedes', 'related', 'found while working on', 'led to']

function Links({ links, model, onOpen, onHome }: { links: LinkView[]; model: Model; onOpen: (id: string) => void; onHome: (id: string) => void }) {
  const [allDone, setAllDone] = useState(false)
  if (!links.length) return null
  const kinds = [...new Set(links.map((l) => l.kind))].sort(
    (a, b) => (LINK_ORDER.indexOf(a) + 1 || 99) - (LINK_ORDER.indexOf(b) + 1 || 99),
  )
  return (
    <section className="links">
      <h2>Connected</h2>
      {kinds.map((kind) => {
        const all = links.filter((l) => l.kind === kind)
        const open = all.filter((l) => l.status !== 'closed')
        const done = all.filter((l) => l.status === 'closed')
        const shown = kind === 'contains' && !allDone ? open : all
        return (
          <div key={kind} className="link-group">
            <h3>{kind}</h3>
            <ul>
              {shown.slice(0, 30).map((link) => (
                <li key={link.id} className={link.status === 'closed' ? 'is-closed' : ''}>
                  <button type="button" className="link" onClick={() => (link.kind === 'part of' && model.byId.get(link.id)?.type === 'epic' ? onHome(link.id) : onOpen(link.id))}>
                    {link.title}
                  </button>
                  {link.status === 'closed' && <span className="quiet small"> done</span>}
                </li>
              ))}
            </ul>
            {kind === 'contains' && done.length > 0 && !allDone && (
              <button type="button" className="link small" onClick={() => setAllDone(true)}>
                and {done.length} done
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
}
