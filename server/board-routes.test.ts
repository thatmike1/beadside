// the board's reads on the real server: /api/board, /api/beads/:id and /api/pictures/:key, built
// from the same export the writes invalidate, with the seen markers /seen writes, and the
// --read-only refusal. bd is a small in-memory fake; every bead here is made up
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app'
import { BeadsClient, readOnlyRefusal, type RunResult, type Runner } from './bd'
import { resolveConfig } from './config'
import { PictureIndex } from './pictures'
import type { BeadDetail, BoardPayload, BeadSummary, WriteRefusal } from '../ui/src/board-types'

const TOKEN = 'board-token'
const HUMAN = { id: 'human:sam', name: 'Sam' }
const ok = (stdout: string): RunResult => ({ stdout, stderr: '', code: 0 })

interface FakeIssue {
  id: string
  title: string
  description: string
  status: string
  priority: number
  issue_type: string
  labels: string[]
  created_at: string
  updated_at: string
  metadata?: Record<string, unknown>
  due_at?: string
  defer_until?: string
  comments: { id: string; issue_id: string; author: string; text: string; created_at: string }[]
}

const bead = (id: string, extra: Partial<FakeIssue> = {}): FakeIssue => ({
  id,
  title: `bead ${id}`,
  description: '',
  status: 'open',
  priority: 2,
  issue_type: 'task',
  labels: [],
  created_at: '2026-11-01T10:00:00Z',
  updated_at: '2026-11-20T10:00:00Z',
  comments: [],
  ...extra,
})

/** a bd that keeps issues and kv keys in memory and records every call */
function fakeStore(issues: FakeIssue[]) {
  const byId = new Map(issues.map((issue) => [issue.id, issue]))
  const kv: Record<string, string> = {}
  const calls: string[][] = []
  const show = (issue: FakeIssue) => {
    const { comments, ...rest } = issue
    return { ...rest, comment_count: comments.length, dependency_count: 0, dependent_count: 0 }
  }
  const runner: Runner = async (args) => {
    calls.push(args)
    const [command, sub] = args
    if (command === 'export') {
      return ok(issues.map((issue) => JSON.stringify({ _type: 'issue', ...show(issue), comments: issue.comments })).join('\n'))
    }
    if (command === 'show') {
      const issue = byId.get(sub!)
      if (!issue) return { stdout: '', stderr: 'no issue found', code: 1 }
      return ok(JSON.stringify([{ ...show(issue), ...(args.includes('--include-comments') ? { comments: issue.comments } : {}) }]))
    }
    if (command === 'history') return ok('[]')
    if (command === 'kv' && sub === 'list') return ok(JSON.stringify({ schema_version: 1, ...kv }))
    if (command === 'kv' && sub === 'set') {
      kv[args[3]!] = args[4]!
      return ok('')
    }
    if (command === 'comments' && sub === 'add') {
      const issue = byId.get(args[2]!)!
      const author = args.find((arg) => arg.startsWith('--author='))?.slice('--author='.length) ?? 'unknown'
      issue.comments.push({ id: `c${issue.comments.length + 1}`, issue_id: issue.id, author, text: args.at(-1)!, created_at: new Date().toISOString() })
      return ok('')
    }
    if (command === 'update') {
      const issue = byId.get(sub!)!
      for (const arg of args) {
        if (arg.startsWith('--add-label=')) issue.labels.push(arg.slice('--add-label='.length))
        if (arg.startsWith('--remove-label=')) issue.labels = issue.labels.filter((label) => label !== arg.slice('--remove-label='.length))
      }
      const priority = args.indexOf('--priority')
      if (priority > 0) issue.priority = Number(args[priority + 1])
      return ok('')
    }
    return ok('')
  }
  return { runner, calls, kv }
}

const config = resolveConfig({
  lanes: [{ label: 'garden' }, { label: 'house' }],
  waiting: { labels: ['needs-human', 'talk-first'] },
  note: { addLabel: 'from-human', offerToClear: ['needs-human'] },
  thoughts: { label: 'idea' },
  capture: { labels: ['idea'] },
  asks: {},
  tryIt: {},
})

