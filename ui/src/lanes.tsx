import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { fetchDetail, img, write, type Card, type Home } from './api'
import { flagWord, statusWord, useWall, type Source } from './context'
import { homeSections, LOOSE, THOUGHTS, type LaneId } from './model'
import { ago, daysBack, full, shortDate } from './time'

interface LaneProps {
  id: LaneId
  /** the question the lane answers, in the reader's words */
  title: string
  count?: number | null
  takeaway: string
  open: boolean
  onToggle(): void
  children: ReactNode
}

/** one full-height column of the wall, or its spine when folded */
export function Lane({ id, title, count, takeaway, open, onToggle, children }: LaneProps) {
  if (!open) {
    return (
      <button type="button" className={`spine lane-${id}`} data-lane={id} onClick={onToggle} title={`open "${title}"`}>
        {count != null && <span className="spine-count">{count}</span>}
        <span className="spine-title">{title}</span>
      </button>
    )
  }
  return (
    <section className={`lane lane-${id}`} data-lane={id} aria-label={title}>
      <header className="lane-head">
        <div className="lane-name">
          {count != null && <span className="lane-count">{count}</span>}
          <h2>{title}</h2>
          <button type="button" className="lane-fold" onClick={onToggle} title="fold this lane to a spine" aria-label={`fold ${title}`}>
            fold
          </button>
        </div>
        <p className="lane-takeaway">{takeaway}</p>
      </header>
      <div className="lane-body">{children}</div>
    </section>
  )
}

function Tapes({ card, skip = [] }: { card: Card; skip?: string[] }) {
  const words = card.flags.filter((flag) => !skip.includes(flag)).flatMap((flag) => flagWord(flag) ?? [])
  if (!words.length) return null
  return (
    <span className="tapes">
      {words.map((word) => (
        <span key={word} className={`tape tape-${word.split(/[ ,]/)[0]}`}>
          {word}
        </span>
      ))}
    </span>
  )
}

function Who({ card }: { card: Card }) {
  const { now } = useWall()
  const who = card.state.source === 'closed' ? 'closed' : card.state.kind === 'human' ? 'you' : card.state.by
  return (
    <span className="who" title={full(card.moved)}>
      {who ? `${who}, ` : ''}
      {ago(card.moved, now)}
    </span>
  )
}

interface RowProps {
  card: Card
  from: Source
  /** `state`: the sentence leads. `title`: the title leads, the sentence follows. `bare`: title only */
  shape: 'state' | 'title' | 'bare'
  sub?: string | null
  skipFlags?: string[]
  thumb?: boolean
}

/** a bead on the wall: its title and the one sentence that says where it stands */
export function Row({ card, from, shape, sub, skipFlags, thumb = true }: RowProps) {
  const { selection, open } = useWall()
  const current = selection?.id === card.id && selection.from === from
  const done = card.status === 'closed'
  return (
    <button
      type="button"
      className={`row as-${shape}${current ? ' is-current' : ''}${done ? ' is-done' : ''}`}
      data-bead={card.id}
      aria-current={current || undefined}
      onClick={() => open(card.id, from)}
    >
      <span className="row-text">
        {shape === 'state' ? (
          <>
            <span className="row-lead">{card.state.text || card.title}</span>
            <span className="row-under">
              <span className="row-title">{card.title}</span>
            </span>
          </>
        ) : (
          <>
            <span className="row-lead">{card.title}</span>
            {shape === 'title' && (sub ?? card.state.text) && <span className="row-under row-sentence">{sub ?? card.state.text}</span>}
          </>
        )}
        <span className="row-meta">
          {done && <span className="tape tape-done">done</span>}
          {!done && card.status !== 'open' && shape !== 'state' && <span className="status-word">{statusWord(card.status)}</span>}
          <Tapes card={card} skip={skipFlags ?? []} />
          <Who card={card} />
        </span>
      </span>
      {thumb && card.thumb && (
        <span className="row-thumb">
          <img src={img(card.thumb, 360)} alt="" loading="lazy" />
          {card.pictures > 1 && <span className="row-thumb-count">{card.pictures}</span>}
        </span>
      )}
    </button>
  )
}

