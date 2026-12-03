// every write the board can make, as views call it: the change shows at once on the board, the
// server call runs, a toast says what happened (with undo where there is an inverse: priority,
// status, due, labels, capture), and the board, the bead and search refresh. a write never
// throws: it answers a WriteResult a view can show beside its button.
//
// `writes.*` work anywhere; `useWrites()` gives the same functions as react-query mutations, with
// `pending` while one runs

import { notifyManager, useMutation } from '@tanstack/react-query'
import { useMemo } from 'react'
import * as api from './api'
import { ApiError, type Status, type Verdict } from './api'
import type { BeadDetail, BeadSummary, BoardPayload, CommentView, WaitFields } from './board-types'
import { hide, hold } from './overlays'
import { keys, queryClient } from './query'
import { toasts } from './toasts'

export type { Verdict }

/** what a write did, for a notice beside the control that sent it */
export interface WriteResult {
  saved: boolean
  message: string
  /** the board was started with --read-only, so nothing can be saved */
  readOnly: boolean
}

/**
 * the fields of a bead a write needs to know its own inverse: a status change puts back the
 * status, the snooze date and why it waited, all of it
 */
export type BeadRef = Pick<BeadSummary, 'id' | 'short' | 'status' | 'priority' | 'labels' | 'due'> &
  Partial<Pick<BeadSummary, 'defer' | 'wait' | 'snoozed' | 'readyToTry' | 'assignee'>> & {
    /** a closed bead's reason, so undoing a reopen closes it with the same words */
    closeReason?: string | null
  }

/** how long a snooze lasts unless a view says otherwise; bd reads it */
export const SNOOZE_UNTIL = '+4w'

/** the id without its repo prefix, as the server's `short`: `my-repo-1x78.1` gives `1x78.1` */
export function shortOf(id: string): string {
  const base = id.replace(/(\.\d+)+$/, '')
  const cut = base.lastIndexOf('-')
  return cut > 0 ? id.slice(cut + 1) : id
}

/**
 * where bd will put a due date, so the board shows it before the write lands: +3d and +2w count
 * from now, a bare date is that day's local midnight. anything else waits for the server
 */
export function guessDue(due: string, now: Date): string | null {
  const relative = /^\+(\d+)([dw])$/.exec(due)
  if (relative) return new Date(now.getTime() + Number(relative[1]) * (relative[2] === 'w' ? 7 : 1) * 86_400_000).toISOString()
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due)
  if (date) return new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3])).toISOString()
  return null
}

/**
 * refreshes what a write to `id` can change: the board, the bead, search. a read already on its way
 * started before the write answered, so it is cancelled and asked again. resolves once the board
 * and the bead are read back
 */
export function refresh(id: string | null): Promise<void> {
  void queryClient.invalidateQueries({ queryKey: keys.search })
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: keys.board }, { cancelRefetch: true }),
    id ? queryClient.invalidateQueries({ queryKey: keys.bead(id) }, { cancelRefetch: true }) : null,
  ]).then(
    () => undefined,
    () => undefined,
  )
}

/** lays a change over the cached board and the cached detail, until the refetch replaces both */
export function patchBead(id: string, change: Partial<BeadSummary>): void {
  queryClient.setQueryData<BoardPayload>(keys.board, (board) =>
    board ? { ...board, beads: board.beads.map((b) => (b.id === id ? { ...b, ...change } : b)) } : board,
  )
  queryClient.setQueryData<BeadDetail>(keys.bead(id), (detail) => (detail ? { ...detail, summary: { ...detail.summary, ...change } } : detail))
}

/**
 * a note, an answer and a verdict answer with why the bead waits now (`waits`, read the way the
 * board reads it), and with the thread (`views`). both are laid over the board and the bead at
 * once, so the screen agrees with the toast the moment it speaks instead of a read seconds later
 */