function seed(): FakeIssue[] {
  return [
    bead('demo-call', { labels: ['garden', 'needs-human'], priority: 1, due_at: '2026-12-06T09:00:00Z' }),
    bead('demo-ask', { labels: ['house'], metadata: { ask: { question: 'Blue or green shed?', options: [{ k: 'blue' }, { k: 'green' }] } } }),
    bead('demo-reply', {
      labels: ['garden'],
      comments: [
        { id: 'c1', issue_id: 'demo-reply', author: 'human:sam', text: 'can you check the hose?', created_at: '2026-11-28T09:00:00Z' },
        { id: 'c2', issue_id: 'demo-reply', author: 'agent:claude', text: 'Checked: the hose is fine.\n\nDetails here.', created_at: '2026-11-28T10:00:00Z' },
      ],
    }),
    bead('demo-try', { labels: ['house', 'try-it'], metadata: { try: { title: 'Open the new gate', kit: [], steps: [] } } }),
    bead('demo-talk', { labels: ['house', 'talk-first'], metadata: { kept_at: '2026-11-02' }, defer_until: '2027-01-01T00:00:00Z' }),
    bead('demo-thought', { labels: ['idea'] }),
  ]
}

function boardApp(options: { readOnly?: boolean; pictures?: PictureIndex | null; issues?: FakeIssue[] } = {}) {
  const store = fakeStore(options.issues ?? seed())
  const app = createApp({
    client: new BeadsClient('/nowhere', store.runner, { actor: HUMAN.id, readOnly: options.readOnly === true }),
    repo: { name: 'demo', path: '/nowhere' },
    agentsview: null,
    human: HUMAN,
    token: TOKEN,
    config,
    device: 'desk',
    pictures: options.pictures ?? null,
  })
  return { app, ...store }
}

const post = (path: string, body: unknown) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bd-token': TOKEN },
    body: JSON.stringify(body),
  })

async function board(app: ReturnType<typeof createApp>): Promise<BoardPayload> {
  const response = await app.request('/api/board')
  expect(response.status).toBe(200)
  return (await response.json()) as BoardPayload
}
const find = (payload: BoardPayload, id: string): BeadSummary => payload.beads.find((b) => b.id === id)!

