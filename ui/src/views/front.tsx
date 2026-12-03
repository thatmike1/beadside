// the front page: what waits on you in three lanes, and beside it either the strands (every
// open bead, one thread per home) or what moved lately. ready to try lives off the wall, behind
// the quiet mark in the masthead
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BeadSummary, WaitKind } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { Moved } from '../components/moved'
import { Strands } from '../components/strands'
import { plural } from '../format'
import { WAIT_COPY, type Model } from '../model'

interface Nav {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
}

type Side = 'strands' | 'moved'
const SIDE_KEY = 'beadside.e.side'
// at this width the lanes and the side column sit next to each other, and the page fits the
// screen: the side column scrolls inside itself and the lanes fill its height with whole rows
const FIT_WIDTH = 1880

function useWide(ref: React.RefObject<HTMLElement | null>, min: number): boolean {
  const [wide, setWide] = useState(false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setWide(el.clientWidth >= min)
    check()
    const observer = new ResizeObserver(check)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, min])
  return wide
}

export function Front(props: Nav) {
  const { model } = props
  const decide = [...model.wall.decide, ...model.wall.ask, ...model.wall.quick].sort((a, b) =>
    (b.waitAt ?? '').localeCompare(a.waitAt ?? ''),
  )
  const { talk } = model.wall
  const reply = model.replies
  const [side, setSide] = useState<Side>(() => (localStorage.getItem(SIDE_KEY) === 'moved' ? 'moved' : 'strands'))
  useEffect(() => {
    localStorage.setItem(SIDE_KEY, side)
  }, [side])
  const frontRef = useRef<HTMLDivElement>(null)
  const fit = useWide(frontRef, FIT_WIDTH)
  const lane = { ...props, fit }

  return (
    <div className={`front ${fit ? 'fit' : ''}`} ref={frontRef}>
      <Statement model={model} />
      <div className="front-grid">
        <div className="wall">
          <Lane kind="decide" beads={decide} {...lane} />
          <Lane kind="reply" beads={reply} {...lane} />
          <Lane kind="talk" beads={talk} {...lane} />
        </div>
        <section className="side" aria-label={side === 'strands' ? 'Strands' : 'What moved'}>
          <div className="side-head">
            <div className="toggle" role="tablist" aria-label="What the column shows">
              <button type="button" role="tab" aria-selected={side === 'strands'} className="press" onClick={() => setSide('strands')}>
                Strands
              </button>
              <button type="button" role="tab" aria-selected={side === 'moved'} className="press" onClick={() => setSide('moved')}>
                What moved <span className="toggle-count">{model.feed.length}</span>
              </button>
            </div>
            <p className="takeaway">
              {side === 'strands'
                ? 'Everything open, one thread per home. Left of the knot is yours.'
                : 'The newest word on each bead an agent touched this week'}
            </p>
          </div>
          <div className="side-body" key={side}>
            {side === 'strands' ? <Strands {...props} /> : <Moved {...props} />}
          </div>
        </section>
      </div>
    </div>
  )
}

function Statement({ model }: { model: Model }) {
  const calls = model.wall.decide.length + model.wall.ask.length + model.wall.quick.length
  const replies = model.wall.reply.length
  const talks = model.wall.talk.length
  const parts: React.ReactNode[] = []
  if (calls) parts.push(<span key="c" className="n w-decide">{plural(calls, 'call')}</span>)
  if (replies) parts.push(<span key="r" className="n w-reply">{plural(replies, 'reply', 'replies')}</span>)
  return (
    <header className="statement">
      <h1>
        {parts.length === 0 ? (
          'Nothing waits on you right now.'
        ) : (
          <>
            {join(parts)} {calls + replies === 1 ? 'waits' : 'wait'} on you.
          </>
        )}
      </h1>
      <p>
        {talks > 0 ? `${plural(talks, 'thing')} ${talks === 1 ? 'wants' : 'want'} a talk first. ` : ''}
        {model.openCount} open in all, {model.feed.length} moved this week.
      </p>
      {model.pinned.length > 0 && <Pinned beads={model.pinned} />}
    </header>
  )
}

function Pinned({ beads }: { beads: BeadSummary[] }) {
  return (
    <p className="pinned">
      Pinned:{' '}
      {beads.map((b, i) => (
        <span key={b.id}>
          {i > 0 ? ', ' : ''}
          {b.title.split(/[:(]/)[0]}
        </span>
      ))}
    </p>
  )
}

function join(parts: React.ReactNode[]): React.ReactNode[] {
  return parts.flatMap((part, index) => {
    if (index === 0) return [part]
    return [index === parts.length - 1 ? ' and ' : ', ', part]
  })
}

const LANE_LIMIT = 5

// a lane shows five rows when the page stacks. side by side with the strands it shows as many
// whole rows as its height holds: every row is laid out, the ones past the fold are hidden, so
// measuring never moves anything
function Lane({ kind, beads, model, selected, onOpen, fit }: Nav & { kind: WaitKind; beads: BeadSummary[]; fit: boolean }) {
  const [all, setAll] = useState(false)
  const [fits, setFits] = useState(beads.length)
  const rowsRef = useRef<HTMLDivElement>(null)
  const copy = WAIT_COPY[kind]
  const fitting = fit && !all

  useLayoutEffect(() => {
    const box = rowsRef.current
    if (!fitting || !box) return
    const count = () => {
      const limit = box.getBoundingClientRect().top + box.clientHeight
      let n = 0
      for (const row of Array.from(box.children)) {
        if (row.getBoundingClientRect().bottom > limit + 0.5) break
        n++
      }
      setFits(n)
    }
    count()
    const observer = new ResizeObserver(count)
    observer.observe(box)
    return () => observer.disconnect()
  }, [fitting, beads.length])

  const shown = fit || all ? beads : beads.slice(0, LANE_LIMIT)
  const hidden = fitting ? beads.length - fits : beads.length - shown.length
  return (
    <section className={`lane w-${kind} ${beads.length === 0 ? 'empty' : ''} ${all ? 'all' : ''}`}>
      <header className="lane-head">
        <span className="lane-count">{beads.length}</span>
        <span>
          <h2>{copy.title}</h2>
          <p className="takeaway">{beads.length ? copy.note : 'nothing here'}</p>
        </span>
      </header>
      <div className="lane-rows" ref={rowsRef}>
        {shown.map((bead, index) => {
          const cut = fitting && index >= fits
          return (
            <div key={bead.id} className="lane-row" data-cut={cut || undefined} data-read={model.readReplies.has(bead.id) || undefined} inert={cut || undefined}>
              <BeadRow
                bead={bead}
                model={model}
                selected={selected === bead.id}
                onOpen={onOpen}
                size="compact"
                tape={bead.wait === 'quick' ? 'quick job' : bead.wait === 'ask' ? 'answer' : null}
              />
            </div>
          )
        })}
      </div>
      {(hidden > 0 || all) && (
        <button type="button" className="press lane-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${beads.length}`}
        </button>
      )}
    </section>
  )
}
