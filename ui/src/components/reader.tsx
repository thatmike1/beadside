// the reader: one bead, opening on the sentence that says where it stands. pictures sit beside
// the text on a wide screen, the older comments fold to their headlines, the note box stays put

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getBead, picUrl, write, type BeadComment, type BeadDetail, type Picture, type TryKit } from '../api'
import { laneStyle, useBoard } from '../board'
import { ago, count, formatDate, formatDateTime, statusWords } from '../format'
import { shortId, wantOf, WANT_WORDS } from '../model'
import { MarkdownText } from './markdown'
import { Tape } from './row'

const LONG_TEXT = 900

function who(comment: BeadComment): string {
  return comment.by.self ? 'You' : comment.by.kind === 'unknown' ? 'Someone' : comment.by.name
}

function pictureCaption(picture: Picture): string {
  if (picture.via === 'file') return `in ${picture.link}`
  if (picture.via === 'folder') return `in the folder ${picture.link}`
  if (picture.source.kind === 'comment') return `named in a comment, ${formatDate(picture.source.at)}`
  if (picture.source.kind === 'check') return 'part of the check'
  return `named in the ${picture.source.kind}`
}

function PictureGrid({ pictures }: { pictures: Picture[] }) {
  const { look } = useBoard()
  const named = pictures.filter((picture) => picture.via !== 'folder')
  const nearby = pictures.filter((picture) => picture.via === 'folder')
  const grid = (list: Picture[]) => (
    <div className={`pics${list.length === 1 ? ' is-single' : ''}`}>
      {list.map((picture) => (
        <button key={picture.path} type="button" className="pic" onClick={() => look(pictures, pictures.indexOf(picture))}>
          <img src={picUrl(picture.path)} alt={picture.name} loading="lazy" decoding="async" />
          <span>{pictureCaption(picture)}</span>
        </button>
      ))}
    </div>
  )
  return (
    <section className="part part-pics">
      <h2>{count(pictures.length, 'picture')}</h2>
      {named.length ? grid(named) : null}
      {nearby.length ? (
        <>
          <p className="part-note">Not named by the bead itself: these sit in a folder it links.</p>
          {grid(nearby)}
        </>
      ) : null}
    </section>
  )
}

function Check({ kit, onVerdict }: { kit: TryKit; onVerdict(verdict: string): void }) {
  return (
    <section className="part check">
      <h2>To check it</h2>
      <p className="check-title">{kit.title}</p>
      {kit.expect ? <p className="check-expect">It works if: {kit.expect}</p> : null}
      {kit.steps.length ? (
        <ol>
          {kit.steps.map((step) => (
            <li key={step.id}>
              {step.title}
              {step.note ? <small>{step.note}</small> : null}
            </li>
          ))}
        </ol>
      ) : null}
      <ul className="kit">
        {kit.kit.map((item, i) =>
          item.type === 'link' ? (
            <li key={i}>
              <a href={item.href} target="_blank" rel="noopener noreferrer">
                {item.label}
              </a>
            </li>
          ) : item.type === 'copy' ? (
            <li key={i}>
              {item.label}: <code>{item.text}</code>
            </li>
          ) : item.type === 'spec' ? (
            <li key={i}>
              {item.label}: {item.value}
            </li>
          ) : item.type === 'path' ? (
            <li key={i}>
              {item.label}: <code>{item.path}</code>
            </li>
          ) : null,
        )}
      </ul>
      <div className="verdicts">
        <button type="button" className="btn" onClick={() => onVerdict('works')}>
          Works
        </button>
        <button type="button" className="btn is-plain" onClick={() => onVerdict('broken')}>
          Still broken
        </button>
        <button type="button" className="btn is-plain" onClick={() => onVerdict('cant')}>
          Couldn't check
        </button>
      </div>
    </section>
  )
}