describe('/api/board', () => {
  it('says why each bead waits, from the config’s labels and stored metadata', async () => {
    const { app } = boardApp()
    const payload = await board(app)
    expect(payload.repo).toBe('demo')
    expect(payload.readOnly).toBe(false)
    expect(payload.live).toBe(false)
    expect(payload.lanes.map((lane) => lane.label)).toEqual(['garden', 'house'])
    const waits = Object.fromEntries(payload.beads.map((b) => [b.id, b.wait]))
    expect(waits).toEqual({
      'demo-call': 'decide',
      'demo-ask': 'ask',
      'demo-reply': 'reply',
      'demo-try': 'try',
      // snoozed into 2027: it waits on nobody until then
      'demo-talk': null,
      'demo-thought': null,
    })
    expect(find(payload, 'demo-ask').question).toBe('Blue or green shed?')
    expect(find(payload, 'demo-thought').thought).toBe(true)
    expect(find(payload, 'demo-try').readyToTry).toBe(true)
  })

  it('carries what the writes edit: priority, due, defer and the kept day', async () => {
    const { app } = boardApp()
    const payload = await board(app)
    expect(find(payload, 'demo-call')).toMatchObject({ priority: 1, due: '2026-12-06T09:00:00Z', defer: null, kept: null })
    expect(find(payload, 'demo-talk')).toMatchObject({ defer: '2027-01-01T00:00:00Z', kept: '2026-11-02' })
  })

  it('drops the reply wait once /seen stores its marker, under the same key the inbox reads', async () => {
    const { app, kv } = boardApp()
    const before = find(await board(app), 'demo-reply')
    expect(before.reply).toEqual({ at: '2026-11-28T10:00:00Z', name: 'Claude' })
    expect(before.replySeen).toBe(false)

    const seen = await app.request(post('/api/issues/demo-reply/seen', { at: before.reply!.at }))
    expect(seen.status).toBe(200)
    expect(kv).toEqual({ 'beadside.seen.desk.demo-reply': '2026-11-28T10:00:00Z' })

    const after = find(await board(app), 'demo-reply')
    expect(after.replySeen).toBe(true)
    expect(after.wait).toBeNull()
  })

  it('answers the write straight after /seen with the reply seen, before any board read', async () => {
    const { app } = boardApp()
    const before = find(await board(app), 'demo-reply')
    expect((await app.request(post('/api/issues/demo-reply/seen', { at: before.reply!.at }))).status).toBe(200)
    // no board read in between: the label write's own answer must already know the marker
    const write = await app.request(post('/api/issues/demo-reply/labels', { add: ['house'] }))
    expect(write.status).toBe(200)
    const { waits } = (await write.json()) as { waits: { replySeen: boolean; wait: string | null } }
    expect(waits.replySeen).toBe(true)
    expect(waits.wait).toBeNull()
  })

  it('answers a note with the thread as the reader shows it, the note last and marked as yours', async () => {
    const { app } = boardApp()
    const response = await app.request(post('/api/issues/demo-call/comment', { text: 'Go with the north bed.\n\nMore below.' }))
    expect(response.status).toBe(200)
    const { views, issue } = (await response.json()) as { views: { who: string; headline: string; rest: string }[]; issue: { id: string } }
    expect(issue.id).toBe('demo-call')
    expect(views.at(-1)).toMatchObject({ who: 'you', headline: 'Go with the north bed.', rest: 'More below.' })
  })

  it('keeps a seen marker when a kv read that started before it lands after it', async () => {
    const store = fakeStore(seed())
    // while `stall` is set, the next kv list answers what the store held when it started, once let go
    let stall: { started: () => void; release: Promise<void> } | null = null
    const runner: Runner = async (args) => {
      const answer = await store.runner(args)
      if (args[0] === 'kv' && args[1] === 'list' && stall) {
        const { started, release } = stall
        stall = null
        started()
        await release
      }
      return answer
    }
    const app = createApp({
      client: new BeadsClient('/nowhere', runner, { actor: HUMAN.id }),
      repo: { name: 'demo', path: '/nowhere' },
      agentsview: null,
      human: HUMAN,
      token: TOKEN,
      config,
      device: 'desk',
    })
    const at = find(await board(app), 'demo-reply').reply!.at
    // the board cache is fresh from here, so the next board read goes to kv only after a drop
    let letGo = () => {}
    const release = new Promise<void>((resolve) => {
      letGo = resolve
    })
    const started = new Promise<void>((resolve) => {
      stall = { started: resolve, release }
    })
    const reading = app.request('/api/board')
    await started
    expect((await app.request(post('/api/issues/demo-reply/seen', { at }))).status).toBe(200)
    letGo()
    await reading
    const write = await app.request(post('/api/issues/demo-reply/labels', { add: ['house'] }))
    const { waits } = (await write.json()) as { waits: { replySeen: boolean } }
    expect(waits.replySeen).toBe(true)
  })

  it('counts a marker another device stored, and ignores one older than the reply', async () => {
    const { app, kv } = boardApp()
    kv['beadside.seen.phone.demo-reply'] = '2026-11-28T09:30:00Z'
    expect(find(await board(app), 'demo-reply').wait).toBe('reply')
    kv['beadside.seen.phone.demo-reply'] = '2026-11-28T10:00:00.000Z'
    expect(find(await board(app), 'demo-reply').wait).toBeNull()
  })

  it('shows a write on the next read', async () => {
    const { app } = boardApp()
    expect(find(await board(app), 'demo-thought').priority).toBe(2)
    expect((await app.request(post('/api/issues/demo-thought/priority', { priority: 0 }))).status).toBe(200)
    expect(find(await board(app), 'demo-thought').priority).toBe(0)
    expect((await app.request(post('/api/issues/demo-call/labels', { remove: ['needs-human'] }))).status).toBe(200)
    expect(find(await board(app), 'demo-call').wait).toBeNull()
  })
})

