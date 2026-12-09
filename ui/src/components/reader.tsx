// the open bead: its latest state first, then what it is, its pictures, what it asks of you, a
// note box, and the rest of its story below. anything that opens says so with a chevron and how
// much more there is, and grows open instead of jumping. what you can change about the bead
// (status, priority, labels, due, keep) sits apart behind the gear in the top bar, so the
// reading order stays as it is and the side column holds only what the bead is connected to
import { ChevronDown } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { pictureUrl, useDetail, useSession } from '../api'
import { writes, type WriteResult } from '../writes'
import type { BeadDetail, BeadSummary, CommentView, LinkView, NoteReadView } from '../board-types'
import { ago, fullDate, plural } from '../format'
import { WAIT_COPY, type Model } from '../model'
import { HomeIcon } from '../home-mark'
import { seenHold } from '../seen-hold'
import { askLive, boxAfterSend, checkState, seenOnOpen } from '../reader-state'
import { READ_ONLY_WHY, writeTitle } from '../read-only'
import { NOTE_ASK, pressVerdict, type NoteVerdict } from '../verdict-step'
import { useLightbox } from './lightbox'
import { type BeadLinks, BeadLinksProvider, MarkdownText } from './markdown'
import { beadLookup } from '../code-chips'
import { Reveal } from './reveal'
import { KitList, shippedText, TryFacts } from './try-kit'
import { ManageGear } from './reader-manage'
import { useMotion } from '../settings'
import { useLayer } from '../layers'

/** reply marks already sent this page, so a double mount never posts twice */
const marked = new Set<string>()

/**
 * words typed and not sent yet, by box and bead, for the page's life: the reader's parts unmount
 * when another bead opens, and coming back finds the words where they were, as master keeps them
 */
const drafts = new Map<string, string>()
const draftListeners = new Set<() => void>()
const subscribeDrafts = (listener: () => void) => {
  draftListeners.add(listener)
  return () => {
    draftListeners.delete(listener)
  }
}

/** how many times each box has been sent, so a late refusal can tell whether it is still the newest */
const sends = new Map<string, number>()

function writeDraft(key: string, value: string) {
  if ((drafts.get(key) ?? '') === value) return
  if (value) drafts.set(key, value)
  else drafts.delete(key)
  for (const listener of draftListeners) listener()
}

/** every draft dropped: a test starts each case with empty boxes */
export function forgetDrafts() {
  drafts.clear()
  sends.clear()
  for (const listener of draftListeners) listener()
}

/** a draft that outlives its box; a write that answers after the bead was left still lands in it */
export function useDraft(key: string): [string, (next: string | ((now: string) => string)) => void] {
  const text = useSyncExternalStore(subscribeDrafts, () => drafts.get(key) ?? '')
  const set = (next: string | ((now: string) => string)) => writeDraft(key, typeof next === 'function' ? next(drafts.get(key) ?? '') : next)
  return [text, set]
}

/** a draft as it stands, read outside a render */
export const peekDraft = (key: string): string => drafts.get(key) ?? ''

/** drops a draft from outside its box: a write that answered after its bead was left clears it there */
export function dropDraft(key: string) {
  writeDraft(key, '')
}

/**
 * a box sent: it empties, and the returned function puts `text` back when the write did not save.
 * it puts back only while that send is still the box's newest and nothing was typed since, so an
 * older refusal never lays its words over a newer send that saved. answers whether it put them back
 */
export function sendDraft(key: string): (text: string) => boolean {
  const turn = (sends.get(key) ?? 0) + 1
  sends.set(key, turn)
  writeDraft(key, '')
  return (text) => {
    if (sends.get(key) !== turn || drafts.has(key) || !text) return false
    writeDraft(key, text)
    return true
  }
}

/** a set of ids kept as a draft, such as the steps ticked on a check; stored as a json list */
export function useDraftSet(key: string): [Set<string>, (next: (now: Set<string>) => Set<string>) => void] {
  const [text, setText] = useDraft(key)
  const items = useMemo(() => readSet(text), [text])
  const set = (next: (now: Set<string>) => Set<string>) =>
    setText((now) => {
      const out = next(readSet(now))
      return out.size ? JSON.stringify([...out]) : ''
    })
  return [items, set]
}