function Section({ title, note, children, count }: { title: string; note?: string; count?: number; children: ReactNode }) {
  return (
    <div className="section">
      <h3 className="section-title">
        {title}
        {count != null && <span className="section-count">{count}</span>}
        {note && <span className="section-note">{note}</span>}
      </h3>
      {children}
    </div>
  )
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="fold">
      <button type="button" className="fold-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fold-mark">{open ? '−' : '+'}</span>
        {label}
      </button>
      {open && children}
    </div>
  )
}

/** a hub decision: the question, the answers as chips with the lean marked */
function AskRow({ card }: { card: Card }) {
  const { open, toast, selection } = useWall()
  const ask = card.ask!
  const current = selection?.id === card.id && selection.from === 'wants'
  return (
    <div className={`ask${current ? ' is-current' : ''}`}>
      <button type="button" className="ask-open" data-bead={card.id} onClick={() => open(card.id, 'wants')}>
        <span className="ask-question">{ask.question}</span>
        {ask.why && <span className="row-under row-sentence">{ask.why}</span>}
        <span className="row-meta">
          <span className="row-title">{card.title}</span>
        </span>
      </button>
      <div className="chips">
        {ask.options.map((option) => (
          <button
            type="button"
            key={option.k}
            className={`chip${option.k === ask.lean ? ' is-lean' : ''}`}
            title={option.sub}
            onClick={async () => toast((await write(`/api/bead/${card.id}/answer`, { answer: option.k })).message)}
          >
            {option.k}
            {option.k === ask.lean && <span className="chip-lean">the lean</span>}
          </button>
        ))}
      </div>
    </div>
  )
}

export function WantsBody() {
  const { model } = useWall()
  const { asks, needs, due, replies, parked, count } = model.wants
  if (!count && !parked.length) return <p className="empty">Nothing waits on you. The agents have what they need.</p>
  return (
    <>
      {asks.length > 0 && (
        <Section title="a decision">
          {asks.map((card) => (
            <AskRow key={card.id} card={card} />
          ))}
        </Section>
      )}
      {needs.length > 0 && (
        <Section title="only you can unblock">
          {needs.map((card) => (
            <Row key={card.id} card={card} from="wants" shape="title" skipFlags={['needs-mike']} />
          ))}
        </Section>
      )}
      {due.length > 0 && (
        <Section title="due">
          {due.map((card) => (
            <Row key={card.id} card={card} from="wants" shape="title" sub={`due ${shortDate(card.due!)}`} />
          ))}
        </Section>
      )}
      {replies.length > 0 && (
        <Section title="answered your note" note="leaves once you open it">
          {replies.map((card) => (
            <Row key={card.id} card={card} from="wants" shape="title" />
          ))}
        </Section>
      )}
      {parked.length > 0 && (
        <Fold label={`${parked.length} more need you but are parked until later`}>
          {parked.map((card) => (
            <Row key={card.id} card={card} from="wants" shape="title" skipFlags={['needs-mike']} />
          ))}
        </Fold>
      )}
    </>
  )
}

export function TryBody() {
  const { model } = useWall()
  if (!model.tryCount) return <p className="empty">Nothing shipped is waiting for your eyes.</p>
  return (
    <>
      {model.tries.map((group) => (
        <Section key={group.key} title={group.title} count={group.items.length}>
          {group.items.map((card) => (
            <Row key={card.id} card={card} from="try" shape="bare" skipFlags={['try-it']} thumb={false} />
          ))}
        </Section>
      ))}
    </>
  )
}