export function landed(id: string | null, answer: unknown): void {
  if (!id || !answer || typeof answer !== 'object') return
  const { waits, views, issue } = answer as {
    waits?: WaitFields | null
    views?: CommentView[]
    issue?: { id?: string; status?: unknown; defer_until?: unknown; close_reason?: unknown }
  }
  if (waits && typeof waits === 'object' && waits.id === id) patchBead(id, waits)
  // the snooze date bd stored, not the board's guess, so an undo puts back the date the store had
  if (issue?.id === id && typeof issue.status === 'string') {
    patchBead(id, { defer: typeof issue.defer_until === 'string' && issue.defer_until ? issue.defer_until : null })
    // and the reason it was closed with, so a reopen right after the close undoes to those words
    const reason = issue.status === 'closed' && typeof issue.close_reason === 'string' ? issue.close_reason : null
    if (reason !== null) queryClient.setQueryData<BeadDetail>(keys.bead(id), (detail) => (detail ? { ...detail, closeReason: reason } : detail))
  }
  // a note's answer carries the thread as the reader shows it: the note leads the bead at once
  if (Array.isArray(views) && issue?.id === id) {
    queryClient.setQueryData<BeadDetail>(keys.bead(id), (detail) => (detail ? { ...detail, comments: views } : detail))
  }
}

/** what the board and the bead showed for the fields a patch is about to change */
interface Before {
  board: Partial<BeadSummary> | null
  detail: Partial<BeadSummary> | null
}

const pick = (summary: BeadSummary | undefined, change: Partial<BeadSummary>): Partial<BeadSummary> | null => {
  if (!summary) return null
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(change)) out[key] = (summary as unknown as Record<string, unknown>)[key]
  return out as Partial<BeadSummary>
}

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b)

/** keeps what the cached board and bead show for the fields `change` will patch */
export function before(id: string, change: Partial<BeadSummary>): Before {
  return {
    board: pick(queryClient.getQueryData<BoardPayload>(keys.board)?.beads.find((b) => b.id === id), change),
    detail: pick(queryClient.getQueryData<BeadDetail>(keys.bead(id))?.summary, change),
  }
}

/**
 * puts back what a failed write's patch replaced, field by field, where the cache still shows the
 * patch: a field a read or another write has moved since is theirs and stays
 */
export function unpatchBead(id: string, change: Partial<BeadSummary>, prior: Before): void {
  const back = (summary: BeadSummary, was: Partial<BeadSummary> | null): BeadSummary => {
    if (!was) return summary
    const out = { ...summary } as unknown as Record<string, unknown>
    for (const [key, value] of Object.entries(change)) if (same(out[key], value)) out[key] = (was as Record<string, unknown>)[key]
    return out as unknown as BeadSummary
  }
  queryClient.setQueryData<BoardPayload>(keys.board, (board) =>
    board ? { ...board, beads: board.beads.map((b) => (b.id === id ? back(b, prior.board) : b)) } : board,
  )
  queryClient.setQueryData<BeadDetail>(keys.bead(id), (detail) => (detail ? { ...detail, summary: back(detail.summary, prior.detail) } : detail))
}

/**
 * holds `change` on bead `id` until `done` settles and the reads after it land. reads on their way
 * are cancelled first, so none that started before the write can land after the patch. a write
 * that fails puts back what the patch replaced before it throws, so the failure toast never
 * speaks over a screen that still shows the change
 */
async function holding<T>(id: string | null, change: Partial<BeadSummary> | undefined, work: () => Promise<T>): Promise<T> {
  if (!id || !change) {
    try {
      const answer = await work()
      landed(id, answer)
      return answer
    } finally {
      void refresh(id)
    }
  }
  // a read already on its way started before this write: it is dropped, and asked again after
  await Promise.all([queryClient.cancelQueries({ queryKey: keys.board }), queryClient.cancelQueries({ queryKey: keys.bead(id) })])
  const prior = before(id, change)
  const release = hold(id, change)
  patchBead(id, change)
  try {
    const answer = await work()
    release()
    landed(id, answer)
    return answer
  } catch (error) {
    // nothing changed in the store: the screen goes back to what it showed before the click
    release()
    unpatchBead(id, change, prior)
    throw error
  } finally {
    // the held change goes, so no read lays a guess over the truth from here on; a read still on
    // its way started before the answer, and the refresh cancels it and asks again
    release()
    void refresh(id)
  }
}

