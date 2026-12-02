// the writes against a fake server: the token on every write, the board patched at once, undo
// sending the inverse, a restarted server's new token, and the read-only refusal
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardPayload, BeadSummary } from './board-types'
import { keys, queryClient } from './query'
import { toasts } from './toasts'
import { writes, type BeadRef } from './writes'

interface Sent {
  method: string
  path: string
  token: string | null
  body: unknown
}

let sent: Sent[]
let token: string
let readOnly: boolean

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
    if (path === '/api/issues' && method === 'POST') return Response.json({ issue: { id: 'demo-new1', title: body.title, status: 'open', priority: 2, labels: ['idea'] } })
    if (method === 'DELETE') return Response.json({ deleted: path.split('/').pop() })
    return Response.json({ issue: { id: 'demo-a', status: 'open', priority: 2, labels: [] } })
  })
}

const ref: BeadRef = { id: 'demo-a', short: 'a', status: 'open', priority: 2, labels: ['garden', 'needs-human'], due: '2026-12-10T00:00:00Z' }

beforeEach(() => {
  sent = []
  token = 'first-token'
  readOnly = false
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
})
