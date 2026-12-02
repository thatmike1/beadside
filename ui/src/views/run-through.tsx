// the ready-to-try run-through: one shipped bead at a time with its check kit, a verdict, and on
// to the next, so a whole pile goes in one sitting. verdicts go to the server like everywhere
// else (and come back "not saved" in the prototype); the run remembers them for this sitting
import { useEffect, useState } from 'react'
import { pictureUrl, useDetail, write, type WriteResult } from '../api'
import type { BeadSummary } from '../board-types'
import { useLightbox } from '../components/lightbox'
import { ago, plural } from '../format'
import { HomeIcon } from '../home-mark'
import type { Model } from '../model'

type Verdict = 'works' | 'broken' | 'cant' | 'skip'

const VERDICTS: { value: Verdict; label: string; key: string; className: string }[] = [
  { value: 'works', label: 'Works', key: '1', className: 'good' },
  { value: 'broken', label: 'Still broken', key: '2', className: 'bad' },
  { value: 'cant', label: 'Couldn’t check', key: '3', className: '' },
  { value: 'skip', label: 'Skip for now', key: 's', className: 'skip' },
]

const VERDICT_MARK: Record<Verdict, string> = { works: '✓', broken: '✗', cant: '?', skip: '→' }

export function RunThrough({ model, onOpen, onHome }: { model: Model; onOpen: (id: string) => void; onHome: (id: string) => void }) {
  const tries = model.tries
  const [index, setIndex] = useState(0)
  const [given, setGiven] = useState<Record<string, Verdict>>({})
  const [notice, setNotice] = useState<{ title: string; verdict: string; result: WriteResult } | null>(null)
  const current: BeadSummary | undefined = tries[Math.min(index, tries.length - 1)]

  const next = () => {
    // the next one without a verdict, wrapping round
    for (let step = 1; step <= tries.length; step++) {
      const at = (index + step) % tries.length
      if (!given[tries[at]!.id]) return setIndex(at)
    }
    setIndex(Math.min(index + 1, tries.length - 1))
  }

  const give = async (verdict: Verdict) => {
    if (!current) return
    setGiven((g) => ({ ...g, [current.id]: verdict }))
    if (verdict !== 'skip') {
      const result = await write(`/api/beads/${encodeURIComponent(current.id)}/verdict`, { verdict })
      setNotice({ title: current.title, verdict: VERDICTS.find((v) => v.value === verdict)!.label, result })
    } else setNotice(null)
    setTimeout(next, verdict === 'skip' ? 0 : 650)
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const verdict = VERDICTS.find((v) => v.key === event.key)
      if (verdict) {
        event.preventDefault()
        void give(verdict.value)
      } else if (event.key === 'j' || event.key === 'ArrowDown') setIndex((i) => Math.min(i + 1, tries.length - 1))
      else if (event.key === 'k' || event.key === 'ArrowUp') setIndex((i) => Math.max(i - 1, 0))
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

  return (
    <div className="run">
      <aside className="run-list" aria-label="Everything ready to try">
        <header className="run-progress">
          <h1>Ready to try</h1>
          <p className="takeaway">
            {done} of {plural(tries.length, 'check')} through this sitting. Keys: 1 works, 2 still broken, 3 couldn’t check, s skips, j and k move.
          </p>
          <div className="bar" aria-hidden="true">
            <span style={{ width: `${(done / tries.length) * 100}%` }} />
          </div>
        </header>
        <ol>
          {tries.map((bead, i) => {
            const verdict = given[bead.id]
            return (
              <li key={bead.id}>
                <button type="button" className={`run-item ${i === index ? 'on' : ''} ${verdict ? `v-${verdict}` : ''}`} onClick={() => setIndex(i)}>
                  <HomeIcon mark={model.markOf(bead.id)} size="small" />
                  <span className="run-item-title">{bead.title}</span>
                  <span className="run-item-mark">{verdict ? VERDICT_MARK[verdict] : ''}</span>
                </button>
              </li>
            )
          })}
        </ol>
      </aside>
      <TryOne key={current.id} bead={current} model={model} verdicts={given} onGive={give} notice={notice} onOpen={onOpen} onHome={onHome} position={index + 1} total={tries.length} />
    </div>
  )
}

function TryOne({
  bead,
  model,
  verdicts,
  onGive,
  notice,
  onOpen,
  onHome,
  position,
  total,
}: {
  bead: BeadSummary
  model: Model
  verdicts: Record<string, Verdict>
  onGive: (v: Verdict) => void
  notice: { title: string; verdict: string; result: WriteResult } | null
  onOpen: (id: string) => void
  onHome: (id: string) => void
  position: number
  total: number
}) {
  const { data, isLoading } = useDetail(bead.id)
  const lightbox = useLightbox()
  const [ticked, setTicked] = useState<Set<string>>(new Set())
  const home = model.homeOf(bead.id)
  const mark = model.markOf(bead.id)
  const kit = data?.tryKit
  const verdict = verdicts[bead.id]
  const pictures = data?.pictures ?? bead.pictures
  return (
    <article className="run-one">
      <div className="run-crumbs">
        <span className="quiet">
          {position} of {total}
        </span>
        <button type="button" className="crumb-home" style={{ color: mark.color }} onClick={() => home && onHome(home.id)} disabled={!home}>
          <HomeIcon mark={mark} size="small" />
          {home?.title ?? 'No home yet'}
        </button>
        <span className="quiet">shipped {ago(bead.waitAt)}</span>
      </div>
      <h2 className="run-title">{kit?.title || bead.title}</h2>
      {kit?.title && kit.title !== bead.title && <p className="run-bead-title">{bead.title}</p>}
      {bead.latest && (
        <p className="run-latest">
          <span className="quiet">{bead.latest.name}, {ago(bead.latest.at)}:</span> {bead.latest.headline}
        </p>
      )}

      <div className={`run-body ${pictures.length ? 'has-pictures' : ''}`}>
        <div className="run-check">
          {isLoading && <p className="quiet">Reading the check…</p>}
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
          {kit && kit.kit.length > 0 && (
            <ul className="kit">
              {kit.kit.map((item, i) => (
                <li key={i}>
                  <span className="kit-label">{item.label}</span>
                  {item.href ? (
                    <a href={item.href} target="_blank" rel="noreferrer">
                      {item.value}
                    </a>
                  ) : (
                    <code>{item.value}</code>
                  )}
                </li>
              ))}
            </ul>
          )}
          {data && !kit && <p className="quiet">This bead has no check kit; its latest update says what to look at.</p>}

          <div className="verdicts">
            {VERDICTS.map((v) => (
              <button key={v.value} type="button" className={`press verdict ${v.className} ${verdict === v.value ? 'given' : ''}`} onClick={() => onGive(v.value)}>
                {v.label} <kbd>{v.key}</kbd>
              </button>
            ))}
          </div>
          {notice && (
            <p className={`write-notice ${notice.result.saved ? 'ok' : 'refused'}`} role="status">
              {notice.verdict} on “{notice.title}”: {notice.result.message}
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
