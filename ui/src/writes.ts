// every write the board can make, as views call it: the change shows at once on the board, the
// server call runs, a toast says what happened (with undo where there is an inverse: priority,
// status, due, labels, capture), and the board, the bead and search refresh. a write never
// throws: it answers a WriteResult a view can show beside its button.
//
// `writes.*` work anywhere; `useWrites()` gives the same functions as react-query mutations, with
// `pending` while one runs

import { useMutation } from '@tanstack/react-query'
import { useMemo } from 'react'
import * as api from './api'
import { ApiError, type Status, type Verdict } from './api'
import type { BeadDetail, BeadSummary, BoardPayload } from './board-types'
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

/** the fields of a bead a write needs to know its own inverse */
export type BeadRef = Pick<BeadSummary, 'id' | 'short' | 'status' | 'priority' | 'labels' | 'due'>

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

/** refreshes what a write to `id` can change: the board, the bead, search */
export function refresh(id: string | null): void {
  void queryClient.invalidateQueries({ queryKey: keys.board })
  void queryClient.invalidateQueries({ queryKey: keys.search })
  if (id) void queryClient.invalidateQueries({ queryKey: keys.bead(id) })
}

/** lays a change over the cached board and the cached detail, until the refetch replaces both */
export function patchBead(id: string, change: Partial<BeadSummary>): void {
  queryClient.setQueryData<BoardPayload>(keys.board, (board) =>
    board ? { ...board, beads: board.beads.map((b) => (b.id === id ? { ...b, ...change } : b)) } : board,
  )
  queryClient.setQueryData<BeadDetail>(keys.bead(id), (detail) => (detail ? { ...detail, summary: { ...detail.summary, ...change } } : detail))
}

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
  optimistic?: Partial<BeadSummary>
  /** the inverse write behind the toast's undo */
  undo?: (answer: unknown) => (() => Promise<void>) | null
}

async function run(spec: Spec): Promise<WriteResult> {
  if (spec.id && spec.optimistic) patchBead(spec.id, spec.optimistic)
  try {
    const answer = await spec.call()
    const message = typeof spec.message === 'function' ? spec.message(answer) : spec.message
    const undo = spec.undo?.(answer) ?? null
    if (undo) toasts.show(message, undo)
    else toasts.show(message)
    return { saved: true, message, readOnly: false }
  } catch (error) {
    const result = failure(error)
    toasts.fail(result.message)
    return result
  } finally {
    refresh(spec.id)
  }
}

/** an inverse write that refreshes when done; its failure reaches the toast through runUndo */
const inverse = (id: string, call: () => Promise<unknown>) => async () => {
  try {
    await call()
  } finally {
    refresh(id)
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

export const writes = {
  /** a note from the human; `clear` takes the waiting labels off (the detail's `clearable`) */
  note(bead: Pick<BeadSummary, 'id' | 'short'>, text: string, options: ClearOptions = {}): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.postComment(bead.id, text, options.clear),
      message: `Note on ${bead.short}${clearedText(options)}`,
    })
  },

  /** answers the stored question with one of its options or free text */
  answer(bead: Pick<BeadSummary, 'id' | 'short'>, text: string, options: ClearOptions = {}): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.answerAsk(bead.id, text, options.clear),
      message: `Answered ${bead.short}${clearedText(options)}`,
      optimistic: { question: null },
    })
  },

  /** works closes it; broken hands it back to agents; cant keeps it ready to try. broken and cant need a note */
  verdict(bead: Pick<BeadSummary, 'id' | 'short'>, verdict: Verdict, note?: string): Promise<WriteResult> {
    const message =
      verdict === 'works'
        ? `${bead.short} works, closed`
        : verdict === 'broken'
          ? `${bead.short} still broken, back with the agents`
          : `${bead.short}: noted what stopped you, still ready to try`
    return run({ id: bead.id, call: () => api.sendVerdict(bead.id, verdict, note), message })
  },

  /** any status change, with undo back to the one before */
  status(bead: BeadRef, status: Status, extra: { reason?: string; until?: string } = {}, message?: string): Promise<WriteResult> {
    const before = bead.status
    const word = STATUS_WORD[status] ?? (before === 'pinned' ? 'unpinned' : 'reopened')
    return run({
      id: bead.id,
      call: () => api.setStatus(bead.id, status, extra),
      message: message ?? `${bead.short} ${word}`,
      // a closed or snoozed bead stops waiting at once; a reopened one waits again after the refetch
      optimistic: status === 'open' ? { status } : { status, wait: null },
      undo: () => (before === status ? null : inverse(bead.id, () => api.setStatus(bead.id, before))),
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
      optimistic: { priority },
      undo: () => (before === priority ? null : inverse(bead.id, () => api.setPriority(bead.id, before))),
    })
  },

  /** adds and removes labels together; undo swaps them back */
  labels(bead: BeadRef, change: { add?: string[]; remove?: string[] }): Promise<WriteResult> {
    const add = (change.add ?? []).filter((l) => !bead.labels.includes(l))
    const remove = (change.remove ?? []).filter((l) => bead.labels.includes(l))
    return run({
      id: bead.id,
      call: () => api.editLabels(bead.id, { add, remove }),
      message: `${bead.short} ${labelText({ add, remove }) || 'labels unchanged'}`,
      optimistic: { labels: [...bead.labels.filter((l) => !remove.includes(l)), ...add] },
      undo: () => (add.length || remove.length ? inverse(bead.id, () => api.editLabels(bead.id, { add: remove, remove: add })) : null),
    })
  },

  /** keeps a stale bead as it is for another 30 days; bd moves updated_at, so there is no undo */
  keep(bead: Pick<BeadSummary, 'id' | 'short'>): Promise<WriteResult> {
    return run({
      id: bead.id,
      call: () => api.keepIssue(bead.id),
      message: `${bead.short} kept, off the stale list for 30 days`,
      optimistic: { updated: new Date().toISOString() },
    })
  },

  /** re-dates a due bead; undo puts the old date back when there was one */
  due(bead: BeadRef, due: string): Promise<WriteResult> {
    const before = bead.due
    const guess = guessDue(due, new Date())
    return run({
      id: bead.id,
      call: () => api.setDue(bead.id, due),
      message: `${bead.short} due ${due}`,
      ...(guess ? { optimistic: { due: guess } } : {}),
      undo: () => (before ? inverse(bead.id, () => api.setDue(bead.id, before)) : null),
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
      undo: (answer) => {
        const id = (answer as { issue: api.Issue }).issue.id
        return inverse(id, () => api.deleteIssue(id))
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
    patchBead(bead.id, { replySeen: true, ...(bead.wait === 'reply' ? { wait: null } : {}) })
    try {
      await api.markSeen(bead.id, bead.reply.at)
      return { saved: true, message: 'Seen', readOnly: false }
    } catch (error) {
      const result = failure(error)
      toasts.fail(`Could not store ${bead.id} as read: ${result.message}`)
      return result
    } finally {
      void queryClient.invalidateQueries({ queryKey: keys.board })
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
