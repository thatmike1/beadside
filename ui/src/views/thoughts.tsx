// random thoughts: captured raw, not backlog. a capture line on top, the thoughts below
import { useState } from 'react'
import { write, type WriteResult } from '../api'
import { BeadRow } from '../components/bead-row'
import { plural } from '../format'
import type { Model } from '../model'

export function ThoughtsView({ model, selected, onOpen }: { model: Model; selected: string | null; onOpen: (id: string) => void }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<WriteResult | null>(null)
  const capture = async () => {
    if (!text.trim()) return
    setResult(await write('/api/capture', { title: text }))
  }
  return (
    <div className="thoughts-view">
      <header className="section-head wide">
        <h1>Random thoughts</h1>
        <p className="takeaway">{plural(model.thoughts.length, 'thought')} kept close, not counted as backlog. Nobody works on them until you name one.</p>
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
        <button type="submit" className="primary" disabled={!text.trim()}>
          Keep it
        </button>
        {result && <span className={`write-notice ${result.saved ? 'ok' : 'refused'}`}>{result.message}</span>}
      </form>
      <div className="thought-grid">
        {model.thoughts.map((bead) => (
          <BeadRow key={bead.id} bead={bead} model={model} selected={selected === bead.id} onOpen={onOpen} size="compact" />
        ))}
      </div>
    </div>
  )
}
