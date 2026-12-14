// the ready-to-try run-through: one shipped bead at a time with its check kit, a verdict, and on
// to the next, so a whole pile goes in one sitting. Works sends at once; Still broken and
// Couldn't check open a short note first, and the open one sends. the list holds its rows for the
// sitting: a bead a verdict settled leaves the board but stays here with its mark
import { useEffect, useRef, useState } from 'react'
import { pictureUrl, prefetchDetail, useDetail } from '../api'
import { writes, type WriteResult } from '../writes'
import type { BeadSummary } from '../board-types'
import { useLightbox } from '../components/lightbox'
import { dropDraft, useDraft, useDraftSet, VerdictNote } from '../components/reader'
import { KitList, shippedText, TryFacts } from '../components/try-kit'
import { ago } from '../format'
import { useHeldList } from '../held-list'
import { HomeIcon } from '../home-mark'
import { viewKeysFree } from '../layers'
import type { Model } from '../model'
import { useMotion } from '../settings'
import { READ_ONLY_WHY, writeTitle } from '../read-only'
import { pressVerdict, type NoteVerdict } from '../verdict-step'

type Verdict = 'works' | 'broken' | 'cant' | 'skip'

const KINDS = ['Confirm', 'Try', 'Judge'] as const
type Kind = (typeof KINDS)[number]
type Filter = 'All' | Kind
const HINT: Record<Filter, string> = {
  All: 'Recall it, test it, or give your take.',
  Confirm: 'Already used it? Answer from memory.',
  Try: 'Follow the steps and check the result.',
  Judge: 'Decide if it works for you. No review needed.',
}

// older kits without a leading verb stay available as ordinary trials
function checkLabel(bead: BeadSummary) {
  const title = (bead.tryTitle || bead.cards?.tryKit?.title || bead.title).trim()
  const verb = title.split(/\s/, 1)[0]?.toLowerCase()
  const kind = KINDS.find((k) => k.toLowerCase() === verb)
  return { kind: kind ?? 'Try', text: kind ? title.slice(kind.length).trimStart() : title }
}

const VERDICTS: { value: Verdict; label: string; key: string; className: string }[] = [
  { value: 'works', label: 'Works', key: '1', className: 'good' },
  { value: 'broken', label: 'Still broken', key: '2', className: 'bad' },
  { value: 'cant', label: 'Couldn’t check', key: '3', className: '' },
  { value: 'skip', label: 'Skip for now', key: 's', className: 'skip' },
]

const VERDICT_MARK: Record<Verdict, string> = { works: '✓', broken: '✗', cant: '?', skip: '→' }

const VERDICT_WORD: Record<'works' | NoteVerdict, string> = { works: 'Works', broken: 'Still broken', cant: 'Couldn’t check' }

/** how long a given verdict shows on its bead before the next one comes up */
const MOVE_ON_MS = 450

/** the next row after `from` with no verdict and still on the board, wrapping round */
export function nextOpen(rows: { id: string }[], from: number, given: Record<string, unknown>, left: Set<string>): number | null {
  for (let step = 1; step <= rows.length; step++) {
    const at = (from + step) % rows.length
    const id = rows[at]!.id
    if (!given[id] && !left.has(id)) return at
  }
  return null
}

