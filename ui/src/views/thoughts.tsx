// random thoughts: captured raw, not backlog. split by who wrote them down: the ones in your own
// words (typed into a capture box, or dictated to ChatGPT) and the ones an agent filed from a
// conversation or its own work. each side keeps its own icon so the two never blend
import { Bot, PenLine } from 'lucide-react'
import { useState } from 'react'
import { write, type WriteResult } from '../api'
import type { BeadSummary } from '../board-types'
import { Entry } from '../components/entry'
import { ago, plural } from '../format'
import type { HomeMark } from '../home-mark'
import type { Model } from '../model'

const YOURS_MARK: HomeMark = { Icon: PenLine, color: '#b4235a', fill: '#fde1e6' }
const AGENT_MARK: HomeMark = { Icon: Bot, color: '#5b5e66', fill: '#e4e5e0' }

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
  const capture = async () => {
    if (!text.trim()) return
    setResult(await write('/api/capture', { title: text }))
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
              <span style={{ color: lane ? lane.color : undefined }}>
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
          onChange={(e) => {
            setText(e.target.value)
            setResult(null)
          }}
          placeholder="Catch a thought before it goes"
          aria-label="capture a thought"
        />
        <button type="submit" className="press primary" disabled={!text.trim()}>
          Keep it
        </button>
        {result && <span className={`write-notice ${result.saved ? 'ok' : 'refused'}`}>{result.message}</span>}
      </form>
      <div className="thought-columns">
        {column('In your words', 'typed into a capture box, or dictated to ChatGPT on the go', yours, YOURS_MARK, 'tc-yours')}
        {column('Written down by an agent', 'an agent filed it from a conversation or its own work', agents, AGENT_MARK, 'tc-agents')}
      </div>
    </div>
  )
}