/**
 * takes bead `id` off the board until `done` settles and the reads after it land, as holding does
 * for a change: a read already on its way started before the removal and still carries the bead,
 * so it is dropped and asked again after. a removal that fails puts the bead back where it was
 */
async function removing<T>(id: string, work: () => Promise<T>): Promise<T> {
  await queryClient.cancelQueries({ queryKey: keys.board })
  const release = hide(id)
  const was: { bead: BeadSummary | undefined; at: number } = { bead: undefined, at: -1 }
  queryClient.setQueryData<BoardPayload>(keys.board, (board) => {
    if (!board) return board
    was.at = board.beads.findIndex((b) => b.id === id)
    was.bead = board.beads[was.at]
    return was.bead ? { ...board, beads: board.beads.filter((b) => b.id !== id) } : board
  })
  try {
    return await work()
  } catch (error) {
    // nothing was removed in the store: the bead goes back where it was, unless a read put it back
    release()
    const bead = was.bead
    if (bead) {
      queryClient.setQueryData<BoardPayload>(keys.board, (board) =>
        board && !board.beads.some((b) => b.id === id) ? { ...board, beads: [...board.beads.slice(0, was.at), bead, ...board.beads.slice(was.at)] } : board,
      )
    }
    throw error
  } finally {
    release()
    void refresh(id)
  }
}

/** writes on their way; while any is, the toast says saving and offers no undo */
let inFlight = 0

/** for tests: how many writes are on their way */
export const writesInFlight = (): number => inFlight

/** true when the cached board says the server refuses writes */
function boardIsReadOnly(): boolean {
  return queryClient.getQueryData<BoardPayload>(keys.board)?.readOnly === true
}

const failure = (error: unknown): WriteResult => {
  if (error instanceof ApiError && error.readOnly) {
    return { saved: false, message: 'Not saved: this board is read-only', readOnly: true }
  }
  return { saved: false, message: error instanceof Error ? error.message : 'Not saved', readOnly: false }
}

interface Spec {
  id: string | null
  call: () => Promise<unknown>
  message: string | ((answer: unknown) => string)
  /** what the toast says while it is on its way */
  saving: string
  /** the failure toast, naming what failed; the bare message when absent */
  failed?: (message: string) => string
  optimistic?: Partial<BeadSummary>
  /** the inverse write behind the toast's undo, with the change it shows at once */
  undo?: (answer: unknown) => Inverse | null
}

interface Inverse {
  call: () => Promise<unknown>
  optimistic?: Partial<BeadSummary>
  /** the bead this inverse takes out of the store (an undone capture), gone from the board at once */
  removes?: string
}

/**
 * resolves once the query cache has handed react every change made so far. it tells its
 * subscribers a task later, so a toast raised at once would speak over a screen that still shows
 * the patch a failure just took back
 */
export const painted = (): Promise<void> => new Promise((resolve) => notifyManager.schedule(resolve))

async function run(spec: Spec): Promise<WriteResult> {
  inFlight += 1
  toasts.saving(spec.saving)
  try {
    const answer = await holding(spec.id, spec.optimistic, spec.call)
    await painted()
    inFlight -= 1
    const message = typeof spec.message === 'function' ? spec.message(answer) : spec.message
    const inverse = spec.undo?.(answer) ?? null
    // an undo belongs to the write it names: while another write is still saving, none is offered
    if (inFlight > 0) toasts.saving(`${message}. Still saving…`)
    else if (inverse) toasts.show(message, undoing(spec.id, inverse))
    else toasts.show(message)
    return { saved: true, message, readOnly: false }
  } catch (error) {
    await painted()
    inFlight -= 1
    const result = failure(error)
    toasts.fail(spec.failed && !result.readOnly ? spec.failed(result.message) : result.message)
    return result
  }
}