export function RunThrough({ model, onOpen, onHome }: { model: Model; onOpen: (id: string) => void; onHome: (id: string) => void }) {
  const { rows, left } = useHeldList(model.tries)
  const [selected, setSelected] = useState<Filter>('All')
  const groups: Record<Filter, BeadSummary[]> = { All: rows, Confirm: [], Try: [], Judge: [] }
  for (const bead of rows) groups[checkLabel(bead).kind].push(bead)
  const filter = groups[selected].length ? selected : 'All'
  const tries = groups[filter]
  const readOnly = model.board.readOnly
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [given, setGiven] = useState<Record<string, Verdict>>({})
  // verdicts on their way: bd takes seconds per verdict, so the run moves on at once and the
  // write finishes behind it. a failed one loses its mark and keeps its note for another go
  const [inFlight, setInFlight] = useState<Record<string, true>>({})
  const [failures, setFailures] = useState<
    Record<string, { result: WriteResult; verdict: NoteVerdict | null; sent: 'works' | NoteVerdict; note: string }>
  >({})
  const box = useRef<HTMLTextAreaElement>(null)
  const found = tries.findIndex((b) => b.id === currentId)
  const index = found >= 0 ? found : 0
  const current: BeadSummary | undefined = tries[index]
  const detail = useDetail(current?.id ?? null)
  const activeRow = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const row = activeRow.current
    const list = row?.closest('ol')
    if (!row || !list || list.scrollHeight <= list.clientHeight) return
    const top = row.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (top < 0) list.scrollTop += top
    else if (top + row.offsetHeight > list.clientHeight) list.scrollTop += top + row.offsetHeight - list.clientHeight
  }, [filter, current?.id])
  // the open note and its words are the reader's own drafts for the check, by bead: looking at
  // another check and coming back finds them, and so does opening the bead in the reader
  const [askingDraft, setAskingDraft] = useDraft(`verdict-asking:${current?.id ?? ''}`)
  const asking = (askingDraft || null) as NoteVerdict | null
  const setAsking = (verdict: NoteVerdict | null) => setAskingDraft(verdict ?? '')
  const [note, setNote] = useDraft(`verdict-note:${current?.id ?? ''}`)
  // the bead on screen right now, for writes that finish after you moved on
  const shown = useRef({ id: current?.id, filter })
  shown.current = { id: current?.id, filter }

  // the next checks are read ahead, so each one is whole the moment it comes up
  const ahead = [1, 2].map((step) => tries[(index + step) % Math.max(tries.length, 1)]?.id).filter((id): id is string => !!id && id !== current?.id)
  const aheadKey = ahead.join(' ')
  useEffect(() => {
    for (const id of aheadKey.split(' ').filter(Boolean)) void prefetchDetail(id)
  }, [aheadKey])

  const motion = useMotion()
  const goTo = (at: number) => {
    const bead = tries[Math.max(0, Math.min(at, tries.length - 1))]
    if (!bead || bead.id === current?.id) return
    setCurrentId(bead.id)
  }

  const give = async (verdict: Verdict) => {
    if (!current) return
    const bead = current
    const marks = { ...given, [bead.id]: verdict }
    const after = nextOpen(tries, index, marks, left)
    if (verdict === 'skip') {
      setGiven(marks)
      if (after !== null) goTo(after)
      return
    }
    if (!detail.data?.summary.tryRevision || readOnly || inFlight[bead.id] || (left.has(bead.id) && !failures[bead.id])) return
    // works and still broken settle a check once: back on it before the board drops it, the keys stay quiet
    if ((given[bead.id] === 'works' || given[bead.id] === 'broken') && !failures[bead.id]) return
    const step = pressVerdict(asking, note, verdict)
    if (step.kind === 'ask') {
      setAsking(step.verdict)
      requestAnimationFrame(() => box.current?.focus())
      return
    }
    if (step.kind === 'focus') {
      box.current?.focus()
      return
    }
    setGiven(marks)
    setInFlight((f) => ({ ...f, [bead.id]: true }))
    setFailures(({ [bead.id]: _, ...rest }) => rest)
    setAsking(null)
    setNote('')
    const moving = setTimeout(() => {
      if (shown.current.id === bead.id && shown.current.filter === filter && after !== null) setCurrentId(tries[after]!.id)
    }, MOVE_ON_MS)
    // the toast names the check as its card does
    const result = await writes.verdict({ ...detail.data.summary, title: detail.data.tryKit?.title || detail.data.summary.title }, step.verdict, step.note)
    setInFlight(({ [bead.id]: _, ...rest }) => rest)
    // a verdict that saved is the end of this try: its ticks go. a failed one keeps them for another go
    if (result.saved) dropDraft(`try-ticks:${bead.id}`)
    if (!result.saved) {
      clearTimeout(moving)
      const back = step.verdict === 'works' ? null : step.verdict
      setGiven(({ [bead.id]: _, ...rest }) => rest)
      setFailures((f) => ({ ...f, [bead.id]: { result, verdict: back, sent: step.verdict, note: step.note ?? '' } }))
      // the note goes back on its check, shown or not, unless something was typed there since
      if (back) setAsking(back)
      setNote((now) => now || (step.note ?? ''))
    }
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // only while the run-through is what he looks at: not behind the reader, the lightbox or the
      // settings, and never while he types
      if (!viewKeysFree(event)) return
      const verdict = VERDICTS.find((v) => v.key === event.key)
      if (verdict) {
        event.preventDefault()
        void give(verdict.value)
      } else if (event.key === 'j' || event.key === 'ArrowDown') {
        event.preventDefault()
        goTo(index + 1)
      } else if (event.key === 'k' || event.key === 'ArrowUp') {
        event.preventDefault()
        goTo(index - 1)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!current) {
    return (
      <div className="run-empty">
        <h1>Nothing is ready to try.</h1>
        <p className="takeaway">When an agent ships something only you can check, it lands here.</p>
      </div>
    )
  }
  const done = tries.filter((b) => given[b.id] && given[b.id] !== 'skip').length
  const firstIn = (kind: Filter) => {
    const group = groups[kind]
    return group.find((b) => b.id === current.id) ?? group.find((b) => !given[b.id] && !left.has(b.id)) ?? group[0]
  }

  // on a phone the list sits under the check, so a pick brings the check back into view
  const pick = (i: number) => {
    goTo(i)
    if (!window.matchMedia('(max-width: 900px)').matches) return
    requestAnimationFrame(() => document.querySelector('.run-one')?.scrollIntoView({ block: 'start', behavior: motion === 'full' ? 'smooth' : 'auto' }))
  }

  return (
    <div className="run">
      <aside className="run-list" aria-label="Everything ready to try">
        <header className="run-progress">
          <div className="run-heading">
            <h1>Ready to try</h1>
            <span>{done} of {tries.length} answered</span>
          </div>
          <div className="bar" aria-hidden="true">
            <span style={{ width: `${(done / tries.length) * 100}%` }} />
          </div>
          <div className="segmented run-filters" role="group" aria-label="Filter checks">
            {(['All', ...KINDS] as const).map((kind) => {
              const target = firstIn(kind)
              const warm = () => { if (target && target !== current) void prefetchDetail(target.id) }
              return (
                <button
                  type="button"
                  key={kind}
                  className={filter === kind ? 'on' : ''}
                  aria-pressed={filter === kind}
                  disabled={!target}
                  title={HINT[kind]}
                  onPointerEnter={warm}
                  onFocus={warm}
                  onClick={() => {
                    setSelected(kind)
                    setCurrentId(target?.id ?? null)
                  }}
                >
                  {kind} <span>{groups[kind].length}</span>
                </button>
              )
            })}
          </div>
          <p className="takeaway" aria-live="polite">{HINT[filter]}</p>
        </header>
        <ol key={filter}>
          {tries.map((bead, i) => {
            const label = checkLabel(bead)
            const verdict = given[bead.id]
            const gone = left.has(bead.id) && !verdict
            return (
              <li key={bead.id}>
                <button
                  type="button"
                  ref={i === index ? activeRow : null}
                  aria-current={i === index ? 'true' : undefined}
                  onPointerEnter={() => void prefetchDetail(bead.id)}
                  onFocus={() => void prefetchDetail(bead.id)}
                  className={`run-item ${i === index ? 'on' : ''} ${verdict ? `v-${verdict}` : ''} ${gone ? 'v-gone' : ''} ${inFlight[bead.id] ? 'sending' : ''} ${failures[bead.id] ? 'v-failed' : ''}`}
                  onClick={() => pick(i)}
                  title={gone ? 'settled somewhere else since this sitting started' : undefined}
                >
                  <HomeIcon mark={model.markOf(bead.id)} size="small" />
                  <span className="run-item-title">
                    <span className="run-kind" data-kind={label.kind}>{label.kind}</span> {label.text}
                  </span>
                  <span className="run-item-mark">{failures[bead.id] ? '!' : verdict ? VERDICT_MARK[verdict] : gone ? '·' : ''}</span>
                </button>
              </li>
            )
          })}
        </ol>
        <p className="run-keys">J / K to move · 1–3 to answer · S to skip</p>
      </aside>
      <TryOne
        key={current.id}
        bead={current}
        detail={detail}
        model={model}
        verdict={given[current.id]}
        settled={left.has(current.id) && !failures[current.id]}
        readOnly={readOnly}
        sending={!!inFlight[current.id]}
        asking={asking}
        note={note}
        onNote={setNote}
        onCancelNote={() => setAsking(null)}
        box={box}
        failed={failures[current.id]?.result ?? null}
        onGive={(v) => void give(v)}
        onOpen={onOpen}
        onHome={onHome}
        position={index + 1}
        total={tries.length}
        elsewhere={Object.entries(failures)
          .filter(([id]) => id !== current.id)
          .map(([id, f]) => ({ id, title: rows.find((b) => b.id === id)?.title ?? id, verdict: f.sent, message: f.result.message }))}
        onBack={(id) => {
          if (!tries.some((b) => b.id === id)) setSelected('All')
          setCurrentId(id)
        }}
      />
    </div>
  )
}