describe('/api/beads/:id', () => {
  it('returns the full bead with the joins, the read marker and the labels a note may clear', async () => {
    const { app } = boardApp()
    const response = await app.request('/api/beads/demo-call')
    expect(response.status).toBe(200)
    const detail = (await response.json()) as BeadDetail
    expect(detail.summary.id).toBe('demo-call')
    expect(detail.clearable).toEqual(['needs-human'])
    expect(detail.noteRead).toBeNull()
    expect(detail.sessions).toBeNull()
    expect(detail.noteLines).toEqual([])
  })

  it('shows a note right after it is sent, with the flag on and the waiting label cleared', async () => {
    const { app } = boardApp()
    const sent = await app.request(post('/api/issues/demo-call/comment', { text: 'go with the hedge', clear: true }))
    expect(sent.status).toBe(200)
    const detail = (await (await app.request('/api/beads/demo-call')).json()) as BeadDetail
    expect(detail.comments.at(-1)).toMatchObject({ who: 'you', text: 'go with the hedge' })
    expect(detail.summary.labels).toEqual(['garden', 'from-human'])
    expect(detail.summary.unreadNote).toBe(true)
    expect(detail.clearable).toEqual([])
  })

  it('marks the note read when an agent replied after it', async () => {
    const { app } = boardApp()
    const detail = (await (await app.request('/api/beads/demo-reply')).json()) as BeadDetail
    expect(detail.noteRead).toEqual({ at: '2026-11-28T10:00:00Z', who: 'agent', name: 'Claude', source: 'reply' })
  })

  it('answers 404 for an unknown bead and 400 for a malformed id', async () => {
    const { app } = boardApp()
    expect((await app.request('/api/beads/demo-none')).status).toBe(404)
    expect((await app.request('/api/beads/..%2Fetc')).status).toBe(400)
  })
})

describe('/api/pictures/:key', () => {
  it('serves a picture a bead points at by its key, and nothing else', async () => {
    const root = mkdtempSync(join(tmpdir(), 'beadside-board-pictures-'))
    mkdirSync(join(root, 'shots'))
    writeFileSync(join(root, 'shots', 'gate-after.png'), 'not really a png')
    writeFileSync(join(root, 'secret.txt'), 'secret')
    const pictures = new PictureIndex([root], [root], join(root, '.thumbs'))
    const issues = seed()
    issues[0]!.description = 'the gate now: shots/gate-after.png'
    const { app } = boardApp({ pictures, issues })

    const summary = find(await board(app), 'demo-call')
    expect(summary.pictures.map((p) => p.name)).toEqual(['gate-after.png'])
    const response = await app.request(`/api/pictures/${summary.pictures[0]!.key}`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(await response.text()).toBe('not really a png')

    expect((await app.request('/api/pictures/0123456789abcdef')).status).toBe(404)
    expect((await app.request('/api/pictures/..%2Fsecret.txt')).status).toBe(404)
  })

  it('finds no pictures and serves none without an index', async () => {
    const { app } = boardApp()
    expect(find(await board(app), 'demo-call').pictures).toEqual([])
    expect((await app.request('/api/pictures/0123456789abcdef')).status).toBe(404)
  })
})

describe('--read-only', () => {
  it('says so in the session and the board', async () => {
    const { app } = boardApp({ readOnly: true })
    const session = (await (await app.request('/api/session')).json()) as { readOnly: boolean }
    expect(session.readOnly).toBe(true)
    expect((await board(app)).readOnly).toBe(true)
  })

  it('refuses every write with a body the ui can show, before bd runs', async () => {
    const { app, calls } = boardApp({ readOnly: true })
    const writes: [string, unknown][] = [
      ['/api/issues/demo-call/comment', { text: 'hello' }],
      ['/api/issues/demo-call/status', { status: 'closed' }],
      ['/api/issues/demo-call/priority', { priority: 1 }],
      ['/api/issues/demo-call/labels', { add: ['house'] }],
      ['/api/issues/demo-call/keep', {}],
      ['/api/issues/demo-call/due', { due: '+1w' }],
      ['/api/issues/demo-ask/ask/answer', { text: 'blue' }],
      ['/api/issues/demo-try/try/verdict', { verdict: 'works', revision: find(await board(app), 'demo-try').tryRevision }],
      ['/api/issues/demo-reply/seen', { at: '2026-11-28T10:00:00Z' }],
      ['/api/stale-picks', { day: '2026-12-03', ids: ['demo-talk'] }],
      ['/api/issues', { title: 'a new idea' }],
    ]
    for (const [path, body] of writes) {
      const response = await app.request(post(path, body))
      expect(response.status, path).toBe(403)
      expect((await response.json()) as WriteRefusal, path).toEqual({
        error: 'not saved: this board is read-only (started with --read-only)',
        readOnly: true,
      })
    }
    // the guard refuses before the runner: no write shape ever reached bd
    expect(calls.length).toBeGreaterThan(0)
    expect(calls.filter((args) => readOnlyRefusal(args) !== null)).toEqual([])
  })
})