function Earlier({ comments }: { comments: BeadComment[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => {
    const next = new Set(open)
    if (!next.delete(id)) next.add(id)
    setOpen(next)
  }
  return (
    <section className="part part-earlier">
      <h2>Before that</h2>
      <ol className="thread-list">
        {comments.map((comment) => {
          const isOpen = open.has(comment.id)
          return (
            <li key={comment.id} className={comment.by.self ? 'is-mine' : undefined}>
              <button type="button" className="said" aria-expanded={isOpen} disabled={!comment.more} onClick={() => toggle(comment.id)}>
                <span className="said-when" title={formatDateTime(comment.created_at)}>
                  {formatDate(comment.created_at)}
                </span>
                <span className="said-who">{who(comment)}</span>
                <span className="said-what">{comment.headline}</span>
                {comment.more ? <i className="plus" aria-hidden="true" /> : null}
              </button>
              {isOpen ? <MarkdownText text={comment.text} className="said-full" /> : null}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Body({ bead }: { bead: BeadDetail }) {
  const { model, lanes, show, select, toast, token } = useBoard()
  const [note, setNote] = useState('')
  const [wholeLatest, setWholeLatest] = useState(false)
  const [wholeText, setWholeText] = useState(false)

  useEffect(() => {
    setNote('')
    setWholeLatest(false)
    setWholeText(false)
  }, [bead.id])

  const onWall = model.byId.get(bead.id)
  const home = model.homes.get(model.homeOf.get(bead.id) ?? '')
  const want = onWall ? wantOf(onWall, {}) : null
  const [latest, ...earlier] = bead.comments
  const longText = bead.description.length > LONG_TEXT
  const send = async (path: string, body: Record<string, unknown>) => toast(await write(token, `/api/issues/${encodeURIComponent(bead.id)}${path}`, body))

  return (
    <article className="reader" style={laneStyle(home?.lane ?? onWall?.lane ?? null, lanes)}>
      <div className="reader-scroll">
        <header className="reader-head">
          <div className="crumbs">
            <button
              type="button"
              className="bead-id"
              title="Copy the id"
              onClick={() => void navigator.clipboard?.writeText(bead.id).then(() => toast(`Copied ${bead.id}`))}
            >
              {shortId(bead.id)}
            </button>
            {home ? (
              <button type="button" className="crumb" onClick={() => show({ kind: 'home', id: home.id })}>
                <i className="lane-dot" />
                {home.lane ?? 'no lane'}, {home.epic ? home.title : 'no home yet'}
              </button>
            ) : null}
            <span className="crumb-state">
              {bead.status === 'closed'
                ? `closed ${formatDate(bead.closed_at)}`
                : `${statusWords(bead.status)}${bead.defer_until ? ` until ${formatDate(bead.defer_until)}` : ''}, filed ${formatDate(bead.created_at)}`}
            </span>
          </div>
          {want ? <Tape>{WANT_WORDS[want]}</Tape> : null}
          <h1 className={bead.title.length > 64 ? 'is-long' : undefined}>{bead.title}</h1>
        </header>

        <div className="reader-cols">
          <div className="reader-main">
            <section className={`part stands${want ? ' is-yours' : ''}`}>
              <h2>Where it stands</h2>
              {bead.status === 'closed' && bead.close_reason ? <p className="stands-closed">Closed: {bead.close_reason}</p> : null}
              {latest ? (
                <>
                  <p className="stands-say">{latest.headline}</p>
                  <p className="stands-by">
                    {who(latest)}, {ago(latest.created_at)} ago
                    <span title={formatDateTime(latest.created_at)}> ({formatDateTime(latest.created_at)})</span>
                  </p>
                  {latest.more ? (
                    wholeLatest ? (
                      <MarkdownText text={latest.text} className="stands-full" />
                    ) : (
                      <button type="button" className="more" onClick={() => setWholeLatest(true)}>
                        Read the whole comment
                      </button>
                    )
                  ) : null}
                </>
              ) : (
                <>
                  <p className="stands-say">{onWall?.lead || 'Nothing written yet.'}</p>
                  <p className="stands-by">Nobody has commented yet; this is how it was filed.</p>
                </>
              )}
            </section>

            {bead.try ? (
              <Check kit={bead.try} onVerdict={(verdict) => void send('/try/verdict', { verdict, note: note.trim() || 'clicked in the prototype' })} />
            ) : null}

            {bead.description ? (
              <section className="part part-what">
                <h2>What it is</h2>
                <div className={longText && !wholeText ? 'clamp' : undefined}>
                  <MarkdownText text={bead.description} />
                </div>
                {longText ? (
                  <button type="button" className="more" onClick={() => setWholeText(!wholeText)}>
                    {wholeText ? 'Fold it back' : 'Show all of it'}
                  </button>
                ) : null}
                {bead.notes ? <MarkdownText text={bead.notes} className="notes" /> : null}
              </section>
            ) : null}

            {bead.links.length ? (
              <section className="part part-links">
                <h2>Tied to</h2>
                <ul className="links">
                  {bead.links.map((link) => (
                    <li key={`${link.relation}${link.id}`}>
                      <span>{link.relation}</span>
                      <button type="button" className={link.status === 'closed' ? 'is-closed' : undefined} onClick={() => select(link.id)}>
                        {link.title}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>

          <div className="reader-side">
            {bead.pictures.length ? <PictureGrid pictures={bead.pictures} /> : null}
            {earlier.length ? <Earlier comments={earlier} /> : null}
          </div>
        </div>
      </div>

      <form
        className="note"
        onSubmit={(event) => {
          event.preventDefault()
          if (note.trim()) void send('/comment', { text: note.trim() })
        }}
      >
        <textarea
          value={note}
          rows={2}
          placeholder="Leave a note for the next session that opens this bead"
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit()
          }}
        />
        <div className="note-acts">
          <button type="submit" className="btn" disabled={!note.trim()}>
            Send note
          </button>
          {bead.status !== 'closed' ? (
            <>
              <button type="button" className="quiet" onClick={() => void send('/status', { status: 'deferred', until: '+4w' })}>
                Snooze 4 weeks
              </button>
              <button type="button" className="quiet" onClick={() => void send('/status', { status: 'closed' })}>
                Close it
              </button>
            </>
          ) : null}
        </div>
      </form>
    </article>
  )
}

export function Reader() {
  const { selected, model } = useBoard()
  const bead = useQuery({
    queryKey: ['bead', selected],
    queryFn: () => getBead(selected!),
    enabled: selected !== null,
    placeholderData: (previous) => previous,
  })
  if (!selected) {
    return (
      <article className="reader is-empty">
        <p>Pick a bead and it opens here, starting with the one sentence that says where it stands.</p>
      </article>
    )
  }
  if (bead.isError && !bead.data) {
    return (
      <article className="reader is-empty">
        <p>
          {model.byId.has(selected) ? 'This bead could not be read' : `There is no bead ${selected}`}: {bead.error.message}
        </p>
      </article>
    )
  }
  if (!bead.data) {
    return (
      <article className="reader is-empty">
        <p>Opening {model.byId.get(selected)?.title ?? selected}</p>
      </article>
    )
  }
  return <Body bead={bead.data} />
}
