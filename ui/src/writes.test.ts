// the writes against a fake server: the token on every write, the board patched at once, undo
// sending the inverse, a restarted server's new token, and the read-only refusal
import { notifyManager, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardPayload, BeadSummary } from './board-types'
import { keys, queryClient } from './query'
import { toasts } from './toasts'
import { overlayBoard } from './overlays'
import { writes, writesInFlight, type BeadRef } from './writes'

/** a gate the test opens by hand */
function opening() {
  let open = () => {}
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { promise, open }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

interface Sent {
  method: string
  path: string
  token: string | null
  body: unknown
}

let sent: Sent[]
let token: string
let readOnly: boolean
/** while set, every write waits for it before the fake server answers */
let gate: Promise<void> | null
/** when set, the next write answers with this error */
let refuse: { status: number; error: string } | null

function fakeServer() {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input)
    const method = init?.method ?? 'GET'
    const headers = new Headers(init?.headers)
    if (path === '/api/session') return Response.json({ token, readOnly })
    const body = init?.body ? JSON.parse(String(init.body)) : null
    sent.push({ method, path, token: headers.get('x-bd-token'), body })
    if (headers.get('x-bd-token') !== token) return Response.json({ error: 'invalid or missing x-bd-token' }, { status: 403 })
    if (readOnly) return Response.json({ error: 'not saved: this board is read-only (started with --read-only)', readOnly: true }, { status: 403 })
    if (gate) await gate
    if (refuse) {
      const { status, error } = refuse
      refuse = null
      return Response.json({ error }, { status })
    }
    if (path === '/api/issues' && method === 'POST') return Response.json({ issue: { id: 'demo-new1', title: body.title, status: 'open', priority: 2, labels: ['idea'] } })
    if (method === 'DELETE') return Response.json({ deleted: path.split('/').pop() })
    // a note and an answer answer with the bead's fresh detail, as the server does
    if (/\/(comment|ask\/answer)$/.test(path)) {
      const labels = body.clear ? ['garden', 'from-human'] : ['garden', 'needs-human', 'from-human']
      const views = [{ id: 'c9', who: 'you', name: 'You', at: '2026-12-02T10:00:00Z', headline: body.text, rest: '', text: body.text }]
      return Response.json({ issue: { id: 'demo-a' }, comments: [], views, waits: { id: 'demo-a', status: 'open', labels, wait: body.clear ? null : 'decide', question: null } })
    }
    // a verdict answers with the bead's fresh detail and the mark, as the server does
    if (path.endsWith('/try/verdict')) {
      const works = body.verdict === 'works'
      const views = [{ id: 'c8', who: 'you', name: 'You', at: '2026-12-02T10:00:00Z', headline: `Tried it: ${body.verdict}`, rest: '', text: '' }]
      return Response.json({
        issue: { id: 'demo-a', status: works ? 'closed' : 'open', priority: 2, labels: ['garden'] },
        comments: [],
        views,
        waits: { id: 'demo-a', status: works ? 'closed' : 'open', labels: ['garden'], wait: null, readyToTry: body.verdict === 'cant', question: null },
        verdict: { result: body.verdict, at: '2026-12-02T10:00:00Z' },
      })
    }
    // a status change answers with the issue as bd stored it: a snooze's date is bd's, not the board's guess
    if (path.endsWith('/status')) {
      const defer = body.status === 'deferred' ? (body.until?.startsWith('+') ? STORED_DEFER : body.until) : undefined
      const reason = body.status === 'closed' ? { close_reason: body.reason ?? 'closed from beadside' } : {}
      return Response.json({ issue: { id: 'demo-a', status: body.status, priority: 2, labels: [], ...(defer ? { defer_until: defer } : {}), ...reason } })
    }
    return Response.json({ issue: { id: 'demo-a', status: 'open', priority: 2, labels: [] } })
  })
}

/** where the fake bd puts a relative snooze: a whole date, never what the browser guessed */
const STORED_DEFER = '2027-01-01T09:00:00Z'

const ref: BeadRef = { id: 'demo-a', short: 'a', status: 'open', priority: 2, labels: ['garden', 'needs-human'], due: '2026-12-10T00:00:00Z' }