/** the undo behind a toast: shown at once, held over reads, counted as a write; its failure reaches the toast through runUndo */
const undoing = (id: string | null, inverse: Inverse) => async () => {
  inFlight += 1
  try {
    if (inverse.removes) await removing(inverse.removes, inverse.call)
    else await holding(id, inverse.optimistic, inverse.call)
  } catch (error) {
    await painted()
    throw error
  } finally {
    inFlight -= 1
  }
}

const labelText = (change: { add?: string[]; remove?: string[] }) =>
  [...(change.add ?? []).map((l) => `+${l}`), ...(change.remove ?? []).map((l) => `−${l}`)].join(' ')

/** `clear` takes the waiting labels off; `labels` names them for the toast (the detail's `clearable`) */
export interface ClearOptions {
  clear?: boolean
  labels?: string[]
}

const clearedText = (options: ClearOptions) =>
  options.clear ? (options.labels?.length ? `, ${options.labels.join(', ')} cleared` : ', the waiting label cleared') : ''

const STATUS_WORD: Partial<Record<Status, string>> = { closed: 'closed', deferred: 'snoozed', pinned: 'pinned', in_progress: 'in progress', blocked: 'blocked' }

/** what a bead looks like after moving to `status`, as far as the board can tell before the refetch */
export function statusPatch(bead: BeadRef, status: Status, until: string | null, now = new Date()): Partial<BeadSummary> {
  if (status === 'closed') return { status, wait: null, readyToTry: false, snoozed: false }
  if (status === 'deferred') {
    // a date bd reads relative to now shows as such; anything else waits for the server
    const guess = until ? guessDue(until, now) : null
    return { status, wait: null, snoozed: true, ...(guess ? { defer: guess } : {}) }
  }
  // open, pinned, in progress: a reopened snooze loses its date (bd undefer clears it); why it
  // waits comes back with the refetch, as the server reads it
  if (bead.status === 'deferred' || bead.snoozed) return { status, snoozed: false, defer: null }
  return { status }
}

/** the write that puts `before` back after a status change, and how it looks at once */
export function statusInverse(id: string, before: BeadRef): Inverse {
  const back = before.status
  // a snooze with its date comes back with the same date
  const until = back === 'deferred' && before.defer ? before.defer : undefined
  const optimistic: Partial<BeadSummary> = {
    status: back,
    ...(before.defer !== undefined ? { defer: before.defer } : {}),
    ...(before.wait !== undefined ? { wait: before.wait } : {}),
    ...(before.snoozed !== undefined ? { snoozed: before.snoozed } : {}),
    ...(before.readyToTry !== undefined ? { readyToTry: before.readyToTry } : {}),
    ...(before.assignee !== undefined ? { assignee: before.assignee } : {}),
  }
  // the holder goes back too: a close from the board drops another actor's claim first
  const extra = {
    ...(until ? { until } : {}),
    ...(back === 'closed' && before.closeReason ? { reason: before.closeReason } : {}),
    ...(before.assignee !== undefined ? { assignee: before.assignee } : {}),
  }
  return { call: () => api.setStatus(id, back, extra), optimistic }
}