export function TalkBody() {
  const { model } = useWall()
  if (!model.talkCount) return <p className="empty">No talk is waiting to happen.</p>
  return (
    <>
      {model.talks.map((group) => (
        <Section key={group.key} title={group.title} note={group.note ?? ''}>
          {group.items.map((card) => (
            <Row key={card.id} card={card} from="talk" shape="bare" skipFlags={['talk-first']} thumb={false} />
          ))}
        </Section>
      ))}
      {model.talkParked.length > 0 && (
        <Fold label={`${model.talkParked.length} parked until later`}>
          {model.talkParked.map((card) => (
            <Row key={card.id} card={card} from="talk" shape="bare" skipFlags={['talk-first']} thumb={false} />
          ))}
        </Fold>
      )}
    </>
  )
}

export function MovedBody() {
  const { model } = useWall()
  const [all, setAll] = useState(false)
  const groups = all ? model.moved : model.moved.slice(0, Math.max(model.movedNear, 1))
  const hidden = model.moved.slice(groups.length).reduce((sum, group) => sum + group.items.length, 0)
  if (!model.moved.length) return <p className="empty">Nothing has moved in a week.</p>
  return (
    <>
      {groups.map((group) => (
        <Section key={group.key} title={group.title} count={group.items.length}>
          {group.items.map((card) => (
            <Row key={card.id} card={card} from="moved" shape="state" />
          ))}
        </Section>
      ))}
      {hidden > 0 && (
        <button type="button" className="more" onClick={() => setAll(true)}>
          show the rest of the week, {hidden} more
        </button>
      )}
    </>
  )
}

function HomeLine({ id, title, count, moved, dot }: { id: string; title: string; count: number; moved?: string; dot?: string | null }) {
  const { home, showHome, now } = useWall()
  const quiet = moved ? daysBack(moved, now) > 6 : false
  return (
    <button type="button" className={`home-line${home === id ? ' is-current' : ''}`} aria-current={home === id || undefined} onClick={() => showHome(home === id ? null : id)}>
      {dot !== undefined && <span className="dot" style={dot ? { background: dot } : undefined} />}
      <span className="home-title">{title}</span>
      {moved && !quiet && <span className="home-moved">{ago(moved, now)}</span>}
      <span className="home-count">{count}</span>
    </button>
  )
}

export function HomesBody() {
  const { model } = useWall()
  const color = (label: string) => model.wall.lanes.find((lane) => lane.label === label)?.color ?? null
  return (
    <>
      {model.pinned.length > 0 && (
        <Section title="pinned">
          {model.pinned.map((card) => (
            <Row key={card.id} card={card} from="homes" shape="bare" thumb={false} />
          ))}
        </Section>
      )}
      {model.homesByLane.map((group) => (
        <Section key={group.key} title={group.title} note={group.note ?? ''}>
          {group.items.map((item) => (
            <HomeLine key={item.id} id={item.id} title={item.title} count={item.open} moved={item.moved} dot={color(group.key)} />
          ))}
        </Section>
      ))}
      <Section title="outside the homes">
        <HomeLine id={LOOSE} title="no home yet" count={model.loose.length} />
        <HomeLine id={THOUGHTS} title="thoughts, not backlog" count={model.thoughts.length} />
      </Section>
    </>
  )
}