beforeEach(() => {
  sent = []
  token = 'first-token'
  readOnly = false
  gate = null
  refuse = null
  vi.stubGlobal('fetch', fakeServer())
  queryClient.clear()
  queryClient.setQueryData<BoardPayload>(keys.board, {
    generated: '',
    repo: 'demo',
    human: 'Sam',
    readOnly: false,
    live: false,
    lanes: [],
    beads: [{ ...(ref as unknown as BeadSummary), wait: 'reply', reply: { at: '2026-12-01T10:00:00Z', name: 'Claude' }, replySeen: false }],
  })
  toasts.dismiss()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const cached = () => queryClient.getQueryData<BoardPayload>(keys.board)!.beads[0]!

describe('writes', () => {
  it('sends the token, patches the board at once, toasts, and undoes with the inverse', async () => {
    const result = await writes.priority(ref, 0)
    expect(result).toEqual({ saved: true, message: 'a set to p0', readOnly: false })
    expect(cached().priority).toBe(0)
    expect(sent).toEqual([{ method: 'POST', path: '/api/issues/demo-a/priority', token: 'first-token', body: { priority: 0 } }])
    expect(toasts.get()?.message).toBe('a set to p0')
    await toasts.runUndo()
    expect(sent.at(-1)).toMatchObject({ path: '/api/issues/demo-a/priority', body: { priority: 2 } })
    expect(toasts.get()?.message).toBe('Undone')
  })

  it('undoes labels by swapping add and remove, and skips labels already in place', async () => {
    await writes.labels(ref, { add: ['house', 'garden'], remove: ['needs-human', 'absent'] })
    expect(sent[0]?.body).toEqual({ add: ['house'], remove: ['needs-human'] })
    expect(cached().labels).toEqual(['garden', 'house'])
    await toasts.runUndo()
    expect(sent[1]?.body).toEqual({ add: ['needs-human'], remove: ['house'] })
  })

  it('undoes a status change back to the one before, and a due date back to the old date', async () => {
    await writes.snooze(ref)
    expect(sent[0]?.body).toEqual({ status: 'deferred', until: '+4w' })
    expect(toasts.get()?.message).toBe('a snoozed four weeks')
    await toasts.runUndo()
    expect(sent[1]?.body).toEqual({ status: 'open' })

    await writes.due(ref, '+1w')
    await toasts.runUndo()
    expect(sent.slice(2).map((s) => s.body)).toEqual([{ due: '+1w' }, { due: '2026-12-10T00:00:00Z' }])
  })

  it('undoes a capture by deleting the bead it filed', async () => {
    const result = await writes.capture('paint the fence')
    expect(result.message).toBe('Filed new1 as idea')
    await toasts.runUndo()
    expect(sent.map((s) => `${s.method} ${s.path}`)).toEqual(['POST /api/issues', 'DELETE /api/issues/demo-new1'])
  })

  it('keeps an undone capture off the board when a read that started before the undo lands after it', async () => {
    await writes.capture('paint the fence')
    // the board read after the capture is still on its way, and carries the thought
    const filed = { ...cached(), id: 'demo-new1', short: 'new1', labels: ['idea'] }
    const withThought = { ...queryClient.getQueryData<BoardPayload>(keys.board)!, beads: [cached(), filed] }
    queryClient.setQueryData<BoardPayload>(keys.board, withThought)
    const slow = opening()
    const reading = queryClient
      .fetchQuery({ queryKey: keys.board, queryFn: async () => (await slow.promise, overlayBoard(withThought)), staleTime: 0 })
      .catch(() => null)
    const wall = opening()
    gate = wall.promise
    const undoing = toasts.runUndo()
    const ids = () => queryClient.getQueryData<BoardPayload>(keys.board)!.beads.map((b) => b.id)
    try {
      await tick()
      // gone at once, as every other undo shows its change at once
      expect(ids()).toEqual(['demo-a'])
      // a read the live stream started while bd deletes still finds the thought in the store
      await queryClient.fetchQuery({ queryKey: keys.board, queryFn: async () => overlayBoard(withThought), staleTime: 0 })
      expect(ids()).toEqual(['demo-a'])
      wall.open()
      await undoing
      // the read from before the undo answers last, and must not paint the thought back
      slow.open()
      await reading
      await tick()
      expect(toasts.get()?.message).toBe('Undone')
      expect(ids()).toEqual(['demo-a'])
    } finally {
      // a failure here leaves no write hanging for the next test
      wall.open()
      slow.open()
      await undoing
    }
  })

  it('puts an undone capture back when the delete is refused', async () => {
    await writes.capture('paint the fence')
    const filed = { ...cached(), id: 'demo-new1', short: 'new1', labels: ['idea'] }
    queryClient.setQueryData<BoardPayload>(keys.board, (board) => ({ ...board!, beads: [cached(), filed] }))
    refuse = { status: 500, error: 'the store is busy' }
    await toasts.runUndo()
    expect(toasts.get()?.tone).toBe('error')
    expect(queryClient.getQueryData<BoardPayload>(keys.board)!.beads.map((b) => b.id)).toEqual(['demo-a', 'demo-new1'])
  })

  it('sends notes, answers and verdicts with no undo', async () => {
    await writes.note(ref, 'go ahead', { clear: true })
    expect(toasts.get()?.undo).toBeNull()
    await writes.answer(ref, 'blue')
    await writes.verdict(ref, 'cant', 'no phone here')
    expect(sent.map((s) => [s.path, s.body])).toEqual([
      ['/api/issues/demo-a/comment', { text: 'go ahead', clear: true }],
      ['/api/issues/demo-a/ask/answer', { text: 'blue' }],
      ['/api/issues/demo-a/try/verdict', { verdict: 'cant', note: 'no phone here' }],
    ])
  })

  it('fetches the new token once when the server restarted', async () => {
    await writes.keep(ref)
    token = 'second-token'
    const result = await writes.keep(ref)
    expect(result.saved).toBe(true)
    expect(sent.map((s) => s.token)).toEqual(['first-token', 'first-token', 'second-token'])
  })

  it('answers a read-only refusal as such, with an error toast', async () => {
    readOnly = true
    const result = await writes.close(ref)
    expect(result).toEqual({ saved: false, message: 'Not saved: this board is read-only', readOnly: true })
    expect(toasts.get()?.tone).toBe('error')
  })

  it('marks a reply seen quietly, and not at all on a read-only board', async () => {
    await writes.markSeen(cached())
    expect(sent).toEqual([{ method: 'POST', path: '/api/issues/demo-a/seen', token: 'first-token', body: { at: '2026-12-01T10:00:00Z' } }])
    expect(cached()).toMatchObject({ replySeen: true, wait: null })
    expect(toasts.get()).toBeNull()

    queryClient.setQueryData<BoardPayload>(keys.board, (board) => ({ ...board!, readOnly: true }))
    expect((await writes.markSeen({ id: 'demo-a', wait: null, reply: { at: '2026-12-01T10:00:00Z', name: 'Claude' } })).readOnly).toBe(true)
    expect(sent).toHaveLength(1)
  })

  it('keeps a write on screen when a board read that carries the old store lands while it saves', async () => {
    const wall = opening()
    gate = wall.promise
    const closing = writes.close(ref)
    await tick()
    expect(cached().status).toBe('closed')
    // the live stream asks for the board between two bd calls of the close: the store still says open
    const old = { ...queryClient.getQueryData<BoardPayload>(keys.board)!, beads: [{ ...cached(), status: 'open' as const, wait: 'reply' as const }] }
    await queryClient.fetchQuery({ queryKey: keys.board, queryFn: async () => overlayBoard(old), staleTime: 0 })
    expect(cached()).toMatchObject({ status: 'closed', wait: null })
    wall.open()
    await closing
  })

  it('drops a board read that started before the write, so it cannot land after the patch', async () => {
    const slow = opening()
    const old = queryClient.getQueryData<BoardPayload>(keys.board)!
    // no overlay on this read: only cancelling it keeps the old store off the screen
    const reading = queryClient
      .fetchQuery({ queryKey: keys.board, queryFn: async () => (await slow.promise, old), staleTime: 0 })
      .catch(() => null)
    const wall = opening()
    gate = wall.promise
    const closing = writes.close(ref)
    await tick()
    slow.open()
    await reading
    await tick()
    expect(cached().status).toBe('closed')
    wall.open()
    await closing
  })

  it('shows an undo at once, before the server answers it', async () => {
    await writes.priority(ref, 0)
    const wall = opening()
    gate = wall.promise
    const undoing = toasts.runUndo()
    await tick()
    expect(cached().priority).toBe(2)
    expect(toasts.get()).toMatchObject({ message: 'Undoing…', undo: null })
    wall.open()
    await undoing
    expect(toasts.get()?.message).toBe('Undone')
  })

  it('offers an undo only for the write it names: none while another write is still saving', async () => {
    const wall = opening()
    gate = wall.promise
    const first = writes.priority(ref, 0)
    const second = writes.labels(ref, { add: ['house'] })
    await tick()
    expect(writesInFlight()).toBe(2)
    expect(toasts.get()).toMatchObject({ saving: true, undo: null })
    wall.open()
    await first
    // the first answered while the second may still be on its way: no undo for either yet
    if (writesInFlight() > 0) expect(toasts.get()?.undo).toBeNull()
    await second
    expect(toasts.get()?.message).toBe('a +house')
    expect(toasts.get()?.undo).not.toBeNull()
    await toasts.runUndo()
    expect(sent.at(-1)).toMatchObject({ path: '/api/issues/demo-a/labels', body: { add: [], remove: ['house'] } })
  })

  it('undoes a reopen of a snoozed bead back to the snooze with its date', async () => {
    const snoozed: BeadRef = { ...ref, status: 'deferred', defer: '2027-02-01T00:00:00Z', snoozed: true, wait: null }
    await writes.reopen(snoozed)
    expect(sent[0]?.body).toEqual({ status: 'open' })
    expect(cached()).toMatchObject({ status: 'open', snoozed: false, defer: null })
    await toasts.runUndo()
    expect(sent[1]?.body).toEqual({ status: 'deferred', until: '2027-02-01T00:00:00Z' })
    expect(cached()).toMatchObject({ status: 'deferred', snoozed: true, defer: '2027-02-01T00:00:00Z', wait: null })
  })

  it('patches a snooze as not waiting and a pin as still waiting, as the server reads them', async () => {
    // the guess shows while the write is on its way
    const held = opening()
    gate = held.promise
    const snoozing = writes.snooze(ref)
    await tick()
    await tick()
    expect(cached()).toMatchObject({ status: 'deferred', wait: null, snoozed: true })
    expect(Date.parse(cached().defer!)).toBeGreaterThan(Date.now() + 27 * 86_400_000)
    gate = null
    held.open()
    await snoozing
    // and bd's own date once it answers
    expect(cached().defer).toBe(STORED_DEFER)
    queryClient.setQueryData<BoardPayload>(keys.board, (board) => ({ ...board!, beads: [{ ...cached(), status: 'open', wait: 'decide', snoozed: false, defer: null }] }))
    await writes.status(ref, 'pinned')
    expect(cached()).toMatchObject({ status: 'pinned', wait: 'decide' })
  })

  it('takes a due date off, and undoes a first date by taking it off again', async () => {
    await writes.due(ref, null)
    expect(sent[0]?.body).toEqual({ due: null })
    expect(cached().due).toBeNull()
    expect(toasts.get()?.message).toBe('a has no due date now')
    await toasts.runUndo()
    expect(sent[1]?.body).toEqual({ due: '2026-12-10T00:00:00Z' })

    await writes.due({ ...ref, due: null }, '+1w')
    expect(toasts.get()?.undo).not.toBeNull()
    await toasts.runUndo()
    expect(sent[3]?.body).toEqual({ due: null })
    expect(cached().due).toBeNull()
  })

  it('names the check when a verdict fails after the run-through moved on', async () => {
    refuse = { status: 409, error: 'demo-a is closed: the check is already settled' }
    const result = await writes.verdict({ id: 'demo-a', short: 'a', title: 'Open the gate' }, 'works')
    expect(result.saved).toBe(false)
    expect(toasts.get()).toMatchObject({ tone: 'error', message: 'Your verdict on “Open the gate” (a) did not save: demo-a is closed: the check is already settled' })
  })

  it('undoes a close back to the holder the close dropped', async () => {
    const held: BeadRef = { ...ref, status: 'in_progress', assignee: 'agent:planter' }
    await writes.close(held)
    await toasts.runUndo()
    expect(sent.at(-1)).toMatchObject({ path: '/api/issues/demo-a/status', body: { status: 'in_progress', assignee: 'agent:planter' } })
    const nobody: BeadRef = { ...ref, assignee: null }
    await writes.close(nobody)
    await toasts.runUndo()
    expect(sent.at(-1)?.body).toEqual({ status: 'open', assignee: null })
  })

  it('shows a cleared note as cleared on the board the moment the toast says so', async () => {
    const board = () => queryClient.getQueryData<BoardPayload>(keys.board)!.beads[0]!
    queryClient.setQueryData<BoardPayload>(keys.board, (b) => b && { ...b, beads: [{ ...b.beads[0]!, wait: 'decide' }] })
    const seen: (string | null)[] = []
    const stop = toasts.subscribe(() => {
      if (toasts.get()?.message.includes('cleared')) seen.push(board().wait)
    })
    await writes.note(ref, 'go with green', { clear: true, labels: ['needs-human'] })
    stop()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((w) => w === null)).toBe(true)
    expect(board().labels).toEqual(['garden', 'from-human'])

    seen.length = 0
    queryClient.setQueryData<BoardPayload>(keys.board, (b) => b && { ...b, beads: [{ ...b.beads[0]!, wait: 'ask', question: 'which?' }] })
    const stop2 = toasts.subscribe(() => {
      if (toasts.get()?.message.includes('cleared')) seen.push(board().wait)
    })
    await writes.answer(ref, 'the first', { clear: true, labels: ['needs-human'] })
    stop2()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((w) => w === null)).toBe(true)
  })

  it('puts a sent note at the top of the open bead from the write’s own answer', async () => {
    queryClient.setQueryData(keys.bead('demo-a'), { summary: { ...cached() }, comments: [] })
    await writes.note(ref, 'paint it green')
    const detail = queryClient.getQueryData<{ comments: { headline: string }[] }>(keys.bead('demo-a'))!
    expect(detail.comments.at(-1)?.headline).toBe('paint it green')
  })

  it('undoes a reopen of a four-week snooze back to the date bd stored, not the guess', async () => {
    await writes.snooze(ref)
    // the answer replaced the guess with what bd stored
    expect(cached().defer).toBe(STORED_DEFER)
    await writes.reopen(cached())
    await toasts.runUndo()
    expect(sent.at(-1)?.body).toEqual({ status: 'deferred', until: STORED_DEFER })
    expect(cached()).toMatchObject({ status: 'deferred', defer: STORED_DEFER })
  })

  it('keeps the reason a close stored on the open bead, before the bead is read again', async () => {
    queryClient.setQueryData(keys.bead('demo-a'), { summary: { ...cached() }, comments: [], closeReason: 'an older reason' })
    await writes.close(ref, 'the fence is painted')
    expect(queryClient.getQueryData<{ closeReason: string }>(keys.bead('demo-a'))?.closeReason).toBe('the fence is painted')
  })

  it('undoes a reopen by closing with the reason the bead had', async () => {
    await writes.reopen({ ...ref, status: 'closed', closeReason: 'the fence is painted' })
    await toasts.runUndo()
    expect(sent.at(-1)?.body).toEqual({ status: 'closed', reason: 'the fence is painted' })
  })

  it('lays a saved verdict’s answer over the board and the bead before its toast speaks', async () => {
    queryClient.setQueryData<BoardPayload>(keys.board, (b) => b && { ...b, beads: [{ ...b.beads[0]!, status: 'open', readyToTry: true, labels: ['garden', 'try-it'] }] })
    queryClient.setQueryData(keys.bead('demo-a'), { summary: { ...cached() }, comments: [] })
    const detail = () => queryClient.getQueryData<{ summary: BeadSummary; comments: { headline: string }[] }>(keys.bead('demo-a'))!
    const seen: { board: string; bead: string; ready: boolean; latest: string | undefined }[] = []
    const stop = toasts.subscribe(() => {
      if (toasts.get()?.message.includes('works, closed')) {
        seen.push({ board: cached().status, bead: detail().summary.status, ready: cached().readyToTry, latest: detail().comments.at(-1)?.headline })
      }
    })
    const result = await writes.verdict({ id: 'demo-a', short: 'a', title: 'Open the gate' }, 'works')
    stop()
    expect(result.saved).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((s) => s.board === 'closed' && s.bead === 'closed' && !s.ready && s.latest === 'Tried it: works')).toBe(true)
  })

  it('names the check in the toast of a verdict that saved, as a failure does', async () => {
    await writes.verdict({ id: 'demo-a', short: 'a', title: 'Open the gate' }, 'works')
    expect(toasts.get()?.message).toBe('“Open the gate” (a) works, closed')
  })

  it('words a refused close in the board words the server sends', async () => {
    refuse = { status: 409, error: 'It still has an open bead under it. Close or move that one first, then close this one.' }
    const result = await writes.close(ref)
    expect(result.saved).toBe(false)
    expect(toasts.get()?.message).toBe('a not closed. It still has an open bead under it. Close or move that one first, then close this one.')
    expect(toasts.get()?.message).not.toMatch(/force/)
  })

  describe('a refused write puts the screen back before its toast speaks', () => {
    const cases: [string, () => Promise<unknown>][] = [
      ['close', () => writes.close(ref)],
      ['snooze', () => writes.snooze(ref)],
      ['pin', () => writes.status(ref, 'pinned')],
      ['priority', () => writes.priority(ref, 0)],
      ['labels', () => writes.labels(ref, { add: ['house'], remove: ['needs-human'] })],
      ['due', () => writes.due(ref, '+1w')],
      ['due off', () => writes.due(ref, null)],
      ['keep', () => writes.keep(ref)],
      ['answer', () => writes.answer(ref, 'blue')],
      ['seen', () => writes.markSeen(cached())],
    ]
    for (const [name, write] of cases) {
      it(name, async () => {
        const was = { ...cached() }
        queryClient.setQueryData(keys.bead('demo-a'), { summary: { ...was } })
        refuse = { status: 500, error: 'the store said no' }
        const atToast: BeadSummary[] = []
        const stop = toasts.subscribe(() => {
          if (toasts.get()?.tone === 'error') atToast.push({ ...cached() })
        })
        await write()
        stop()
        expect(atToast.length).toBeGreaterThan(0)
        expect(atToast[0]).toEqual(was)
        expect(queryClient.getQueryData<{ summary: BeadSummary }>(keys.bead('demo-a'))!.summary).toEqual(was)
      })
    }

    it('tells the screen before the toast: a board subscriber hears the restore first', async () => {
      const order: string[] = []
      const observer = new QueryObserver<BoardPayload>(queryClient, { queryKey: keys.board, enabled: false })
      // the way useQuery hears it: through the notify manager's batch, a task after the change
      const stopBoard = observer.subscribe(
        notifyManager.batchCalls(() => {
          const status = queryClient.getQueryData<BoardPayload>(keys.board)?.beads[0]?.status
          if (status === 'open' && order.includes('patched')) order.push('restored')
          if (status === 'closed') order.push('patched')
        }),
      )
      const stopToast = toasts.subscribe(() => {
        if (toasts.get()?.tone === 'error') order.push('toast')
      })
      refuse = { status: 409, error: 'It has an open bead under it.' }
      const wall = opening()
      gate = wall.promise
      const closing = writes.close(ref)
      // the patch reaches the screen while the store still works on it
      await new Promise((resolve) => setTimeout(resolve, 5))
      wall.open()
      await closing
      stopBoard()
      stopToast()
      expect(order.filter((step, i) => step !== order[i - 1])).toEqual(['patched', 'restored', 'toast'])
    })

    it('and so does a refused undo', async () => {
      await writes.priority(ref, 0)
      expect(cached().priority).toBe(0)
      refuse = { status: 500, error: 'the store said no' }
      await toasts.runUndo()
      expect(cached().priority).toBe(0)
    })

    it('leaves a field another write moved since alone', async () => {
      const wall = opening()
      gate = wall.promise
      refuse = { status: 500, error: 'the store said no' }
      const failing = writes.priority(ref, 0)
      await tick()
      // a read lands while it saves, with a priority another tab set
      queryClient.setQueryData<BoardPayload>(keys.board, (b) => b && { ...b, beads: [{ ...b.beads[0]!, priority: 3 }] })
      wall.open()
      await failing
      expect(cached().priority).toBe(3)
    })
  })
})
