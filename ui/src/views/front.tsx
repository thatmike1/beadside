// the front page: what waits on you in three lanes, and beside it either the strands (every
// open bead, one thread per home) or what moved lately. ready to try lives off the wall, behind
// the quiet mark in the masthead. any lane, or the side column, can take the screen
import { Maximize2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { BeadSummary } from '../board-types'
import { BeadRow } from '../components/bead-row'
import { LaneCard } from '../components/lane-card'
import { ArrangeControl, AsList, ByHome, tapeOf, useArrange } from '../components/max-arrange'
import { MaxPanel } from '../components/max-panel'
import { Moved } from '../components/moved'
import { Clear, useCleared } from '../components/clear'
import { Roll } from '../components/roll'
import { Strands } from '../components/strands'
import { WaitChart } from '../components/wait-chart'
import { useFill } from '../fill'
import { plural } from '../format'
import { WAIT_COPY, type Model } from '../model'
import { usePresence } from '../presence'
import type { Maxed } from '../route'
import { LooseEndsLine } from './loose-ends'
import { useSettings } from '../settings'

interface Nav {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
}

type LaneKind = Exclude<Maxed, 'side'>
type Side = 'strands' | 'moved'
const SIDE_KEY = 'beadside.e.side'
// at this width the lanes and the side column sit next to each other, and the page fits the
// screen: the side column scrolls inside itself and the lanes fill its height with whole rows
const FIT_WIDTH = 1880
// a cleared row: a sweep of the lane's colour, then it slides out and its gap closes
const LEAVE_MS = 620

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

/** the beads in a lane, newest wait first. decide holds the asks and quick jobs too */
export function laneBeads(model: Model, kind: LaneKind): BeadSummary[] {
  if (kind === 'decide')
    return [...model.wall.decide, ...model.wall.ask, ...model.wall.quick].sort((a, b) => (b.waitAt ?? '').localeCompare(a.waitAt ?? ''))
  // replies read this visit hold their place, dimmed, until a reload or view switch
  if (kind === 'reply') return model.replies
  return model.wall[kind]
}

/** what a lane's big number says: the rows that still wait. replies read this visit stay in the
 * lane, dimmed, but no longer count, so the lane and the statement agree */
export function laneCount(model: Model, beads: BeadSummary[], kind: LaneKind): number {
  return kind === 'reply' ? beads.filter((b) => !model.readReplies.has(b.id)).length : beads.length
}

export function Front(props: Nav & { max: Maxed | null; onMax: (which: Maxed) => void; onRestore: () => void; onLoose: () => void }) {
  const { model, max, onMax, onRestore } = props
  const nav = { model, selected: props.selected, onOpen: props.onOpen, onHome: props.onHome }
  const [side, setSide] = useState<Side>(() => (localStorage.getItem(SIDE_KEY) === 'moved' ? 'moved' : 'strands'))
  useEffect(() => {
    localStorage.setItem(SIDE_KEY, side)
  }, [side])
  const frontRef = useRef<HTMLDivElement>(null)
  const fit = useWide(frontRef, FIT_WIDTH)
  const lane = { ...nav, fit, onMax }

  return (
    <>
      <div className={`front ${fit ? 'fit' : ''}`} ref={frontRef} inert={max !== null || undefined}>
        <Statement model={model} onLoose={props.onLoose} onOpen={props.onOpen} />
        <div className="front-grid">
          <div className="wall">
            <Lane kind="decide" beads={laneBeads(model, 'decide')} {...lane} />
            <Lane kind="reply" beads={laneBeads(model, 'reply')} {...lane} />
            <Lane kind="talk" beads={laneBeads(model, 'talk')} {...lane} />
          </div>
          <section className="side" aria-label={side === 'strands' ? 'Strands' : 'What moved'} data-max-source="side">
            <SideHead model={model} side={side} setSide={setSide} onMax={() => onMax('side')} />
            <div className="side-body" key={side}>
              {side === 'strands' ? <Strands {...nav} /> : <Moved {...nav} />}
            </div>
          </section>
        </div>
      </div>
      {max && max !== 'side' && <MaxLane key={max} kind={max} beads={laneBeads(model, max)} {...nav} onRestore={onRestore} />}
      {max === 'side' && (
        <MaxPanel
          which="side"
          className="max-side"
          label={side === 'strands' ? 'Strands, maximized' : 'What moved, maximized'}
          onRestore={onRestore}
          head={<SideHead model={model} side={side} setSide={setSide} />}
        >
          <SideFill key={side} side={side}>
            {side === 'strands' ? <Strands {...nav} wide /> : <Moved {...nav} wide />}
          </SideFill>
        </MaxPanel>
      )}
    </>
  )
}

/** the strands, maximized, fill the panel the way the lane cards do; what moved is a long feed and keeps its grid */
function SideFill({ side, children }: { side: Side; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useFill(ref, { minCol: 560, maxCol: 1060, baseCol: 680, maxZoom: 1.3, gap: 64, count: 99 }, side === 'strands')
  return (
    <div ref={ref} className={side === 'strands' ? 'side-fill' : undefined}>
      {children}
    </div>
  )
}

function SideHead({ model, side, setSide, onMax }: { model: Model; side: Side; setSide: (side: Side) => void; onMax?: () => void }) {
  return (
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
        {side === 'strands' ? 'Everything open, one thread per home. Left of the knot is yours.' : 'The newest word on each bead an agent touched this week'}
      </p>
      {onMax && <MaxButton label={side === 'strands' ? 'Strands' : 'What moved'} onClick={onMax} />}
    </div>
  )
}

function MaxButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="press max-button" onClick={onClick} aria-label={`${label}: take the screen`} title="Take the screen">
      <Maximize2 size={15} strokeWidth={2.5} aria-hidden="true" />
    </button>
  )
}