export const writes = {
  /** a note from the human; `clear` takes the waiting labels off (the detail's `clearable`) */
  note(bead: Pick<BeadSummary, 'id' | 'short'>, text: string, options: ClearOptions = {}): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.postComment(bead.id, text, options.clear),
      message: `Note on ${bead.short}${clearedText(options)}`,
      saving: `Saving your note on ${bead.short}…`,
    })
  },

  /** answers the stored question with one of its options or free text */
  answer(bead: Pick<BeadSummary, 'id' | 'short'>, text: string, options: ClearOptions = {}): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.answerAsk(bead.id, text, options.clear),
      message: `Answered ${bead.short}${clearedText(options)}`,
      saving: `Answering ${bead.short}…`,
      optimistic: { question: null },
    })
  },

  /** works closes it; broken hands it back to agents; cant keeps it ready to try. broken and cant need a note */
  verdict(bead: Pick<BeadSummary, 'id' | 'short'> & { title?: string }, verdict: Verdict, note?: string): Promise<WriteResult> {
    // the run-through has moved on by the time this answers, so the toast names the check
    const what = bead.title ? `“${bead.title}” (${bead.short})` : bead.short
    const message =
      verdict === 'works'
        ? `${what} works, closed`
        : verdict === 'broken'
          ? `${what} still broken, back with the agents`
          : `${what}: noted what stopped you, still ready to try`
    return run({
      id: bead.id,
      call: () => api.sendVerdict(bead.id, verdict, note),
      message,
      saving: `Saving your verdict on ${bead.short}…`,
      failed: (reason) => `Your verdict on ${what} did not save: ${reason}`,
    })
  },

  /** any status change, with undo back to the whole state before: status, snooze date and why it waited */
  status(bead: BeadRef, status: Status, extra: { reason?: string; until?: string } = {}, message?: string): Promise<WriteResult> {
    const before = bead.status
    const word = STATUS_WORD[status] ?? (before === 'pinned' ? 'unpinned' : 'reopened')
    const now = new Date()
    return run({
      id: bead.id,
      call: () => api.setStatus(bead.id, status, extra),
      message: message ?? `${bead.short} ${word}`,
      saving: `Saving: ${bead.short} ${word}…`,
      // the server words a refused close as a sentence of its own (what stops it, what to do)
      failed: (reason) => (/^[A-Z]/.test(reason) ? `${bead.short} not ${word}. ${reason}` : `${bead.short} not ${word}: ${reason}`),
      optimistic: statusPatch(bead, status, extra.until ?? null, now),
      undo: () => (before === status && !extra.until ? null : statusInverse(bead.id, bead)),
    })
  },

  close(bead: BeadRef, reason = 'closed from beadside'): Promise<WriteResult> {
    return writes.status(bead, 'closed', { reason })
  },

  /** defers until `until` (bd reads +4w, next monday, a date) */
  snooze(bead: BeadRef, until = SNOOZE_UNTIL): Promise<WriteResult> {
    return writes.status(bead, 'deferred', { until }, `${bead.short} snoozed ${until === SNOOZE_UNTIL ? 'four weeks' : `until ${until}`}`)
  },

  reopen(bead: BeadRef): Promise<WriteResult> {
    return writes.status(bead, 'open')
  },

  priority(bead: BeadRef, priority: number): Promise<WriteResult> {
    const before = bead.priority
    return run({
      id: bead.id,
      call: () => api.setPriority(bead.id, priority),
      message: `${bead.short} set to p${priority}`,
      saving: `Saving: ${bead.short} to p${priority}…`,
      optimistic: { priority },
      undo: () => (before === priority ? null : { call: () => api.setPriority(bead.id, before), optimistic: { priority: before } }),
    })
  },

  /** adds and removes labels together; undo swaps them back */
  labels(bead: BeadRef, change: { add?: string[]; remove?: string[] }): Promise<WriteResult> {
    const add = (change.add ?? []).filter((l) => !bead.labels.includes(l))
    const remove = (change.remove ?? []).filter((l) => bead.labels.includes(l))
    const text = labelText({ add, remove }) || 'labels unchanged'
    return run({
      id: bead.id,
      call: () => api.editLabels(bead.id, { add, remove }),
      message: `${bead.short} ${text}`,
      saving: `Saving: ${bead.short} ${text}…`,
      optimistic: { labels: [...bead.labels.filter((l) => !remove.includes(l)), ...add] },
      undo: () =>
        add.length || remove.length
          ? { call: () => api.editLabels(bead.id, { add: remove, remove: add }), optimistic: { labels: bead.labels } }
          : null,
    })
  },

  /** keeps a stale bead as it is for another 30 days; bd moves updated_at, so there is no undo */
  keep(bead: Pick<BeadSummary, 'id' | 'short'>): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.keepIssue(bead.id),
      message: `${bead.short} kept, off the stale list for 30 days`,
      saving: `Keeping ${bead.short}…`,
      optimistic: { updated: new Date().toISOString() },
    })
  },

  /** re-dates a bead, or takes its date off with `null`; undo puts the old date back, or takes the new one off */
  due(bead: BeadRef, due: string | null): Promise<WriteResult> {
    const before = bead.due
    const guess = due === null ? null : guessDue(due, new Date())
    return run({
      id: bead.id,
      call: () => api.setDue(bead.id, due),
      message: due === null ? `${bead.short} has no due date now` : `${bead.short} due ${due}`,
      saving: due === null ? `Taking the date off ${bead.short}…` : `Saving: ${bead.short} due ${due}…`,
      ...(due === null ? { optimistic: { due: null } } : guess ? { optimistic: { due: guess } } : {}),
      undo: () =>
        before === due ? null : { call: () => api.setDue(bead.id, before), optimistic: { due: before } },
    })
  },

  /** quick capture with the config's capture labels, or the given ones; undo deletes it again */
  capture(title: string, labels?: string[]): Promise<WriteResult> {
    return run({
      id: null,
      call: () => api.createIssue(title, labels),
      message: (answer) => {
        const issue = (answer as { issue: api.Issue }).issue
        return `Filed ${shortOf(issue.id)}${issue.labels.length ? ` as ${issue.labels.join(' + ')}` : ''}`
      },
      saving: 'Filing it…',
      undo: (answer) => {
        const id = (answer as { issue: api.Issue }).issue.id
        return { call: () => api.deleteIssue(id), removes: id }
      },
    })
  },

  /**
   * marks a bead's agent reply seen, so it leaves the replies lane on every device. quiet: no
   * toast, nothing on a read-only board. call it with the summary's `reply.at` when the bead opens
   */
  async markSeen(bead: Pick<BeadSummary, 'id' | 'reply' | 'wait'>): Promise<WriteResult> {
    if (!bead.reply) return { saved: false, message: 'no reply to mark', readOnly: false }
    if (boardIsReadOnly()) return { saved: false, message: 'Not saved: this board is read-only', readOnly: true }
    const reply = bead.reply
    try {
      await holding(bead.id, { replySeen: true, ...(bead.wait === 'reply' ? { wait: null } : {}) }, () => api.markSeen(bead.id, reply.at))
      return { saved: true, message: 'Seen', readOnly: false }
    } catch (error) {
      await painted()
      const result = failure(error)
      toasts.fail(`Could not store ${bead.id} as read: ${result.message}`)
      return result
    }
  },
}

type Writes = typeof writes

/** the writes as react-query mutations: the same functions, plus `pending` while any runs */
export function useWrites(): Writes & { pending: boolean } {
  const mutation = useMutation({ mutationFn: (job: () => Promise<WriteResult>) => job() })
  const { mutateAsync, isPending } = mutation
  return useMemo(() => {
    const bound = {} as Record<string, unknown>
    for (const [name, fn] of Object.entries(writes)) {
      bound[name] = (...args: unknown[]) => mutateAsync(() => (fn as (...a: unknown[]) => Promise<WriteResult>)(...args))
    }
    return { ...(bound as Writes), pending: isPending }
  }, [mutateAsync, isPending])
}