function TryOne({
  bead,
  detail,
  model,
  verdict,
  settled,
  readOnly,
  sending,
  asking,
  note,
  onNote,
  onCancelNote,
  box,
  failed,
  onGive,
  onOpen,
  onHome,
  position,
  total,
  elsewhere,
  onBack,
}: {
  /** verdicts on other checks that did not save after the run moved on */
  elsewhere: { id: string; title: string; verdict: 'works' | NoteVerdict; message: string }[]
  onBack: (id: string) => void
  bead: BeadSummary
  detail: ReturnType<typeof useDetail>
  model: Model
  verdict: Verdict | undefined
  /** off the board already: a verdict here or elsewhere settled it */
  settled: boolean
  readOnly: boolean
  sending: boolean
  asking: NoteVerdict | null
  note: string
  onNote: (text: string) => void
  onCancelNote: () => void
  box: React.RefObject<HTMLTextAreaElement | null>
  failed: WriteResult | null
  onGive: (v: Verdict) => void
  onOpen: (id: string) => void
  onHome: (id: string) => void
  position: number
  total: number
}) {
  const { data, isLoading } = detail
  const lightbox = useLightbox()
  // the steps ticked so far are kept per check beside the drafts: another check and back finds them
  const [ticked, setTicked] = useDraftSet(`try-ticks:${bead.id}`)
  const home = model.homeOf(bead.id)
  const mark = model.markOf(bead.id)
  const kit = data ? data.tryKit : bead.cards?.tryKit
  const pictures = data?.pictures ?? bead.pictures
  // never "shipped" with nothing after it: the kit's date, else the board's, else no label
  const shipped = kit ? shippedText(kit) : bead.shipped ? shippedText({ shipped: bead.shipped, commit: null }) : null
  return (
    <article className="run-one">
      {elsewhere.length > 0 && (
        <div className="run-failed" role="alert">
          {elsewhere.map((failure) => (
            <p key={failure.id} className="write-notice refused">
              Your {VERDICT_WORD[failure.verdict]} verdict on <b>{failure.title}</b> did not save: {failure.message}{' '}
              <button type="button" className="link" onClick={() => onBack(failure.id)}>
                Back to it
              </button>
            </p>
          ))}
        </div>
      )}
      <div className="run-crumbs">
        <span className="quiet">
          {position} of {total}
        </span>
        <button type="button" className="crumb-home" style={{ color: mark.color }} onClick={() => home && onHome(home.id)} disabled={!home}>
          <HomeIcon mark={mark} size="small" />
          {home?.title ?? 'No home yet'}
        </button>
        {shipped && <span className="quiet">{shipped}</span>}
      </div>
      {/* the board carries the check's title, so the heading is right before the kit loads */}
      <h2 className="run-title">{kit?.title || bead.tryTitle || bead.title}</h2>
      {(kit?.title || bead.tryTitle) && (kit?.title || bead.tryTitle) !== bead.title && <p className="run-bead-title">{bead.title}</p>}
      {bead.latest && (
        <p className="run-latest">
          <span className="quiet">{bead.latest.name}, {ago(bead.latest.at)}:</span> {bead.latest.headline}
        </p>
      )}

      <div className={`run-body ${pictures.length ? 'has-pictures' : ''}`}>
        <div className="run-check">
          {isLoading && !kit && <div className="run-placeholder" aria-label="Reading the check" role="status" />}
          {kit && <TryFacts kit={kit} />}
          {kit?.expect && (
            <p className="run-expect">
              <b>It works when</b> {kit.expect}
            </p>
          )}
          {kit && kit.steps.length > 0 && (
            <ol className="run-steps">
              {kit.steps.map((step) => (
                <li key={step.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={ticked.has(step.id)}
                      onChange={() =>
                        setTicked((t) => {
                          const n = new Set(t)
                          if (n.has(step.id)) n.delete(step.id)
                          else n.add(step.id)
                          return n
                        })
                      }
                    />
                    <span>
                      {step.title}
                      {step.note && <small>{step.note}</small>}
                    </span>
                  </label>
                </li>
              ))}
            </ol>
          )}
          {kit && <KitList items={kit.kit} />}
          {data && !kit && <p className="quiet">This bead has no check kit; its latest update says what to look at.</p>}

          <div className="verdicts">
            {VERDICTS.map((v) => {
              const writesNow = v.value !== 'skip'
              const off = writesNow && (!data?.summary.tryRevision || readOnly || settled || sending || (asking === v.value && !note.trim()))
              return (
                <button
                  key={v.value}
                  type="button"
                  className={`press verdict ${v.className} ${verdict === v.value ? 'given' : ''} ${asking === v.value ? 'asking' : ''}`}
                  disabled={off}
                  title={writesNow ? writeTitle(readOnly, settled ? 'already settled' : undefined) : undefined}
                  onClick={() => onGive(v.value)}
                >
                  {asking === v.value ? `Send: ${v.label}` : v.label} <kbd>{v.key}</kbd>
                </button>
              )
            })}
          </div>
          <VerdictNote asking={asking} note={note} onNote={onNote} box={box} onSend={() => asking && onGive(asking)} onCancel={onCancelNote} short={bead.short} instant />
          {readOnly && <p className="write-notice refused">{READ_ONLY_WHY} Skip still moves on.</p>}
          {sending && <p className="quiet small">Saving your verdict; you can move on, it finishes on its own.</p>}
          {!sending && settled && !readOnly && <p className="quiet small">{verdict && verdict !== 'skip' ? 'Your verdict is on the bead.' : 'Settled elsewhere since this sitting started.'}</p>}
          {failed && (
            <p className="write-notice refused" role="status">
              {failed.message}
            </p>
          )}
          <button type="button" className="link" onClick={() => onOpen(bead.id)}>
            Read the whole bead
          </button>
        </div>
        {pictures.length > 0 && (
          <div className="run-pictures">
            {pictures.slice(0, 3).map((picture, i) => (
              <button key={picture.key} type="button" onClick={() => lightbox.show(pictures, i, bead.title, bead.id)}>
                <img src={pictureUrl(picture.key, 960)} alt={picture.name} />
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  )
}