/** the picture wall: the newest pictures any bead points at, each opening its bead */
function PictureWall() {
  const { model, open, selection } = useWall()
  const pictures = model.wall.pictures
  if (!pictures.length) return <p className="empty">No bead points at a picture on this machine yet.</p>
  return (
    <div className="sheet-grid">
      {pictures.map((picture) => {
        const current = selection?.id === picture.bead && selection.from === 'stage'
        return (
          <button type="button" key={picture.path} className={`shot${current ? ' is-current' : ''}`} data-bead={picture.bead} onClick={() => open(picture.bead, 'stage')}>
            <img src={img(picture.path, 720)} alt={picture.name} loading="lazy" />
            <span className="shot-caption">
              <span className="shot-title">{picture.title}</span>
              <span className="who">{shortDate(picture.at)}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}

function HomeStage({ id }: { id: string }) {
  const { model, open } = useWall()
  const virtual = id === LOOSE || id === THOUGHTS
  const home: Home | undefined = model.wall.homes.find((item) => item.id === id)
  const epic = model.byId.get(id)
  const [showDone, setShowDone] = useState(false)
  // closed beads are not on the wall; they come with the home's own bead when asked for
  const done = useQuery({ queryKey: ['bead', id], queryFn: ({ signal }) => fetchDetail(id, signal), enabled: showDone && !virtual })
  const sections = homeSections(model.wall.cards, id)
  const closed = showDone && done.data ? homeSections(done.data.children, id).done : []
  const rows = (cards: Card[], bare = false) => (
    <div className="rows-grid">
      {cards.map((card) => (
        <Row key={card.id} card={card} from="stage" shape={bare ? 'bare' : 'title'} />
      ))}
    </div>
  )
  const total = sections.moving.length + sections.open.length
  return (
    <div className="home-stage">
      {epic && epic.state.text && (
        <button type="button" className="home-state" data-bead={epic.id} onClick={() => open(epic.id, 'stage')}>
          <span className="row-lead">{epic.state.text}</span>
          <span className="row-meta">
            <Tapes card={epic} />
            <Who card={epic} />
            <span className="linkish">read the home's own bead</span>
          </span>
        </button>
      )}
      {home && home.faces.length > 0 && (
        <div className="faces">
          {home.faces.map((face) => (
            <button type="button" key={face.path} className="face" onClick={() => open(face.bead, 'stage')} title={model.byId.get(face.bead)?.title}>
              <img src={img(face.path, 720)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
      {!total && !sections.parked.length && !sections.thoughts.length && <p className="empty">Nothing open here.</p>}
      {sections.moving.length > 0 && (
        <Section title="moving now" count={sections.moving.length}>
          {rows(sections.moving)}
        </Section>
      )}
      {sections.open.length > 0 && (
        <Section title={id === THOUGHTS ? 'thoughts' : 'open'} count={sections.open.length}>
          {rows(sections.open, id === THOUGHTS)}
        </Section>
      )}
      {sections.thoughts.length > 0 && (
        <Section title="thoughts" count={sections.thoughts.length} note="not counted as backlog">
          {rows(sections.thoughts, true)}
        </Section>
      )}
      {sections.parked.length > 0 && <Fold label={`${sections.parked.length} parked until later`}>{rows(sections.parked)}</Fold>}
      {home && home.closed > 0 && (
        <div className="fold">
          <button type="button" className="fold-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
            <span className="fold-mark">{showDone ? '−' : '+'}</span>
            {home.closed} done
          </button>
          {showDone && (done.isLoading ? <p className="empty">Reading the finished ones…</p> : rows(closed))}
        </div>
      )}
    </div>
  )
}

export function stageTitle(model: ReturnType<typeof useWall>['model'], home: string | null): { title: string; takeaway: string; count: number | null } {
  if (!home) return { title: 'pictures', takeaway: 'The newest pictures your beads point at. Pick one to read its bead.', count: model.wall.pictures.length }
  if (home === LOOSE) return { title: 'no home yet', takeaway: 'Open beads that sit under no epic.', count: model.loose.length }
  if (home === THOUGHTS) return { title: 'thoughts', takeaway: 'Ideas kept close. Nobody works on these until you name one.', count: model.thoughts.length }
  const found = model.wall.homes.find((item) => item.id === home)
  if (!found) return { title: 'home', takeaway: 'This home is closed or gone.', count: null }
  const moving = found.moving ? `${found.moving} moving, ` : ''
  return { title: found.title, takeaway: `${moving}${found.open} open, ${found.closed} done.`, count: found.open }
}

export function StageBody() {
  const { home, showHome } = useWall()
  if (!home) return <PictureWall />
  return (
    <>
      <button type="button" className="back" onClick={() => showHome(null)}>
        back to the pictures
      </button>
      <HomeStage key={home} id={home} />
    </>
  )
}
