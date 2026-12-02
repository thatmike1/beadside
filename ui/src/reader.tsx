import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fetchDetail, img, write, type Card, type Detail, type DetailComment, type Picture } from './api'
import { flagWord, statusWord, useWall, type Selection } from './context'
import { Markdown } from './md'
import { ago, full, shortDate } from './time'

const TOP = 68
const EDGE = 14
const GAP = 6
const NARROWEST = 620

/**
 * where the sheet lies: beside the lane the bead was picked from, on whichever side has room,
 * so the eye never crosses the whole screen and nothing on the wall has to move.
 */
function place(from: string, wanted: number): { left: number; width: number; side: 'right' | 'left' } {
  const view = document.documentElement.clientWidth
  const full = Math.min(wanted, view - EDGE * 2)
  const lane = document.querySelector<HTMLElement>(`[data-lane="${from}"]`)?.getBoundingClientRect()
  if (!lane) return { left: view - full - EDGE, width: full, side: 'right' }
  const laneRight = Math.min(lane.right, view)
  // the hard shadow falls 10px to the outside, so it counts against the room
  const roomRight = view - laneRight - GAP - EDGE - 10
  const roomLeft = lane.left - GAP - EDGE - 10
  if (roomRight >= full) return { left: laneRight + GAP, width: full, side: 'right' }
  if (roomLeft >= full) return { left: lane.left - GAP - full, width: full, side: 'left' }
  // not enough room for the full sheet: a narrower one that still leaves the lane readable
  if (roomRight >= roomLeft && roomRight >= NARROWEST) return { left: laneRight + GAP, width: roomRight, side: 'right' }
  if (roomLeft >= NARROWEST) return { left: lane.left - GAP - roomLeft, width: roomLeft, side: 'left' }
  // no room on either side: lie over the far part of the wall
  return roomRight >= roomLeft ? { left: view - full - EDGE, width: full, side: 'right' } : { left: EDGE, width: full, side: 'left' }
}

export function Reader({ selection, layoutKey }: { selection: Selection; layoutKey: string }) {
  const { model, close } = useWall()
  const card = model.byId.get(selection.id)
  const detail = useQuery({
    queryKey: ['bead', selection.id, model.wall.generatedAt],
    queryFn: ({ signal }) => fetchDetail(selection.id, signal),
    placeholderData: (previous) => (previous?.card.id === selection.id ? previous : undefined),
  })
  const pictures = detail.data?.pictures.length ?? card?.pictures ?? 0
  const wanted = pictures > 0 ? 1180 : 820
  const [spot, setSpot] = useState(() => place(selection.from, wanted))
  useLayoutEffect(() => {
    const update = () => setSpot(place(selection.from, wanted))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [selection.from, wanted, layoutKey])

  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    body.current?.scrollTo({ top: 0 })
  }, [selection.id])

  return (
    <aside
      className={`reader from-${spot.side}${pictures > 0 && spot.width >= 940 ? ' has-rail' : ''}`}
      style={{ left: spot.left, width: spot.width, top: TOP }}
      aria-label="bead"
      data-reader
    >
      <button type="button" className="reader-close" onClick={close} title="close (Esc)" aria-label="close the bead">
        close
      </button>
      <div className="reader-scroll" ref={body}>
        {detail.data ? (
          <Bead key={detail.data.card.id} detail={detail.data} />
        ) : detail.isError ? (
          <p className="empty">This bead could not be read: {detail.error.message}.</p>
        ) : (
          <div className="reader-main">
            <h1 className="bead-title">{card?.title ?? selection.id}</h1>
            {card?.state.text && <p className="now-text">{card.state.text}</p>}
          </div>
        )}
      </div>
    </aside>
  )
}

