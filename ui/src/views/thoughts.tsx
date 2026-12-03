// random thoughts: captured raw, not backlog. split by who wrote them down: the ones in your own
// words (typed into a capture box, or dictated to an assistant) and the ones an agent filed from a
// conversation or its own work. each side keeps its own icon so the two never blend
import { Bot, PenLine } from 'lucide-react'
import { useState } from 'react'
import { useSession } from '../api'
import { writes, type WriteResult } from '../writes'
import { boxAfterSend } from '../reader-state'
import { READ_ONLY_WHY, writeTitle } from '../read-only'
import type { BeadSummary } from '../board-types'
import { Entry } from '../components/entry'
import { ago, plural } from '../format'
import { laneInk, themed, type HomeMark } from '../home-mark'
import type { Model } from '../model'

const YOURS_MARK: HomeMark = { Icon: PenLine, color: themed('#b4235a', '#f2709c'), fill: themed('#fde1e6', '#3a1b27') }
const AGENT_MARK: HomeMark = { Icon: Bot, color: themed('#5b5e66', '#a3a6ac'), fill: themed('#e4e5e0', '#2a2b2f') }

function byWords(bead: BeadSummary): string {
  const f = bead.filedBy
  if (f.kind === 'you') return 'you typed it'
  if (f.kind === 'via') return `you, through ${f.name}`
  if (f.kind === 'agent') return `${f.name} wrote it down`
  return 'shared git name, likely an agent'
}

export function ThoughtsView({ model, selected, onOpen }: { model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<WriteResult | null>(null)
  const [sending, setSending] = useState(false)
  const readOnly = model.board.readOnly
  const labels = useSession().data?.config.capture.labels ?? []
  const capture = async () => {
    const title = text.trim()
    if (!title || sending || readOnly) return
    // the box is ready for the next one at once; the toast says what it filed and offers undo
    setSending(true)
    setText('')
    const answer = await writes.capture(title)
    setSending(false)
    setResult(answer)
    // not filed: the thought comes back, ahead of anything typed since
    if (!answer.saved) setText((now) => boxAfterSend(false, title, now, ' '))
  }
  const yours = model.thoughts.filter((b) => b.filedBy.kind === 'you' || b.filedBy.kind === 'via')
  const agents = model.thoughts.filter((b) => b.filedBy.kind === 'agent' || b.filedBy.kind === 'unsure')

  const column = (title: string, note: string, beads: BeadSummary[], mark: HomeMark, className: string) => (
    <section className={`thought-column ${className}`}>
      <header className="section-head">
        <h2>
          {title} <span className="group-count">{beads.length}</span>
        </h2>
        <p className="takeaway">{note}</p>
      </header>
      {beads.length === 0 && <p className="quiet empty-note">None right now.</p>}
      {beads.map((bead) => {
        const lane = model.laneOf(bead.lane)
        const home = model.homeOf(bead.id)
        return (
          <Entry
            key={bead.id}
            bead={bead}
            model={model}
            selected={selected === bead.id}
            onOpen={onOpen}
            mark={mark}
            place={
              <span style={{ color: lane ? laneInk(lane.color) : undefined }}>
                {home ? home.title : (lane?.label ?? 'no lane')}
              </span>
            }
            main={bead.title}
            sub={byWords(bead)}
            when={ago(bead.created)}
          />
        )
      })}
    </section>
  )

  return (
    <div className="thoughts-view">
      <header className="section-head wide">
        <h1>Random thoughts</h1>
        <p className="takeaway">
          {plural(model.thoughts.length, 'thought')} kept close, not counted as backlog. {yours.length} in your own words, {agents.length} written down by an
          agent.
        </p>
      </header>
      <form
        className="capture"
        onSubmit={(e) => {
          e.preventDefault()
          void capture()
        }}
      >
        <input
          value={text}
          disabled={readOnly}
          onChange={(e) => {
            setText(e.target.value)
            setResult(null)
          }}
          placeholder={readOnly ? 'Read-only board: nothing saves here' : 'Catch a thought before it goes'}
          aria-label="capture a thought"
        />
        <button type="submit" className="press primary" disabled={!text.trim() || sending || readOnly} title={writeTitle(readOnly)}>
          {sending ? 'Keeping…' : 'Keep it'}
        </button>
      </form>
      <p className={`capture-hint ${result && !result.saved ? 'write-notice refused' : ''}`} role="status">
        {result && !result.saved
          ? result.message
          : readOnly
            ? READ_ONLY_WHY
            : `Files a bead${labels.length ? ` labelled ${labels.join(' and ')}` : ''}. Undo sits in the note at the bottom for a few seconds.`}
      </p>
      <div className="thought-columns">
        {column('In your words', 'typed into a capture box, or dictated on the go', yours, YOURS_MARK, 'tc-yours')}
        {column('Written down by an agent', 'an agent filed it from a conversation or its own work', agents, AGENT_MARK, 'tc-agents')}
      </div>
    </div>
  )
}