const readSet = (text: string): Set<string> => {
  if (!text) return new Set()
  try {
    const list: unknown = JSON.parse(text)
    return new Set(Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [])
  } catch {
    return new Set()
  }
}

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
  // the reader sits over the view: the view's own keys stay quiet while it is open
  useLayer('reader', true)
  const { data, error, isLoading } = useDetail(id)
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
  }, [id])
  const summary = model.byId.get(id)

  // opening an unread agent reply marks it seen everywhere, whatever else the bead waits for. a
  // bead in the Replies lane holds its place there while it is open, then sits there read until
  // a reload or a view switch; one that waits for something stronger stays in its own lane
  const readOnly = model.board.readOnly
  useEffect(() => {
    const bead = model.byId.get(id)
    if (!bead?.reply || readOnly) return
    const key = `${id}@${bead.reply.at}`
    const { mark, hold } = seenOnOpen(bead, marked.has(key), seenHold.get().read.includes(id))
    if (mark) {
      marked.add(key)
      // a mark that did not save is tried again the next time the bead opens
      void writes.markSeen(bead).then((result) => {
        if (!result.saved) marked.delete(key)
      })
    }
    if (!hold) return
    seenHold.open(id)
    return () => seenHold.release(id)
    // only on opening: the mark itself changes the bead
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  return (
    <aside className="reader" aria-label="bead">
      <div className="reader-scroll" ref={scroller}>
        <ReaderTop key={`top:${id}`} id={id} detail={data} model={model} onClose={onClose} onHome={onHome} />
        {summary && (
          <h1 className="reader-title">
            {summary.title}
            <DoneStamp id={id} closed={summary.status === 'closed'} />
          </h1>
        )}
        {isLoading && !data && <ReaderPreview summary={summary} model={model} />}
        {error && <p className="error">Could not read this bead: {error.message}</p>}
        {data && <ReaderBody key={`body:${id}`} detail={data} model={model} onOpen={onOpen} onHome={onHome} />}
      </div>
    </aside>
  )
}

/**
 * while the detail loads (it waits its turn in bd's queue, a few seconds on a busy store) the
 * reader already holds its final shape: what the board knows (why it waits, how old it is, the
 * latest update) reads at once where it will stay, and every block still coming is a grey block
 * of its size in its place, so nothing below moves when the detail lands
 */
function ReaderPreview({ summary, model }: { summary: BeadSummary | undefined; model: Model }) {
  const latest = summary?.latest ?? null
  const wait = summary ? (model.byId.get(summary.id)?.wait ?? summary.wait) : null
  const copy = wait ? WAIT_COPY[wait] : null
  // its home is on the board, so Connected can show it now; children and other links come later
  const parent = summary?.parent ? model.byId.get(summary.parent) : undefined
  const openChildren = Math.min(30, summary?.openChildren ?? 0)
  const cards = summary?.cards ?? null
  const cardDetail = summary && cards ? ({ summary, tryKit: cards.tryKit, ask: cards.ask, clearable: cards.clearable, refs: {} } as unknown as BeadDetail) : null
  // the board's summary says whether there is a description; an older server that does not send
  // its size gets a block of a typical one
  const described = !summary?.descSize || summary.descSize.chars > 0
  return (
    <div className="reader-grid reader-preview" aria-busy="true" aria-label="Reading the rest of the bead">
      <div className="reader-main">
        <div className="reader-facts">
          {copy && <span className={`tape w-${wait}`}>{copy.tape}</span>}
          {summary ? <span>{statusSentence(summary, '')}</span> : <Bone width="16em" />}
        </div>

        <section className="now">
          {latest ? (
            <>
              <p className="now-who">
                {latest.who === 'you' ? 'Your note' : `Latest from ${latest.name}`}, <span title={fullDate(latest.at)}>{ago(latest.at)}</span>
              </p>
              <p className="now-headline">{latest.headline}</p>
              {latest.more && (
                <span className="expander bone-expander" aria-hidden="true">
                  <Chevron open={false} />
                  Read the whole update
                  <Bone width="5.5em" />
                </span>
              )}
            </>
          ) : summary ? (
            <p className="now-who">No updates yet</p>
          ) : (
            <BoneLines lines={2} className="now-headline" />
          )}
        </section>

        {described && <WhatBones size={summary?.descSize} />}

        {summary && summary.pictureTotal > 0 && (
          <div className="pics-inline">
            <PictureBones />
          </div>
        )}

        {/* the ask and the check come with the board, so they are drawn as they will be, and
            take no input until the detail behind them is here */}
        {summary && cardDetail?.ask && (
          <div className="card-preview" inert>
            <AskBlock detail={cardDetail} shown={summary} clear readOnly={model.board.readOnly} />
          </div>
        )}
        {summary && cardDetail?.tryKit && (
          <div className="card-preview" inert>
            <TryBlock detail={cardDetail} shown={summary} readOnly={model.board.readOnly} />
          </div>
        )}

        <section className="note-box">
          <h2>Leave a note</h2>
          <p className="takeaway">
            <Bone width="22em" />
          </p>
          <div className="bone-box" />
          <div className="note-actions">
            <span className="bone-button" />
          </div>
        </section>
      </div>

      <div className="reader-side">
        {summary && summary.pictureTotal > 0 && (
          <div className="pics-side">
            <PictureBones />
          </div>
        )}
        {(parent || openChildren > 0) && (
          <section className="links">
            <h2>Connected</h2>
            {parent && (
              <div className="link-group">
                <h3>part of</h3>
                <ul>
                  <li>
                    <span className="link">{parent.title}</span>
                  </li>
                </ul>
              </div>
            )}
            {openChildren > 0 && (
              <div className="link-group">
                <h3>contains</h3>
                <BoneLines lines={openChildren} className="bone-children" />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}

// the description's type: 15.5px figtree at a line height of 1.6, blocks 0.7em apart. CHAR_EM is
// figtree's mean advance over prose, measured against real beads in the reader
const WHAT_LINE = 15.5 * 1.6
const WHAT_GAP = 15.5 * 0.7
const CHAR_EM = 0.459

/**
 * "What it is" before the description arrives: a block as tall as the description will be, from
 * its size on the board and the width it will wrap at. one past the clamp is drawn clamped, with
 * the button the real one shows
 */
function WhatBones({ size }: { size: { chars: number; blocks: number } | undefined }) {
  const box = useRef<HTMLElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const measure = () => setWidth(Math.min(box.current?.clientWidth ?? 0, 15.5 * 42))
    measure()
    const watch = new ResizeObserver(measure)
    if (box.current) watch.observe(box.current)
    return () => watch.disconnect()
  }, [])
  let lines = 8
  if (size && width > 0) {
    const perLine = width / (15.5 * CHAR_EM)
    // every block wraps on its own and ends on a part line, and each keeps its gap after it, the
    // last one too
    const wrapped = size.blocks <= 1 ? Math.ceil(size.chars / perLine) : Math.round(size.chars / perLine + size.blocks * 0.5)
    const height = wrapped * WHAT_LINE + size.blocks * WHAT_GAP
    lines = height > CLAMP_PX + 80 ? 0 : Math.max(1, wrapped)
  }
  const clamped = lines === 0
  return (
    <section className="what" ref={box}>
      <h2>What it is</h2>
      {clamped ? (
        <div className="clamp long">
          <div className="clamp-body" style={{ maxHeight: `${CLAMP_PX}px` }}>
            <BoneLines lines={Math.ceil(CLAMP_PX / WHAT_LINE) + 1} />
          </div>
          <span className="expander bone-expander" aria-hidden="true">
            <Chevron open={false} />
            Show all of it
          </span>
        </div>
      ) : (
        <>
          <BoneLines lines={lines} />
          <div style={{ height: `${Math.max(1, size?.blocks ?? 1) * WHAT_GAP}px` }} />
        </>
      )}
    </section>
  )
}

/** the pictures block before its pictures: the heading and a frame where the first one goes */
function PictureBones() {
  return (
    <section className="pictures">
      <h2>Pictures</h2>
      <div className="bone-picture" />
    </section>
  )
}

/** a grey stand-in for a run of text, one line high in the line it sits in */
function Bone({ width }: { width: string }) {
  return <span className="bone" style={{ width }} />
}

/** stand-in lines of a paragraph, the last one short, as a paragraph ends */
function BoneLines({ lines, className = '' }: { lines: number; className?: string }) {
  return (
    <div className={`bone-lines ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="bone-line">
          <Bone width={i === lines - 1 ? '58%' : i % 3 === 1 ? '94%' : '100%'} />
        </span>
      ))}
    </div>
  )
}

/**
 * a closed bead wears a stamp on its title. closing it while it is open (from Manage, a Works
 * verdict, an agent elsewhere) brings the stamp down once; a bead opened already closed just has it
 */
function DoneStamp({ id, closed }: { id: string; closed: boolean }) {
  const seen = useRef<{ id: string; closed: boolean } | null>(null)
  const fresh = useRef(false)
  if (seen.current?.id !== id) fresh.current = false
  else if (closed && !seen.current.closed) fresh.current = true
  else if (!closed) fresh.current = false
  seen.current = { id, closed }
  if (!closed) return null
  return (
    <span className="stamp done-stamp" data-fresh={fresh.current || undefined}>
      Done
    </span>
  )
}

function ReaderTop({
  id,
  detail,
  model,
  onClose,
  onHome,
}: {
  id: string
  detail: BeadDetail | undefined
  model: Model
  onClose: () => void
  onHome: (id: string) => void
}) {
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
        <ManageGear id={id} detail={detail} model={model} />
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
  // your note, sent from this reader, takes the top: it glows there once
  const firstLatest = useRef(latest?.id ?? null)
  const freshNote = latest !== null && latest.id !== firstLatest.current && latest.who === 'you'
  // the board refetch lands before the detail's, so why it waits comes from the board when it has the bead
  const wait = model.byId.get(summary.id)?.wait ?? summary.wait
  const copy = wait ? WAIT_COPY[wait] : null
  // your latest note carries the read marker, wherever it sits
  const noteId = [...detail.comments].reverse().find((c) => c.who === 'you')?.id ?? null
  const read = (c: CommentView) => (c.id === noteId && !summary.unreadNote ? detail.noteRead : null)
  // the note box and the ask share whether the waiting labels come off; on, as on master. the choice
  // is kept per bead beside the drafts, so a box unticked here is still unticked after another bead
  const [keeping, setKeeping] = useDraft(`keep-labels:${summary.id}`)
  const clear = keeping === ''
  const setClear = (on: boolean) => setKeeping(on ? '' : 'keep')
  const readOnly = model.board.readOnly
  // the bead as the screen shows it now: a write's patch lands here before the detail is read again
  const shown = model.byId.get(summary.id) ?? summary
  // bead ids in the text open their bead; the lookup is rebuilt only when the backlog changes
  const openRef = useRef(onOpen)
  openRef.current = onOpen
  const beadLinks = useMemo<BeadLinks>(
    () => ({ find: beadLookup(model.byId.keys()), title: (id) => model.byId.get(id)?.title, open: (id) => openRef.current(id) }),
    [model.byId],
  )

  return (
    <BeadLinksProvider value={beadLinks}>
      <div className="reader-grid">
        <div className="reader-main">
          <div className="reader-facts">
            {copy && <span className={`tape w-${wait}`}>{copy.tape}</span>}
            <span title={`Filed ${fullDate(summary.created)}${summary.closed ? `, done ${fullDate(summary.closed)}` : ''}`}>{statusSentence(summary, detail.closeReason)}</span>
          </div>

          <section className="now" data-fresh={freshNote || undefined} key={freshNote ? latest?.id : 'now'}>
            {latest ? (
              <Latest comment={latest} detail={detail} read={read(latest)} onPicture={showPicture} />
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

          {detail.ask && <AskBlock detail={detail} shown={shown} clear={clear} readOnly={readOnly} />}
          {detail.tryKit && <TryBlock detail={detail} shown={shown} readOnly={readOnly} />}

          <NoteBox detail={detail} shown={shown} clear={clear} onClear={setClear} readOnly={readOnly} />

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
                <EarlierComment key={comment.id} comment={comment} detail={detail} read={read(comment)} onPicture={showPicture} />
              ))}
            </section>
          )}

          <Sessions detail={detail} />
        </div>

        <div className="reader-side">
          <div className="pics-side">
            <PictureBlock detail={detail} onPicture={showPicture} />
          </div>
          <Links links={detail.links} model={model} onOpen={onOpen} onHome={onHome} />
        </div>
      </div>
    </BeadLinksProvider>
  )
}

/** "read by Claude, 3 Dec 14:05" on your latest note, with where that came from on hover, as master words it */
function ReadTag({ read }: { read: NoteReadView }) {
  const when = new Date(read.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const title =
    read.source === 'label'
      ? `${read.name} took the note flag off ${ago(read.at)}, from bd's audit events`
      : `the first agent comment after this note, ${ago(read.at)}; this clone has no record of the flag coming off`
  return (
    <span className={`read-tag ${read.source === 'label' ? '' : 'guess'}`} title={title}>
      {read.source === 'label' ? 'read' : 'answered'} by {read.who === 'you' ? 'you' : read.name}, {when}
    </span>
  )
}

/** the session and notes joins, as master lists them: the sessions that touched it, the lines in notes */
function Sessions({ detail }: { detail: BeadDetail }) {
  const sessions = detail.sessions
  const lines = detail.noteLines
  if (sessions === null && !lines.length) return null
  return (
    <>
      {sessions !== null && (
        <section className="joins">
          <h2>Sessions that touched it</h2>
          {sessions.length === 0 ? (
            <p className="quiet small">No session mentions this id.</p>
          ) : (
            <ul className="join-list">
              {sessions.map((s) => (
                <li key={s.session_id} className="join-row">
                  <span className="join-day">{new Date(s.day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                  <span className="join-main">
                    <a href={s.url} target="_blank" rel="noreferrer">
                      {s.title}
                    </a>
                    {s.prompt && <span className="join-sub">{s.prompt}</span>}
                  </span>
                  {s.agent && <span className="join-tag">{s.agent}</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {lines.length > 0 && (
        <section className="joins">
          <h2>In notes</h2>
          <ul className="join-list">
            {lines.map((m, i) => (
              <li key={`${m.file}:${m.line}:${i}`} className="join-row notes">
                <span className="join-file">
                  {m.file}:{m.line}
                </span>
                <span className="join-sub">{m.excerpt}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function WriteNotice({ result }: { result: WriteResult | null }) {
  if (!result || result.saved) return null
  return (
    <p className="write-notice refused" role="status">
      {result.message}
    </p>
  )
}

function NoteBox({
  detail,
  shown,
  clear,
  onClear,
  readOnly,
}: {
  detail: BeadDetail
  shown: BeadSummary
  clear: boolean
  onClear: (v: boolean) => void
  readOnly: boolean
}) {
  const [text, setText] = useDraft(`note:${detail.summary.id}`)
  const [result, setResult] = useState<WriteResult | null>(null)
  // the note on its way; the box is free for the next one meanwhile, as on master
  const [pending, setPending] = useState<string | null>(null)
  // what you just sent, shown back as a receipt until you start another
  const [sent, setSent] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const session = useSession()
  const flag = session.data?.config.note.addLabel ?? null
  // a label a note or an answer took off here is off: nothing left to offer to clear
  const clearable = detail.clearable.filter((l) => shown.labels.includes(l))
  const willClear = clearable.length > 0 && clear
  const sending = pending !== null
  const send = async () => {
    const note = text.trim()
    if (!note || sending || readOnly) return
    setPending(note)
    setSent(null)
    setText('')
    const answer = await writes.note(detail.summary, note, clearable.length ? { clear, labels: clearable } : {})
    setResult(answer)
    setPending(null)
    if (answer.saved) setSent(note)
    // not saved: the note comes back, ahead of anything typed since
    else setText((now) => boxAfterSend(false, note, now))
  }
  // the receipt stands in for the box until he writes again; words typed while it sent keep the box
  if (sent !== null && !text) {
    return (
      <section className="note-box">
        <h2>Leave a note</h2>
        <div className="note-sent" role="status">
          <span className="stamp sent-stamp" data-fresh>
            On the bead
          </span>
          <p className="note-sent-text">{sent}</p>
          <p className="takeaway">
            It leads this bead now, at the top{flag ? `, flagged ${flag}` : ''}. The next agent on it reads it first.
          </p>
          <button
            type="button"
            className="press mini"
            onClick={() => {
              setSent(null)
              requestAnimationFrame(() => box.current?.focus())
            }}
          >
            Write another
          </button>
        </div>
      </section>
    )
  }
  return (
    <section className="note-box">
      <h2>Leave a note</h2>
      <p className="takeaway">
        {readOnly
          ? READ_ONLY_WHY
          : pending !== null
            ? `Sending “${clip(pending)}”. You can write the next one meanwhile.`
            : sent !== null
              ? `“${clip(sent)}” is on the bead. This one goes after it.`
              : `The next agent on this bead reads it first${flag ? `: it goes on as your note and flags the bead ${flag}` : ''}${willClear ? `, and ${clearable.join(', ')} comes off` : ''}.`}
      </p>
      <textarea
        ref={box}
        value={text}
        disabled={readOnly}
        onChange={(e) => {
          setText(e.target.value)
          setResult(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            void send()
          }
        }}
        placeholder={detail.summary.wait === 'decide' ? 'Your call, in a sentence or two' : 'What should happen next'}
        rows={3}
      />
      <div className="note-actions">
        <button type="button" className="primary" disabled={!text.trim() || sending || readOnly} title={writeTitle(readOnly)} onClick={() => void send()}>
          {sending ? 'Sending…' : 'Send note'}
        </button>
        {clearable.length > 0 && (
          <label className="clear-toggle">
            <input type="checkbox" checked={clear} disabled={readOnly} onChange={(e) => onClear(e.target.checked)} />
            and clear {clearable.join(', ')}
          </label>
        )}
        <span className="quiet small">Ctrl+Enter sends</span>
      </div>
      <WriteNotice result={result} />
    </section>
  )
}

/** a note's first words, for a line that names it */
function clip(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line
}

function AskBlock({ detail, shown, clear, readOnly }: { detail: BeadDetail; shown: BeadSummary; clear: boolean; readOnly: boolean }) {
  const ask = detail.ask!
  const humanId = useSession().data?.human.id ?? null
  const [text, setText] = useDraft(`ask:${detail.summary.id}`)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<WriteResult | null>(null)
  const [answered, setAnswered] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const clearable = detail.clearable.filter((l) => shown.labels.includes(l))
  const send = async () => {
    const answer = text.trim()
    if (!answer || sending || readOnly) return
    setSending(true)
    const outcome = await writes.answer(detail.summary, answer, clearable.length ? { clear, labels: clearable } : {})
    setSending(false)
    setResult(outcome)
    if (outcome.saved) {
      setAnswered(answer)
      setText('')
    }
  }
  // an option puts its words in the box, ready to send or to add to
  const pick = (k: string) => {
    setText((prev) => (!prev.trim() || ask.options.some((o) => o.k === prev.trim()) ? k : prev))
    setResult(null)
    box.current?.focus()
  }
  if (answered) {
    return (
      <section className="ask answered">
        <h2>{ask.question}</h2>
        <p className="ask-answer">You answered: {answered}</p>
        <p className="takeaway">It is on the bead as your note; the next session acts on it.</p>
      </section>
    )
  }
  // settled: answered before, or the bead closed, here (a close from Manage shows at once) or by
  // the detail read. what was decided, read-only
  if (!askLive(ask.live, shown)) {
    return (
      <section className="ask answered">
        <h2>{ask.question}</h2>
        {ask.answered ? (
          <>
            <p className="ask-answer">{ask.answered.by === humanId ? 'You answered' : 'Answered'}: {ask.answered.text}</p>
            <p className="takeaway" title={fullDate(ask.answered.at)}>
              {ask.answered.at ? `${ago(ask.answered.at)}. ` : ''}
              {ask.closed || shown.status === 'closed' ? 'The bead is closed.' : 'The next session acts on it and takes the question off.'}
            </p>
          </>
        ) : (
          <p className="takeaway">The bead closed before anyone answered. Reopen it to answer.</p>
        )}
      </section>
    )
  }
  const clears = clearable.length > 0 && clear
  return (
    <section className="ask">
      <h2>{ask.question}</h2>
      {ask.why && <p className="takeaway">{ask.why}</p>}
      {ask.options.length > 0 && (
        <div className="chips">
          {ask.options.map((option) => (
            <button
              key={option.k}
              type="button"
              className={`chip ${ask.lean === option.k ? 'lean' : ''} ${text.trim() === option.k ? 'picked' : ''}`}
              aria-pressed={text.trim() === option.k}
              disabled={readOnly || sending}
              title={writeTitle(readOnly)}
              onClick={() => pick(option.k)}
            >
              {option.k}
              {option.sub && <small>{option.sub}</small>}
              {ask.lean === option.k && <small>the agent leans here</small>}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={box}
        className="ask-box"
        value={text}
        disabled={readOnly}
        readOnly={sending}
        rows={2}
        aria-label="your answer"
        placeholder={ask.options.length ? 'Pick an option above, or answer in your own words' : 'Your answer'}
        onChange={(e) => {
          setText(e.target.value)
          setResult(null)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            void send()
          }
        }}
      />
      <div className="note-actions">
        <button type="button" className="primary" disabled={!text.trim() || sending || readOnly} title={writeTitle(readOnly)} onClick={() => void send()}>
          {sending ? 'Answering…' : 'Answer'}
        </button>
        <span className="quiet small">
          {readOnly
            ? READ_ONLY_WHY
            : `Goes on as your note and marks the question answered${clears ? `; ${clearable.join(', ')} comes off (the box under the note says so too)` : clearable.length ? `; ${clearable.join(', ')} stays on` : ''}.`}
        </span>
      </div>
      <WriteNotice result={result} />
    </section>
  )
}

function TryBlock({ detail, shown, readOnly }: { detail: BeadDetail; shown: BeadSummary; readOnly: boolean }) {
  const kit = detail.tryKit!
  // a works or still broken verdict that saved settles the check here at once; the detail read
  // after it says the same a few seconds later
  const [settled, setSettled] = useState<'works' | 'broken' | null>(null)
  const [askingDraft, setAskingDraft] = useDraft(`verdict-asking:${detail.summary.id}`)
  const asking = (askingDraft || null) as NoteVerdict | null
  const setAsking = (verdict: NoteVerdict | null) => setAskingDraft(verdict ?? '')
  const [note, setNote] = useDraft(`verdict-note:${detail.summary.id}`)
  const [sending, setSending] = useState<'works' | NoteVerdict | null>(null)
  const [result, setResult] = useState<WriteResult | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const short = detail.summary.short
  const press = async (pressed: 'works' | NoteVerdict) => {
    if (sending !== null || readOnly || settled) return
    const step = pressVerdict(asking, note, pressed)
    if (step.kind === 'ask') {
      setAsking(step.verdict)
      requestAnimationFrame(() => box.current?.focus())
      return
    }
    if (step.kind === 'focus') {
      box.current?.focus()
      return
    }
    setSending(step.verdict)
    const outcome = await writes.verdict(detail.summary, step.verdict, step.note)
    setSending(null)
    setResult(outcome)
    if (outcome.saved) {
      setNote('')
      setAsking(null)
      dropDraft(`try-ticks:${detail.summary.id}`)
      if (step.verdict !== 'cant') setSettled(step.verdict)
    }
  }
  const shipped = shippedText(kit)
  const head = [kit.app, shipped].filter(Boolean).join(', ')
  // settled: closed, or handed back to agents, by a verdict here, a close from Manage or the detail
  // read. what came of it, read-only
  const state = checkState(kit.live, shown, settled)
  const closed = state === 'closed'
  if (state !== 'live') {
    return (
      <section className="try settled">
        {head && <p className="try-head">{head}</p>}
        <h2>{kit.title}</h2>
        <TryFacts kit={kit} />
        <p className="takeaway">
          {closed ? 'The bead is closed; nothing to try here now.' : 'Not ready to try now: it is back with the agents.'}
        </p>
      </section>
    )
  }
  return (
    <section className="try">
      {head && <p className="try-head">{head}</p>}
      <h2>{kit.title}</h2>
      <TryFacts kit={kit} />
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
      <KitList items={kit.kit} />
      <div className="chips">
        <button type="button" className="chip good" disabled={sending !== null || readOnly} title={writeTitle(readOnly)} onClick={() => void press('works')}>
          {sending === 'works' ? 'Closing…' : 'Works'}
        </button>
        {(['broken', 'cant'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={`chip ${v === 'broken' ? 'bad' : ''} ${asking === v ? 'asking' : ''}`}
            disabled={sending !== null || readOnly || (asking === v && !note.trim())}
            title={writeTitle(readOnly)}
            onClick={() => void press(v)}
          >
            {sending === v ? 'Sending…' : asking === v ? `Send: ${NOTE_ASK[v].label}` : NOTE_ASK[v].label}
          </button>
        ))}
      </div>
      <VerdictNote asking={asking} note={note} onNote={setNote} box={box} onSend={() => asking && void press(asking)} onCancel={() => setAsking(null)} short={short} locked={sending !== null} />
      {readOnly && <p className="quiet small">{READ_ONLY_WHY}</p>}
      <WriteNotice result={result} />
    </section>
  )
}

/** the short note Still broken and Couldn't check ask for, grown open under the verdicts */
export function VerdictNote({
  asking,
  note,
  onNote,
  box,
  onSend,
  onCancel,
  short,
  instant = false,
  locked = false,
}: {
  asking: NoteVerdict | null
  note: string
  onNote: (text: string) => void
  box: React.RefObject<HTMLTextAreaElement | null>
  onSend: () => void
  onCancel: () => void
  short: string
  /** no grow: the run-through opens it from a key, many times a sitting */
  instant?: boolean
  /** the verdict it belongs to is on its way: the words are sent, nothing more goes in */
  locked?: boolean
}) {
  // the last one asked keeps its words while the note folds away
  const last = useRef<NoteVerdict>('broken')
  if (asking) last.current = asking
  const shown = asking ?? last.current
  return (
    <Reveal open={asking !== null} className={`verdict-note ${instant ? 'instant' : ''}`}>
      <label className="verdict-note-label">
        <span>
          <b>{NOTE_ASK[shown].label}:</b> a note first. It goes on {short} as yours; {NOTE_ASK[shown].after}.
        </span>
        <textarea
          ref={box}
          value={note}
          rows={2}
          readOnly={locked}
          placeholder={NOTE_ASK[shown].placeholder}
          onChange={(e) => onNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              onSend()
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              onCancel()
            }
          }}
        />
      </label>
      <p className="quiet small">Ctrl+Enter sends, Esc puts it away.</p>
    </Reveal>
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

function statusSentence(s: BeadSummary, closeReason: string): string {
  const parts: string[] = []
  if (s.status === 'closed') parts.push(`Done${s.closed ? ` ${ago(s.closed)}` : ''}${closeReason ? `: ${closeReason}` : ''}`)
  else if (s.status === 'in_progress') parts.push('An agent is on it')
  else if (s.status === 'blocked') parts.push('Blocked')
  else if (s.status === 'deferred') parts.push('Snoozed')
  else if (s.status === 'pinned') parts.push('Pinned, stays open')
  else parts.push('Open')
  parts.push(`filed ${ago(s.created)}`)
  if (s.comments) parts.push(plural(s.comments, 'update'))
  return parts.join(', ')
}

function Latest({
  comment,
  detail,
  read,
  onPicture,
}: {
  comment: CommentView
  detail: BeadDetail
  read: NoteReadView | null
  onPicture: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const mine = comment.who === 'you'
  return (
    <>
      <p className="now-who">
        {mine ? 'Your note' : `Latest from ${comment.name}`}, <span title={fullDate(comment.at)}>{ago(comment.at)}</span>
        {mine && detail.summary.unreadNote && <span className="unread"> not read by an agent yet</span>}
        {read && <ReadTag read={read} />}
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

function EarlierComment({
  comment,
  detail,
  read,
  onPicture,
}: {
  comment: CommentView
  detail: BeadDetail
  read: NoteReadView | null
  onPicture: (key: string) => void
}) {
  const [open, setOpen] = useState(false)
  const opens = Boolean(comment.rest)
  return (
    <article className={`earlier who-${comment.who} ${opens ? 'opens' : ''} ${open ? 'open' : ''}`}>
      <button type="button" className="earlier-head" onClick={() => setOpen(!open)} aria-expanded={opens ? open : undefined} disabled={!opens}>
        <span className="earlier-text">
          <span className="earlier-who">
            {comment.who === 'you' ? 'You' : comment.name} <span title={fullDate(comment.at)}>{ago(comment.at)}</span>
            {opens && <span className="earlier-size">{moreWords(comment.rest!)}</span>}
            {read && <ReadTag read={read} />}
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

const CLAMP_PX = 260

/** a long text shows its first part with a fade, then grows to its full height on request */
function Clamp({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  const [height, setHeight] = useState<string>(`${CLAMP_PX}px`)
  const motion = useMotion()
  useLayoutEffect(() => {
    const el = box.current
    if (el) setLong(el.scrollHeight > CLAMP_PX + 80)
  }, [children])
  const toggle = () => {
    const el = box.current
    if (!el) return
    // with calm or no motion there is no transition to wait for: it opens and shuts at once
    if (motion !== 'full') {
      setHeight(open ? `${CLAMP_PX}px` : 'none')
      setOpen(!open)
    } else if (!open) {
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
