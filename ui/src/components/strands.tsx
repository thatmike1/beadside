// the whole open backlog as strands: one thread per home, homes grouped by money lane, the
// beads with no home on one last strand. left of the knot is what waits on you; just right of it
// sit the ready-to-try beads, drawn as green diamonds; then work in motion, open work, and parked
// beads as small dots. hover a bead for its state, click it to read, click a home to open it
import { Fragment, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { ago, plural } from '../format'
import { HomeIcon, laneInk, type HomeMark } from '../home-mark'
import { NO_HOME, WAIT_COPY, type Home, type Model } from '../model'
import { stateText } from './bead-row'

export type Kind = 'call' | 'reply' | 'talk' | 'try' | 'moving' | 'open' | 'quiet'

const ORDER: Kind[] = ['call', 'reply', 'talk', 'try', 'moving', 'open', 'quiet']
const YOURS = new Set<Kind>(['call', 'reply', 'talk'])

const KIND_WORDS: Record<Kind, string> = {
  call: 'wants your call',
  reply: 'an agent answered your note',
  talk: 'wants a talk first',
  try: 'ready to try',
  moving: 'an agent is on it',
  open: 'open',
  quiet: 'parked: snoozed or blocked',
}

function kindOf(bead: BeadSummary): Kind {
  switch (bead.wait) {
    case 'decide':
    case 'ask':
    case 'quick':
      return 'call'
    case 'reply':
      return 'reply'
    case 'talk':
      return 'talk'
    case 'try':
      return 'try'
  }
  if (bead.status === 'in_progress') return 'moving'
  if (bead.status === 'deferred' || bead.status === 'blocked') return 'quiet'
  return 'open'
}

interface Member {
  bead: BeadSummary
  kind: Kind
}

const activity = (b: BeadSummary) => b.latest?.at ?? b.updated

function membersOf(home: Home): Member[] {
  const beads = home.open.filter((b) => b.type !== 'epic' || b.wait)
  if (home.epic?.wait && !beads.includes(home.epic)) beads.push(home.epic)
  return beads
    .map((bead) => ({ bead, kind: kindOf(bead) }))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || activity(b.bead).localeCompare(activity(a.bead)))
}

export interface Tip {
  member: Member
  mark: HomeMark
  home: string
  x: number
  y: number
  below: boolean
  /** how long it has waited, where the tip sits on the waiting chart; else when it last moved */
  since?: string
}