function Statement({ model, onLoose, onOpen }: { model: Model; onLoose: () => void; onOpen: (id: string) => void }) {
  const chart = useSettings().waitChart === 'show'
  const calls = model.wall.decide.length + model.wall.ask.length + model.wall.quick.length
  const replies = model.wall.reply.length
  const talks = model.wall.talk.length
  const parts: React.ReactNode[] = []
  if (calls)
    parts.push(
      <span key="c" className="n w-decide">
        <Roll value={calls} /> {calls === 1 ? 'call' : 'calls'}
      </span>,
    )
  if (replies)
    parts.push(
      <span key="r" className="n w-reply">
        <Roll value={replies} /> {replies === 1 ? 'reply' : 'replies'}
      </span>,
    )
  return (
    <header className="statement">
      <div className="statement-row">
      <div className="statement-words">
        <h1>
          {parts.length === 0 ? (
            <span className="all-clear">Nothing waits on you right now.</span>
          ) : (
            <>
              {join(parts)} {calls + replies === 1 ? 'waits' : 'wait'} on you.
            </>
          )}
        </h1>
        <p>
          {talks > 0 && (
            <>
              <span className="n w-talk">
                <Roll value={talks} /> {talks === 1 ? 'thing wants' : 'things want'}
              </span>{' '}
              a talk first.{' '}
            </>
          )}
          <Roll value={model.openCount} /> open in all, <Roll value={model.feed.length} /> moved this week.
        </p>
        {model.pinned.length > 0 && <Pinned beads={model.pinned} />}
        <LooseEndsLine model={model} onGo={onLoose} />
      </div>
      {chart && (
        <div className="wait-slot">
          <WaitChart model={model} onOpen={onOpen} />
        </div>
      )}
      </div>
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
// measuring never moves anything. what it cannot show opens in the maximized lane
function Lane({
  kind,
  beads,
  model,
  selected,
  onOpen,
  fit,
  onMax,
}: Nav & { kind: LaneKind; beads: BeadSummary[]; fit: boolean; onMax: (which: Maxed) => void }) {
  const [fits, setFits] = useState(beads.length)
  const rowsRef = useRef<HTMLDivElement>(null)
  const copy = WAIT_COPY[kind]
  const present = usePresence(beads, (b) => b.id, LEAVE_MS)
  const waiting = laneCount(model, beads, kind)
  const cleared = useCleared(waiting)

  useLayoutEffect(() => {
    const box = rowsRef.current
    if (!fit || !box) return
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
  }, [fit, present.length])

  const shown = fit ? present : present.slice(0, LANE_LIMIT + present.filter((p) => p.leaving).length)
  const visible = fit ? Math.min(fits, present.length) : shown.length
  const hidden = beads.length - present.slice(0, visible).filter((p) => !p.leaving).length
  const empty = beads.length === 0 && present.length === 0
  return (
    <section
      className={`lane w-${kind} ${empty ? 'empty' : ''} ${cleared ? 'cleared' : ''}`}
      data-max-source={kind}
      aria-label={copy.title}
    >
      <header className="lane-head">
        <Roll value={waiting} className="lane-count" />
        <span className="lane-name">
          <h2>{copy.title}</h2>
          <p className="takeaway">{waiting ? copy.note : cleared ? 'cleared just now' : beads.length ? 'all read' : 'nothing here'}</p>
        </span>
        {beads.length > 0 && <MaxButton label={copy.title} onClick={() => onMax(kind)} />}
      </header>
      <div className="lane-rows" ref={rowsRef}>
        {shown.map(({ item: bead, key, leaving }, index) => {
          const cut = fit && index >= fits
          return (
            <div
              key={key}
              className="lane-row"
              data-cut={cut || undefined}
              data-leaving={leaving || undefined}
              data-read={model.readReplies.has(bead.id) || undefined}
              inert={cut || leaving || undefined}
            >
              <div className="lane-row-inner">
                <BeadRow
                  bead={bead}
                  model={model}
                  selected={selected === bead.id}
                  onOpen={onOpen}
                  size="compact"
                  tape={tapeOf(bead)}
                />
              </div>
            </div>
          )
        })}
        {empty && <Clear cleared={cleared} />}
      </div>
      {hidden > 0 && (
        <button type="button" className="press lane-more" onClick={() => onMax(kind)}>
          <Maximize2 size={14} strokeWidth={2.5} aria-hidden="true" />
          All {beads.length}
          <span className="lane-more-rest">, {hidden} more</span>
        </button>
      )}
    </section>
  )
}

function MaxLane({ kind, beads, model, selected, onOpen, onRestore }: Nav & { kind: LaneKind; beads: BeadSummary[]; onRestore: () => void }) {
  const copy = WAIT_COPY[kind]
  const present = usePresence(beads, (b) => b.id, LEAVE_MS)
  const waiting = laneCount(model, beads, kind)
  const cleared = useCleared(waiting)
  const pictures = beads.reduce((n, b) => n + b.pictureTotal, 0)
  const [arrange, setArrange] = useArrange()
  const cards = useRef<HTMLDivElement>(null)
  // cards grow wider and their text larger when few of them leave the panel half empty
  useFill(cards, { minCol: 400, maxCol: 860, baseCol: 520, maxZoom: 1.4, growZoom: 1.75, gap: 14, count: Math.max(1, present.length) }, arrange === 'wall')
  const shown = { present, model, selected, onOpen }
  return (
    <MaxPanel
      which={kind}
      className={`max-lane w-${kind} ${beads.length === 0 ? 'empty' : ''}`}
      label={`${copy.title}, maximized`}
      onRestore={onRestore}
      head={
        <>
          <Roll value={waiting} className="lane-count" />
          <span className="lane-name">
            <h2>{copy.title}</h2>
            <p className="takeaway">
              {waiting ? copy.note : cleared ? 'cleared just now' : beads.length ? 'all read' : 'nothing here'}
              {pictures > 0 ? `, ${plural(pictures, 'picture')} among them` : ''}
            </p>
          </span>
          {present.length > 0 && <ArrangeControl value={arrange} onChange={setArrange} />}
        </>
      }
    >
      {present.length === 0 ? (
        <Clear cleared={cleared} />
      ) : arrange === 'homes' ? (
        <ByHome {...shown} />
      ) : arrange === 'list' ? (
        <AsList {...shown} />
      ) : (
        <div className="lane-cards" ref={cards}>
          {present.map(({ item: bead, key, leaving }) => (
            <div key={key} className="lane-card-slot" data-leaving={leaving || undefined} data-read={model.readReplies.has(bead.id) || undefined} inert={leaving || undefined}>
              <LaneCard bead={bead} model={model} selected={selected === bead.id} onOpen={onOpen} />
            </div>
          ))}
        </div>
      )}
    </MaxPanel>
  )
}