function Bead({ detail }: { detail: Detail }) {
  const { showHome, toast, now, open, selection } = useWall()
  const { card } = detail
  const [shown, setShown] = useState<number | null>(null)
  const showPicture = (path: string) => {
    const at = detail.pictures.findIndex((picture) => picture.path === path)
    if (at >= 0) setShown(at)
  }
  const [latest, ...earlier] = detail.comments
  // a closed bead's last word may be its close reason, not a comment
  const nowFromComment = latest && card.state.source === 'comment'
  const thread = nowFromComment ? earlier : detail.comments
  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(card.id)
      toast(`copied ${card.id}`)
    } catch {
      toast(card.id)
    }
  }
  const refuse = async (path: string, body: Record<string, unknown> = {}) => toast((await write(path, body)).message)

  return (
    <>
      <div className="reader-main">
        <div className="crumbs">
          {card.home ? (
            <button type="button" className="crumb-home" onClick={() => showHome(card.home)} title="show this home on the wall">
              {detail.homeTitle ?? 'home'}
            </button>
          ) : (
            <span className="crumb-quiet">{card.type === 'epic' ? 'a home' : 'no home yet'}</span>
          )}
          <button type="button" className="crumb-id" onClick={copyId} title="copy the full id">
            {card.short}
          </button>
          <span className={`status-word status-${card.status}`}>{statusWord(card.status)}</span>
          {card.flags.flatMap((flag) => {
            const word = flagWord(flag)
            return word ? [<span key={flag} className={`tape tape-${word.split(/[ ,]/)[0]}`}>{word}</span>] : []
          })}
        </div>
        <h1 className="bead-title">{card.title}</h1>

        <section className="now">
          <h2 className="now-label">
            where it stands
            <span className="who" title={full(card.state.at)}>
              {card.state.source === 'closed' ? 'closed' : card.state.source === 'description' ? 'no comment yet, from the description' : card.state.kind === 'human' ? 'you' : card.state.by}
              {card.state.source !== 'description' && card.state.source !== 'none' ? `, ${ago(card.state.at, now)}` : ''}
            </span>
          </h2>
          <p className="now-text">{card.state.text || 'Nothing written yet.'}</p>
          {nowFromComment && <Rest comment={latest} detail={detail} onPicture={showPicture} label="read the rest of this comment" />}
        </section>

        {card.ask && (
          <section className="block block-ask">
            <h2>{card.ask.question}</h2>
            {card.ask.why && <p className="block-lead">{card.ask.why}</p>}
            <div className="chips">
              {card.ask.options.map((option) => (
                <button type="button" key={option.k} className={`chip${option.k === card.ask!.lean ? ' is-lean' : ''}`} onClick={() => refuse(`/api/bead/${card.id}/answer`, { answer: option.k })}>
                  <b>{option.k}</b>
                  {option.sub && <span className="chip-sub">{option.sub}</span>}
                </button>
              ))}
            </div>
          </section>
        )}

        {detail.tryKit && card.flags.includes('try-it') && <TryKit kit={detail.tryKit} onVerdict={(result) => refuse(`/api/bead/${card.id}/verdict`, { result })} />}

        <NoteBox id={card.id} needs={card.flags.includes('needs-mike')} />

        {detail.description.trim() && (
          <Long title="what it is" text={detail.description} detail={detail} onPicture={showPicture} />
        )}
        {detail.acceptance && <Long title="done when" text={detail.acceptance} detail={detail} onPicture={showPicture} />}
        {detail.notes && <Long title="notes" text={detail.notes} detail={detail} onPicture={showPicture} />}
        {detail.design && <Long title="design" text={detail.design} detail={detail} onPicture={showPicture} />}

        {thread.length > 0 && (
          <section className="thread">
            <h2 className="part-title">
              {nowFromComment ? 'before that' : 'comments'}
              <span className="section-count">{thread.length}</span>
            </h2>
            {thread.map((comment) => (
              <CommentRow key={comment.id} comment={comment} detail={detail} onPicture={showPicture} />
            ))}
          </section>
        )}

        {detail.links.length > 0 && (
          <section className="links">
            <h2 className="part-title">connected</h2>
            {detail.links.map((link) => (
              <LinkRow key={`${link.kind}-${link.card.id}`} kind={link.kind} card={link.card} onOpen={() => open(link.card.id, selection?.from ?? 'homes')} />
            ))}
          </section>
        )}
        {card.type === 'epic' && detail.children.length > 0 && (
          <section className="links">
            <button type="button" className="more" onClick={() => showHome(card.id)}>
              show the {detail.children.filter((child) => child.status !== 'closed').length} open beads of this home on the wall
            </button>
          </section>
        )}

        <footer className="bead-foot">
          <p>
            {card.type}, priority {detail.priority}, opened {shortDate(detail.created, now)}
            {detail.assignee ? `, held by ${detail.assignee.replace(/^agent:/, '')}` : ''}
            {detail.labels.length ? `. Labels: ${detail.labels.join(', ')}` : ''}.
          </p>
          {card.status !== 'closed' && (
            <p className="foot-actions">
              <button type="button" className="quiet-button" onClick={() => refuse(`/api/bead/${card.id}/close`)}>
                Close this bead
              </button>
              <button type="button" className="quiet-button" onClick={() => refuse(`/api/bead/${card.id}/snooze`)}>
                Park it for 4 weeks
              </button>
            </p>
          )}
        </footer>
      </div>

      {detail.pictures.length > 0 && (
        <div className="rail">
          <h2 className="part-title">
            pictures
            <span className="section-count">{detail.pictures.length}</span>
          </h2>
          {detail.pictures.map((picture, at) => (
            <figure key={picture.path} className="rail-pic">
              <button type="button" onClick={() => setShown(at)} title="look closer">
                <img src={img(picture.path, 720)} alt={picture.name} loading="lazy" />
              </button>
              <figcaption>
                {picture.name}
                <span className="who">{caption(picture)}</span>
              </figcaption>
            </figure>
          ))}
          <Missing detail={detail} />
        </div>
      )}
      {detail.pictures.length === 0 && detail.missing.length > 0 && (
        <div className="reader-main reader-missing">
          <Missing detail={detail} />
        </div>
      )}
      {shown !== null && detail.pictures[shown] && (
        <Lightbox pictures={detail.pictures} at={shown} onMove={setShown} onClose={() => setShown(null)} />
      )}
    </>
  )
}