export function Strands({
  model,
  selected,
  onOpen,
  onHome,
  wide = false,
}: {
  model: Model
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
  /** maximized: lanes side by side, and each strand says its newest word */
  wide?: boolean
}) {
  const [tip, setTip] = useState<Tip | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const cont = useContinued(root, wide)
  const groups: { key: string; title: string; note: string; color: string | null; homes: Home[] }[] = model.lanes.map((lane) => ({
    key: lane.label,
    title: lane.label,
    note: lane.note,
    color: laneInk(lane.color),
    homes: [...(model.homesByLane.get(lane.label) ?? [])],
  }))
  const unlaned = model.homesByLane.get(null) ?? []
  if (unlaned.length) groups.push({ key: '_unlaned', title: 'no lane', note: 'homes with no money-proximity label', color: null, homes: [...unlaned] })
  for (const group of groups) group.homes.sort((a, b) => membersOf(b).length - membersOf(a).length || a.title.localeCompare(b.title))

  const strand = (home: Home, lane?: string) => (
    <Fragment key={home.id}>
      {lane && cont.has(home.id) && (
        <header className="strand-lane-head cont" aria-hidden="true">
          <h3>{lane}</h3>
          <span className="takeaway">continued</span>
        </header>
      )}
      <Strand home={home} members={membersOf(home)} selected={selected} onOpen={onOpen} onHome={onHome} onTip={setTip} wide={wide} />
    </Fragment>
  )

  return (
    <div ref={root} className={`strands ${wide ? 'wide' : ''}`} onMouseLeave={() => setTip(null)}>
      <ul className="legend" aria-label="How beads are drawn">
        <li>
          <span className="sb k-call" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          wants your call
        </li>
        <li>
          <span className="sb k-reply" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          a reply to read
        </li>
        <li>
          <span className="sb k-talk" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          talk first
        </li>
        <li>
          <span className="knot" /> the knot
        </li>
        <li>
          <span className="sb k-try">
            <i />
          </span>
          ready to try
        </li>
        <li>
          <span className="sb k-moving" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          in motion
        </li>
        <li>
          <span className="sb k-open" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          open
        </li>
        <li>
          <span className="sb k-quiet" style={{ ['--h' as string]: 'var(--ink-2)' }}>
            <i />
          </span>
          parked
        </li>
      </ul>
      {groups.map((group) => {
        const members = group.homes.flatMap(membersOf)
        const yours = members.filter((m) => YOURS.has(m.kind)).length
        return (
          <section key={group.key} className="strand-lane" style={group.color ? { ['--lane' as string]: group.color } : undefined}>
            <header className="strand-lane-head">
              <h3>{group.title}</h3>
              <span className="takeaway">{group.note}</span>
              <span className="strand-lane-count">
                {yours > 0 && <em>{yours} yours</em>}
                <b>{members.length}</b>
              </span>
            </header>
            {group.homes.map((home) => strand(home, group.title))}
          </section>
        )
      })}
      {model.noHome.open.length > 0 && (
        <section className="strand-lane loose">
          <header className="strand-lane-head">
            <h3>no home yet</h3>
            <span className="takeaway">open beads under no epic, every lane</span>
          </header>
          {strand(model.noHome)}
        </section>
      )}
      {tip && <StrandTip tip={tip} />}
    </div>
  )
}

function Strand({
  home,
  members,
  selected,
  onOpen,
  onHome,
  onTip,
  wide,
}: {
  home: Home
  members: Member[]
  selected: string | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
  onTip: (tip: Tip | null) => void
  wide: boolean
}) {
  const yours = members.filter((m) => YOURS.has(m.kind))
  const rest = members.filter((m) => !YOURS.has(m.kind))
  const holds = members.some((m) => m.bead.id === selected)
  const title = home.id === NO_HOME ? 'No home yet' : home.title
  const bead = (member: Member) => (
    <StrandBead key={member.bead.id} member={member} home={home} title={title} selected={selected === member.bead.id} onOpen={onOpen} onTip={onTip} />
  )
  return (
    <div className={`strand ${holds ? 'holds-selected' : ''}`} data-home={home.id} style={{ ['--h' as string]: home.mark.color }}>
      <button type="button" className="strand-name" onClick={() => onHome(home.id)} title={`Open ${title}`}>
        <HomeIcon mark={home.mark} size="small" />
        <span className="strand-title">{title}</span>
        <b>{members.length}</b>
      </button>
      <div className="thread">
        {yours.length > 0 && (
          <span className="thread-yours">
            {yours.map(bead)}
            <span className="knot" aria-hidden="true" />
          </span>
        )}
        {rest.map(bead)}
      </div>
      {wide && <StrandLatest home={home} members={members} onOpen={onOpen} />}
    </div>
  )
}

function StrandBead({
  member,
  home,
  title,
  selected,
  onOpen,
  onTip,
}: {
  member: Member
  home: Home
  title: string
  selected: boolean
  onOpen: (id: string) => void
  onTip: (tip: Tip | null) => void
}) {
  const { bead, kind } = member
  const show = (target: HTMLElement) => {
    const box = target.getBoundingClientRect()
    const below = box.top < 300
    onTip({ member, mark: home.mark, home: title, x: box.left + box.width / 2, y: below ? box.bottom : box.top, below })
  }
  return (
    <button
      type="button"
      className={`sb k-${kind}`}
      aria-label={`${bead.title}, ${KIND_WORDS[kind]}`}
      aria-current={selected || undefined}
      onClick={() => onOpen(bead.id)}
      onMouseEnter={(e) => show(e.currentTarget)}
      onMouseLeave={() => onTip(null)}
      onFocus={(e) => show(e.currentTarget)}
      onBlur={() => onTip(null)}
    >
      <i />
    </button>
  )
}

