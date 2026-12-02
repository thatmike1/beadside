// the yellow field: search, and everything whose next move is his. colour here means "yours"

import { useState, type RefObject } from 'react'
import { useBoard } from '../board'
import { count } from '../format'
import type { Member, Want } from '../model'
import { Row } from './row'

const FOLD_AT = 4

const GROUPS: { want: Want; title: string; note: string; fold: boolean }[] = [
  { want: 'answer', title: 'Answer', note: 'a decision only you can give', fold: false },
  { want: 'reply', title: 'Replies', note: 'an agent wrote back after your note', fold: false },
  { want: 'try', title: 'Ready to try', note: 'shipped, only you can see it on the real thing', fold: true },
  { want: 'talk', title: 'Talk it through', note: 'starts with a conversation, not with work', fold: true },
]

function Group({ title, note, members, fold }: { title: string; note: string; members: Member[]; fold: boolean }) {
  const { opened } = useBoard()
  const [all, setAll] = useState(false)
  if (!members.length) return null
  const shown = fold && !all ? members.slice(0, FOLD_AT) : members
  return (
    <section className="group">
      <header className="group-head">
        <h2>{title}</h2>
        <span className="group-note">{note}</span>
        <b className="group-count">{members.length}</b>
      </header>
      {shown.map(({ bead, want }) => (
        <Row key={bead.id} bead={bead} want={want} read={want === 'reply' && Boolean(bead.reply && opened[bead.id] === bead.reply.at)} />
      ))}
      {fold && members.length > FOLD_AT ? (
        <button type="button" className="more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${members.length}`}
        </button>
      ) : null}
    </section>
  )
}

export function Field({ searchRef }: { searchRef: RefObject<HTMLInputElement | null> }) {
  const { model, query, setQuery } = useBoard()
  const { answer, reply, try: tries, talk } = model.yours
  const first = answer.length + reply.length
  const later = [
    tries.length ? `${tries.length} ready to try` : '',
    talk.length ? `${count(talk.length, 'talk')} to have` : '',
  ].filter(Boolean)
  return (
    <aside className="field" aria-label="Yours">
      <div className="brand">
        <b>beadside</b>
        <span>prototype D, read-only</span>
      </div>
      <label className="find">
        <span className="sr">Find a bead</span>
        <input
          ref={searchRef}
          type="search"
          value={query}
          placeholder="Find a bead you half remember"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setQuery('')
              event.currentTarget.blur()
            }
          }}
        />
        <kbd>/</kbd>
      </label>

      <div className="tally">
        <b className="tally-n">{first}</b>
        <p className="tally-say">
          {first === 0 ? 'Nothing waits on you.' : first === 1 ? 'bead waits on you.' : 'beads wait on you.'}
          {later.length ? <span>{` Then ${later.join(' and ')}, when you have a minute.`}</span> : null}
        </p>
      </div>

      {GROUPS.map((group) => (
        <Group key={group.want} title={group.title} note={group.note} members={model.yours[group.want]} fold={group.fold} />
      ))}
    </aside>
  )
}