function caption(picture: Picture): string {
  if (picture.via) return `in ${picture.via}`
  if (picture.from === 'comment') return `from a comment, ${shortDate(picture.at)}`
  if (picture.from === 'kit') return 'from the check kit'
  return `from the ${picture.from}`
}

function Missing({ detail }: { detail: Detail }) {
  const [open, setOpen] = useState(false)
  if (!detail.missing.length) return null
  const count = detail.missing.length
  return (
    <div className="missing">
      <button type="button" className="fold-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fold-mark">{open ? '−' : '+'}</span>
        {count} more {count === 1 ? 'picture is' : 'pictures are'} named but cannot be shown
      </button>
      {open && (
        <ul>
          {detail.missing.map((entry) => (
            <li key={entry.ref}>
              <code>{entry.ref}</code> {entry.why === 'outside' ? 'sits outside the picture folders' : 'is not on this machine'}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Rest({ comment, detail, onPicture, label }: { comment: DetailComment; detail: Detail; onPicture(path: string): void; label: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {comment.rest && (
        <button type="button" className="fold-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="fold-mark">{open ? '−' : '+'}</span>
          {open ? 'fold it back' : label}
        </button>
      )}
      {open && <Markdown text={comment.rest} pictures={detail.pictures} onPicture={onPicture} />}
      {comment.pictures.length > 0 && (
        <div className="strip">
          {comment.pictures.map((path) => (
            <button type="button" key={path} onClick={() => onPicture(path)} title="look closer">
              <img src={img(path, 360)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function CommentRow({ comment, detail, onPicture }: { comment: DetailComment; detail: Detail; onPicture(path: string): void }) {
  const { now } = useWall()
  return (
    <article className={`comment${comment.self ? ' is-mine' : ''}`}>
      <p className="comment-by">
        <b>{comment.self ? 'You' : comment.by}</b>
        <span className="who" title={full(comment.at)}>
          {ago(comment.at, now)}
        </span>
      </p>
      <div className="comment-body">
        <p className="comment-head">{comment.headline}</p>
        <Rest comment={comment} detail={detail} onPicture={onPicture} label="the detail" />
      </div>
    </article>
  )
}

function LinkRow({ kind, card, onOpen }: { kind: string; card: Card; onOpen(): void }) {
  return (
    <button type="button" className="link-row" onClick={onOpen}>
      <span className="link-kind">{kind}</span>
      <span className="link-title">{card.title}</span>
      <span className="status-word">{statusWord(card.status)}</span>
    </button>
  )
}

/** long text folds to its opening; the state above already said where the bead stands */
function Long({ title, text, detail, onPicture }: { title: string; text: string; detail: Detail; onPicture(path: string): void }) {
  const long = text.length > 700 || text.split('\n').length > 12
  const [open, setOpen] = useState(!long)
  return (
    <section className={`long${open ? '' : ' is-folded'}`}>
      <h2 className="part-title">{title}</h2>
      <div className="long-body">
        <Markdown text={text} pictures={detail.pictures} onPicture={onPicture} />
      </div>
      {long && (
        <button type="button" className="fold-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="fold-mark">{open ? '−' : '+'}</span>
          {open ? 'fold it back' : 'read all of it'}
        </button>
      )}
    </section>
  )
}

function NoteBox({ id, needs }: { id: string; needs: boolean }) {
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    const result = await write(`/api/bead/${id}/note`, { text })
    setBusy(false)
    setAnswer(result.message)
  }
  return (
    <section className="note">
      <textarea
        value={text}
        data-note
        rows={2}
        placeholder={needs ? 'Answer here. The next session reads your note first.' : 'Leave a note. The next session reads it first.'}
        onChange={(event) => {
          setText(event.target.value)
          setAnswer(null)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void send()
        }}
      />
      <div className="note-row">
        <button type="button" className="solid-button" disabled={!text.trim() || busy} onClick={send}>
          Leave note
        </button>
        {answer ? (
          <span className="refusal" role="status">
            {answer}. Your text is still in the box.
          </span>
        ) : (
          <span className="who">Ctrl+Enter sends</span>
        )}
      </div>
    </section>
  )
}

interface KitItem {
  type?: string
  label?: string
  href?: string
  url?: string
  path?: string
  text?: string
  value?: string
}

function TryKit({ kit, onVerdict }: { kit: Record<string, unknown>; onVerdict(result: string): void }) {
  const { toast } = useWall()
  const str = (key: string) => (typeof kit[key] === 'string' ? (kit[key] as string) : null)
  const items = (Array.isArray(kit['kit']) ? kit['kit'] : []) as KitItem[]
  const steps = (Array.isArray(kit['steps']) ? kit['steps'] : []) as { id?: string; title?: string; note?: string }[]
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      toast('copied')
    } catch {
      toast(value)
    }
  }
  return (
    <section className="block block-try">
      <h2>Check it on the real thing{str('where') ? `, on ${str('where')}` : ''}</h2>
      {str('expect') && <p className="block-lead">{str('expect')}</p>}
      {steps.length > 0 && (
        <ol className="steps">
          {steps.map((step, at) => (
            <li key={step.id ?? at}>
              {step.title}
              {step.note && <span className="step-note">{step.note}</span>}
            </li>
          ))}
        </ol>
      )}
      {items.length > 0 && (
        <p className="kit">
          {items.map((item, at) => {
            const link = item.href ?? item.url
            if (link) {
              return (
                <a key={at} className="kit-item" href={link} target="_blank" rel="noreferrer noopener">
                  {item.label ?? link}
                </a>
              )
            }
            const value = item.text ?? item.path ?? item.value
            if (!value || item.type === 'image') return null
            return (
              <button type="button" key={at} className="kit-item" onClick={() => copy(value)} title={`copy: ${value}`}>
                copy {item.label ?? value}
              </button>
            )
          })}
        </p>
      )}
      <div className="chips">
        <button type="button" className="chip is-lean" onClick={() => onVerdict('works')}>
          Works
        </button>
        <button type="button" className="chip" onClick={() => onVerdict('broken')}>
          Still broken
        </button>
        <button type="button" className="chip" onClick={() => onVerdict('cant')}>
          Couldn't check
        </button>
      </div>
    </section>
  )
}

function Lightbox({ pictures, at, onMove, onClose }: { pictures: readonly Picture[]; at: number; onMove(at: number): void; onClose(): void }) {
  const picture = pictures[at]!
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
      else if (event.key === 'ArrowRight' || event.key === 'l') onMove((at + 1) % pictures.length)
      else if (event.key === 'ArrowLeft' || event.key === 'h') onMove((at - 1 + pictures.length) % pictures.length)
      else return
      event.stopPropagation()
      event.preventDefault()
    }
    // capture, so Esc closes the picture and leaves the bead open
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [at, pictures.length, onMove, onClose])
  return (
    <div className="lightbox" role="dialog" aria-label={picture.name} onClick={onClose}>
      <img src={img(picture.path)} alt={picture.name} onClick={(event) => event.stopPropagation()} />
      <p className="lightbox-caption" onClick={(event) => event.stopPropagation()}>
        <b>{picture.name}</b>
        <span>{caption(picture)}</span>
        {pictures.length > 1 && (
          <span>
            {at + 1} of {pictures.length}, arrow keys move
          </span>
        )}
        <button type="button" className="quiet-button" onClick={onClose}>
          close
        </button>
      </p>
    </div>
  )
}