/** the newest word under a home, for the maximized strands: what moved last, and on which bead */
function StrandLatest({ home, members, onOpen }: { home: Home; members: Member[]; onOpen: (id: string) => void }) {
  const newest = members.reduce<Member | null>((best, m) => (!best || activity(m.bead) > activity(best.bead) ? m : best), null)
  const bead = newest?.bead ?? home.epic
  const text = bead ? stateText(bead) : ''
  if (!bead || !text) return null
  return (
    <button type="button" className="strand-latest" onClick={() => onOpen(bead.id)}>
      <span className="strand-latest-text">{text}</span>
      <span className="strand-latest-meta">
        {bead.title}, {ago(activity(bead))}
      </span>
    </button>
  )
}

/**
 * maximized, the lanes flow through newspaper columns, and a long lane breaks into the next one.
 * returns the homes whose strand opens a column partway through a lane, so they can carry the
 * lane's name again. found by measuring after layout: a strand that sits left or right of the one
 * before it in its lane has moved to a new column. adding a heading can move the break, so it
 * measures again until nothing changes, a few passes at most
 */
function useContinued(ref: RefObject<HTMLDivElement | null>, enabled: boolean): Set<string> {
  const [cont, setCont] = useState<Set<string>>(() => new Set())
  const passes = useRef(0)
  const measure = useRef<() => void>(() => {})
  measure.current = () => {
    const el = ref.current
    if (!el || !enabled) return
    const next = new Set<string>()
    for (const lane of el.querySelectorAll<HTMLElement>('.strand-lane')) {
      let before: number | null = null
      for (const strand of lane.querySelectorAll<HTMLElement>(':scope > .strand')) {
        // a strand that already carries a heading is measured where its heading starts
        const head = strand.previousElementSibling?.classList.contains('cont') ? strand.previousElementSibling : strand
        const left = head.getBoundingClientRect().left
        if (before !== null && Math.abs(left - before) > 24 && strand.dataset.home) next.add(strand.dataset.home)
        before = strand.getBoundingClientRect().left
      }
    }
    setCont((now) => {
      if (now.size === next.size && [...next].every((id) => now.has(id))) return now
      if (passes.current++ > 4) return now
      return next
    })
  }
  useLayoutEffect(() => {
    measure.current()
  })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        passes.current = 0
        measure.current()
      })
    })
    observer.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [ref, enabled])
  return enabled ? cont : EMPTY
}

const EMPTY = new Set<string>()

const TIP_W = 360

export function StrandTip({ tip }: { tip: Tip }) {
  const { bead, kind } = tip.member
  const picture = bead.pictures[0]
  // keep the whole tip on screen: never the cause of a sideways scroll
  const left = Math.min(Math.max(tip.x, TIP_W / 2 + 12), window.innerWidth - TIP_W / 2 - 12)
  const wait = bead.wait ? WAIT_COPY[bead.wait] : null
  // on the body: maximized, the strands sit in a zoomed column, and a fixed box inside a zoomed
  // one is placed and sized in its zoomed space, away from the screen point the bead reports
  return createPortal(
    <div className={`strand-tip ${tip.below ? 'below' : ''}`} role="tooltip" style={{ left, top: tip.y, ['--h' as string]: tip.mark.color }}>
      {picture && <img src={pictureUrl(picture.key, 480)} alt="" />}
      <b>{bead.title}</b>
      {stateText(bead) && <span className="tip-state">{stateText(bead)}</span>}
      <small>
        <span className={`tip-kind k-${kind}`}>{wait && kind !== 'moving' ? wait.note : KIND_WORDS[kind]}</span>
        {tip.home}, {tip.since ?? `moved ${ago(activity(bead))}`}
        {bead.pictureTotal > 1 ? `, ${plural(bead.pictureTotal, 'picture')}` : ''}
      </small>
    </div>,
    document.body,
  )
}
