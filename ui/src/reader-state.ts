// the reader's small decisions, apart from react so they can be tested: when opening a bead marks
// its reply seen, when a card counts as settled, and what a note box holds after a send
import type { BeadSummary } from './board-types'

/**
 * opening a bead with an unread agent reply stores the seen marker whatever else it waits for.
 * only a bead in the Replies lane (or one read there this visit) holds its row in that lane
 */
export function seenOnOpen(
  bead: Pick<BeadSummary, 'reply' | 'replySeen' | 'wait'>,
  markedHere: boolean,
  readThisVisit: boolean,
): { mark: boolean; hold: boolean } {
  if (!bead.reply) return { mark: false, hold: false }
  return { mark: !bead.replySeen && !markedHere, hold: bead.wait === 'reply' || readThisVisit }
}

/**
 * the check card as the screen shows the bead now: a verdict that saved here, a close from Manage
 * or a board patch settle it before the detail is read again
 */
export function checkState(
  kitLive: boolean,
  shown: Pick<BeadSummary, 'status' | 'readyToTry'>,
  settled: 'works' | 'broken' | null,
): 'live' | 'closed' | 'back' {
  if (settled === 'works' || shown.status === 'closed') return 'closed'
  if (!kitLive || settled === 'broken' || !shown.readyToTry) return 'back'
  return 'live'
}

/** the question card takes answers only while the question is live and the bead, as shown, is open */
export function askLive(questionLive: boolean, shown: Pick<BeadSummary, 'status'>): boolean {
  return questionLive && shown.status !== 'closed'
}

/** what the note box holds once a send answers: nothing new when it saved, the note back first when not */
export function boxAfterSend(saved: boolean, note: string, typedSince: string, between = '\n\n'): string {
  if (saved) return typedSince
  return typedSince.trim() ? `${note}${between}${typedSince}` : note
}
