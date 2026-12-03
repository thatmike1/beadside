// what a verdict button does, the same rule as master's try card: Works sends at once; Still
// broken and Couldn't check first open a short note, and the open one sends once it has words.
// the server answers 400 to either without a note, so the step never sends one empty

import type { Verdict } from './api'

export type NoteVerdict = Exclude<Verdict, 'works'>

export type VerdictStep =
  | { kind: 'send'; verdict: Verdict; note: string | undefined }
  | { kind: 'ask'; verdict: NoteVerdict }
  /** the note is open and still empty: put the cursor in it */
  | { kind: 'focus' }

export const needsNote = (verdict: Verdict): verdict is NoteVerdict => verdict !== 'works'

/** pressing `pressed` while `asking` is open with `note` typed */
export function pressVerdict(asking: NoteVerdict | null, note: string, pressed: Verdict): VerdictStep {
  if (!needsNote(pressed)) return { kind: 'send', verdict: 'works', note: undefined }
  if (asking !== pressed) return { kind: 'ask', verdict: pressed }
  const text = note.trim()
  return text ? { kind: 'send', verdict: pressed, note: text } : { kind: 'focus' }
}

export const NOTE_ASK: Record<NoteVerdict, { label: string; placeholder: string; after: string }> = {
  broken: { label: 'Still broken', placeholder: 'What you saw. One line is enough.', after: 'agents pick it up from there' },
  cant: { label: 'Couldn’t check', placeholder: 'What stopped you: a dead link, no release, no device…', after: 'it stays ready to try' },
}
