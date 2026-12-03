// a maximized lane can be laid out three ways. the wall shows every bead in full as cards; when he
// is looking for one bead, the homes put each under the epic it lives in, and the list gives one
// line per bead so the eye runs down the titles. one choice for all three lanes, kept in this
// browser: the way he looks for a bead does not change with the lane he looks in
import { LayoutGrid, Layers, List } from 'lucide-react'
import { useState } from 'react'
import type { BeadSummary } from '../board-types'
import { fullDate, waited } from '../format'
import { HomeIcon } from '../home-mark'
import { NO_HOME, type Home, type Model } from '../model'
import type { Present } from '../presence'
import { BeadRow } from './bead-row'

export type Arrange = 'wall' | 'homes' | 'list'

const ARRANGE_KEY = 'beadside.max.arrange'
const CHOICES: { value: Arrange; label: string; Icon: typeof List }[] = [
  { value: 'wall', label: 'Wall', Icon: LayoutGrid },
  { value: 'homes', label: 'By home', Icon: Layers },
  { value: 'list', label: 'List', Icon: List },
]

const read = (): Arrange => {
  const stored = localStorage.getItem(ARRANGE_KEY)
  return stored === 'homes' || stored === 'list' ? stored : 'wall'
}

export function useArrange(): [Arrange, (next: Arrange) => void] {
  const [arrange, setArrange] = useState<Arrange>(read)
  const choose = (next: Arrange) => {
    localStorage.setItem(ARRANGE_KEY, next)
    setArrange(next)
  }
  return [arrange, choose]
}

/** the tape a lane row carries: what kind of call it is, inside the decide lane */
export const tapeOf = (bead: BeadSummary) => (bead.wait === 'quick' ? 'quick job' : bead.wait === 'ask' ? 'answer' : null)

export function ArrangeControl({ value, onChange }: { value: Arrange; onChange: (next: Arrange) => void }) {
  const at = CHOICES.findIndex((c) => c.value === value)
  const choose = (next: Arrange, from: HTMLElement) => {
    // a new arrangement starts at its top, under the head
    const scroller = from.closest('.max-scroll')
    if (scroller) scroller.scrollTop = 0
    onChange(next)
  }
  // a radio group: the arrows move the choice, one tab stop for the group
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = CHOICES[(at + step + CHOICES.length) % CHOICES.length]!
    choose(next.value, event.currentTarget)
    event.currentTarget.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus()
  }
  return (
    <div className="segmented max-arrange" role="radiogroup" aria-label="Arrange the lane" onKeyDown={onKeyDown}>
      {CHOICES.map(({ value: choice, label, Icon }) => (
        <button
          key={choice}
          type="button"
          role="radio"
          data-value={choice}
          aria-checked={choice === value}
          tabIndex={choice === value ? 0 : -1}
          className={choice === value ? 'on' : undefined}
          title={label}
          onClick={(event) => choose(choice, event.currentTarget)}
        >
          <Icon size={15} strokeWidth={2.4} aria-hidden="true" />
          <span className="arrange-label">{label}</span>
        </button>
      ))}
    </div>
  )
}

interface Group {
  home: Home | null
  items: Present<BeadSummary>[]
  waiting: number
}

/** the lane's beads under their homes: the home with most waiting first, ties in lane order, no home last */
export function groupByHome(model: Model, present: Present<BeadSummary>[]): Group[] {
  const groups = new Map<string, Group>()
  for (const entry of present) {
    const home = model.homeOf(entry.item.id)
    const key = home?.id ?? NO_HOME
    const group = groups.get(key) ?? { home, items: [], waiting: 0 }
    group.items.push(entry)
    if (!entry.leaving) group.waiting++
    groups.set(key, group)
  }
  const homeless = (g: Group) => (g.home && g.home.id !== NO_HOME ? 0 : 1)
  // sort is stable, so equal homes keep the order their first bead has in the lane
  return [...groups.values()].sort((a, b) => homeless(a) - homeless(b) || b.waiting - a.waiting)
}

interface Shown {
  present: Present<BeadSummary>[]
  model: Model
  selected: string | null
  onOpen: (id: string) => void
}

export function ByHome({ present, model, selected, onOpen }: Shown) {
  return (
    <div className="max-groups">
      {groupByHome(model, present).map(({ home, items, waiting }) => {
        const mark = home ? home.mark : model.noHome.mark
        return (
          <section key={home?.id ?? NO_HOME} className="max-group" aria-label={home?.title ?? 'No home yet'}>
            <h3 className="max-group-head">
              <HomeIcon mark={mark} />
              <span className="group-name" style={{ color: mark.color }}>
                {home?.title ?? 'No home yet'}
              </span>
              <span className="group-count">{waiting}</span>
            </h3>
            <div className="lane-rows">
              {items.map(({ item: bead, key, leaving }) => (
                <div
                  key={key}
                  className="lane-row"
                  data-leaving={leaving || undefined}
                  data-read={model.readReplies.has(bead.id) || undefined}
                  inert={leaving || undefined}
                >
                  <div className="lane-row-inner">
                    <BeadRow bead={bead} model={model} selected={selected === bead.id} onOpen={onOpen} showHome={false} size="compact" tape={tapeOf(bead)} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export function AsList({ present, model, selected, onOpen }: Shown) {
  return (
    <div className="max-list">
      {present.map(({ item: bead, key, leaving }) => {
        const home = model.homeOf(bead.id)
        const mark = model.markOf(bead.id)
        const tape = tapeOf(bead)
        const on = selected === bead.id
        return (
          <button
            key={key}
            type="button"
            className={`max-line ${on ? 'selected' : ''}`}
            aria-current={on || undefined}
            data-leaving={leaving || undefined}
            data-read={model.readReplies.has(bead.id) || undefined}
            inert={leaving || undefined}
            onClick={() => onOpen(bead.id)}
          >
            <span className="line-text">
              {tape && <span className={`tape w-${bead.wait}`}>{tape}</span>}
              <span className="line-title">{bead.title}</span>
            </span>
            <span className="line-home" style={{ color: mark.color }}>
              <HomeIcon mark={mark} size="small" />
              <span className="line-home-name">{home?.title ?? 'No home yet'}</span>
            </span>
            <span className="line-waited" title={bead.waitAt ? `waiting since ${fullDate(bead.waitAt)}` : undefined}>
              {waited(bead.waitAt)}
            </span>
          </button>
        )
      })}
    </div>
  )
}
