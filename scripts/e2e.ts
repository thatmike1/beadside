// end-to-end check of every write: a fresh beads store with made-up beads, the real server over
// it, each write over http, and the store read back with bd to prove the effect. prints a line
// per check and exits non-zero on any failure. `pnpm run e2e`; needs bd on PATH.
//
// the store lives under ~/.cache/beadside-e2e (outside any git repo) and is deleted afterwards;
// pass --keep to leave it for a look
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))
const KEEP = process.argv.includes('--keep')
const HUMAN = 'human:e2e-tester'
const SEED_ACTOR = 'e2e-seed'

// ---- the store

const cache = process.env['XDG_CACHE_HOME'] || join(homedir(), '.cache')
const store = join(cache, 'beadside-e2e', `run-${Date.now()}`)

function insideGit(dir: string): boolean {
  try {
    execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: dir, stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

function bd(args: string[], input?: string): string {
  return execFileSync('bd', args, {
    cwd: store,
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, BEADS_ACTOR: SEED_ACTOR, BD_NON_INTERACTIVE: '1' },
  })
}

const bdJson = <T>(args: string[]): T => JSON.parse(bd([...args, '--json'])) as T

interface StoredIssue {
  id: string
  status: string
  priority: number
  labels?: string[]
  close_reason?: string
  due_at?: string
  defer_until?: string
  assignee?: string
  created_by?: string
  metadata?: Record<string, unknown>
}
interface StoredComment {
  author: string
  text: string
}

const show = (id: string): StoredIssue => bdJson<StoredIssue[]>(['show', id])[0]!
const comments = (id: string): StoredComment[] => bdJson<StoredComment[] | null>(['comments', id]) ?? []
const kv = (): Record<string, unknown> => bdJson<Record<string, unknown>>(['kv', 'list'])
const exists = (id: string): boolean => {
  try {
    show(id)
    return true
  } catch {
    return false
  }
}

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString()

/** the local calendar day, as the board's own day keys use it */
const localDay = (d = new Date()) => {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const SEED = [
  { id: 'e2e-call', title: 'Pick the fence colour', labels: ['garden', 'needs-human'], priority: 1 },
  { id: 'e2e-talk', title: 'Talk through the shed plan', labels: ['house', 'talk-first'] },
  {
    id: 'e2e-ask',
    title: 'Which hose length',
    labels: ['garden'],
    metadata: { ask: { question: 'Ten or twenty metres?', options: [{ k: 'ten' }, { k: 'twenty' }], first_raised: '2026-11-20' } },
  },
  ...(['works', 'broken', 'cant'] as const).map((v) => ({
    id: `e2e-try-${v}`,
    title: `Check the new gate latch (${v})`,
    labels: ['house', 'try-it'],
    metadata: { try: { title: 'Open the gate with one hand', expect: 'it swings shut by itself', steps: ['open it', 'let go'], kit: [] } },
  })),
  { id: 'e2e-due', title: 'Order the compost', labels: ['garden'], due_at: day(3) },
  { id: 'e2e-stale', title: 'Sort the tool drawer', labels: ['house'], created_at: '2026-01-05T10:00:00Z', updated_at: '2026-01-06T10:00:00Z' },
  { id: 'e2e-thought', title: 'A pond, maybe', labels: ['idea'] },
  { id: 'e2e-close', title: 'Return the borrowed ladder', labels: ['house'] },
  { id: 'e2e-snooze', title: 'Repaint the mailbox', labels: ['house', 'needs-human'] },
  { id: 'e2e-reply', title: 'Fix the dripping tap', labels: ['house'] },
  { id: 'e2e-held', title: 'Oil the hinges', labels: ['house'], status: 'in_progress', assignee: 'agent:planter', priority: 3, due_at: day(5) },
  { id: 'e2e-blocker', title: 'Buy the oil', labels: ['house'] },
  { id: 'e2e-clear', title: 'Choose the paint', labels: ['house', 'needs-human'] },
  { id: 'e2e-waits', title: 'Fit the new hinge', labels: ['house'] },
  { id: 'e2e-old-talk', title: 'Talk about the hedge', labels: ['garden', 'talk-first'], created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z' },
  { id: 'e2e-epic', title: 'Plant the orchard', labels: ['garden'], issue_type: 'epic', assignee: 'agent:planter' },
  {
    id: 'e2e-closed-ask',
    title: 'Which apple variety',
    labels: ['garden'],
    status: 'closed',
    closed_at: day(-1),
    metadata: { ask: { question: 'Early or late apples?', options: [{ k: 'early' }, { k: 'late' }] } },
  },
]

const CONFIG = {
  human: { id: HUMAN, name: 'Tester' },
  lanes: [{ label: 'garden' }, { label: 'house' }],
  waiting: { labels: ['needs-human', 'talk-first'] },
  note: { addLabel: 'from-human', offerToClear: ['needs-human'] },
  thoughts: { label: 'idea' },
  capture: { labels: ['idea', 'garden'] },
  asks: {},
  tryIt: {},
}

function makeStore(): void {
  mkdirSync(store, { recursive: true })
  if (insideGit(store)) throw new Error(`${store} sits inside a git repository; refusing to make a store there`)
  bd(['init', '--prefix', 'e2e', '--non-interactive', '--skip-hooks', '--skip-agents', '--quiet'])
  const now = new Date().toISOString()
  const lines = SEED.map((b) =>
    JSON.stringify({ issue_type: 'task', status: 'open', priority: 2, created_at: now, updated_at: now, description: '', ...b }),
  )
  bd(['import', '-'], `${lines.join('\n')}\n`)
  // a bead waiting on another: bd refuses to close it
  bd(['dep', 'add', 'e2e-waits', 'e2e-blocker'])
  // an epic with one open child: bd refuses to close it
  bd(['create', 'Dig the first hole', '--parent', 'e2e-epic', '-t', 'task', '-l', 'garden'])
  // a reply waiting to be seen: the human's note, then an agent's answer
  bd(['comments', 'add', 'e2e-reply', `--author=${HUMAN}`, '--', 'is it the washer?'])
  bd(['comments', 'add', 'e2e-reply', '--author=agent:claude', '--', 'Yes, the washer. Swapped it.'])
  writeFileSync(join(store, '.beadside.json'), `${JSON.stringify(CONFIG, null, 2)}\n`)
}

// ---- the server

interface Server {
  child: ChildProcess
  url: string
  token: string
  device: string
}

async function startServer(extra: string[] = []): Promise<Server> {
  const child = spawn(process.execPath, [join(ROOT, 'bin', 'beadside.mjs'), '--repo', store, '--port', '0', '--no-open', ...extra], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, BEADS_ACTOR: '' },
  })
  let log = ''
  const url = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${log}`)), 30_000)
    const read = (chunk: Buffer) => {
      log += chunk.toString()
      const match = /open: (http:\/\/127\.0\.0\.1:\d+)\//.exec(log)
      if (match) {
        clearTimeout(timer)
        resolve(match[1]!)
      }
    }
    child.stdout!.on('data', read)
    child.stderr!.on('data', read)
    child.on('exit', (code) => reject(new Error(`server exited with ${code}:\n${log}`)))
  })
  const session = (await (await fetch(`${url}/api/session`)).json()) as { token: string; device: string }
  return { child, url, token: session.token, device: session.device }
}

async function stopServer(server: Server): Promise<void> {
  if (server.child.exitCode !== null) return
  const done = new Promise((resolve) => server.child.once('exit', resolve))
  server.child.kill('SIGTERM')
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 5000))])
}

async function send(server: Server, method: 'POST' | 'DELETE', path: string, body?: unknown) {
  const response = await fetch(`${server.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-bd-token': server.token, origin: server.url },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await response.text()
  let json: Record<string, unknown> = {}
  try {
    json = JSON.parse(text) as Record<string, unknown>
  } catch {
    // not json
  }
  return { status: response.status, json }
}

// ---- checks

interface Row {
  write: string
  ok: boolean
  detail: string
}
const rows: Row[] = []

async function check(write: string, run: () => Promise<string | void>): Promise<void> {
  try {
    const detail = await run()
    rows.push({ write, ok: true, detail: detail ?? '' })
  } catch (error) {
    rows.push({ write, ok: false, detail: error instanceof Error ? error.message : String(error) })
  }
}

function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

function okStatus(response: { status: number; json: Record<string, unknown> }, what: string) {
  expect(response.status === 200, `${what} answered ${response.status}: ${JSON.stringify(response.json)}`)
}

const lastComment = (id: string) => comments(id).at(-1)

async function run(): Promise<void> {
  makeStore()
  const server = await startServer()
  try {
    await check('cli search after an external comment', async () => {
      const read = () => JSON.parse(execFileSync(process.execPath, [
        join(ROOT, 'bin/beadside.mjs'), 'search', '"ceska posta"', '--json',
      ], { cwd: store, encoding: 'utf8' }))
      await fetch(`${server.url}/api/search?q=pond`).then((r) => r.json())
      expect(read().total === 0, 'unexpected existing hit')
      bd(['comments', 'add', 'e2e-thought', 'Česká pošta'])
      const result = read()
      expect(result.total === 1 && result.hits[0].id === 'e2e-thought', 'missing new comment')
    })

    await check('note, with clear', async () => {
      const answer = await send(server, 'POST', '/api/issues/e2e-call/comment', { text: 'Go with green.', clear: true })
      okStatus(answer, 'comment')
      // the answer carries the thread as the reader shows it, so the note leads before any read
      const views = answer.json['views'] as { who: string; headline: string }[] | undefined
      expect(views?.at(-1)?.who === 'you' && views.at(-1)?.headline === 'Go with green.', `views end with ${JSON.stringify(views?.at(-1))}`)
      const c = lastComment('e2e-call')
      expect(c?.author === HUMAN && c.text === 'Go with green.', `last comment is ${JSON.stringify(c)}`)
      const labels = show('e2e-call').labels ?? []
      expect(labels.includes('from-human'), `note flag missing: ${labels}`)
      expect(!labels.includes('needs-human'), `waiting label still on: ${labels}`)
      return `author ${c.author}, labels ${labels.join(' ')}`
    })

    await check('note, without clear', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-talk/comment', { text: 'Tomorrow works.' }), 'comment')
      const labels = show('e2e-talk').labels ?? []
      expect(labels.includes('from-human') && labels.includes('talk-first'), `labels ${labels}`)
      expect(lastComment('e2e-talk')?.author === HUMAN, 'wrong author')
      return `labels ${labels.join(' ')}`
    })

    await check('ask answer', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-ask/ask/answer', { text: 'twenty' }), 'answer')
      const answered = (show('e2e-ask').metadata?.['ask'] as { answered?: { text?: string; by?: string } } | undefined)?.answered
      expect(answered?.text === 'twenty' && answered.by === HUMAN, `ask.answered is ${JSON.stringify(answered)}`)
      expect(lastComment('e2e-ask')?.text === 'twenty', 'answer comment missing')
      expect((show('e2e-ask').labels ?? []).includes('from-human'), 'note flag missing')
      return `ask.answered.text ${answered.text}, by ${answered.by}`
    })

    await check('verdict works', async () => {
      const { summary } = await (await fetch(`${server.url}/api/beads/e2e-try-works`)).json() as { summary: { tryRevision: string } }
      okStatus(await send(server, 'POST', '/api/issues/e2e-try-works/try/verdict', { revision: summary.tryRevision, verdict: 'works' }), 'verdict')
      const issue = show('e2e-try-works')
      expect(issue.status === 'closed', `status ${issue.status}`)
      expect(!(issue.labels ?? []).includes('try-it'), `labels ${issue.labels}`)
      const last = (issue.metadata?.['try'] as { last?: { result?: string } } | undefined)?.last
      expect(last?.result === 'works', `try.last ${JSON.stringify(last)}`)
      return `closed, try-it off, try.last.result ${last.result}`
    })

    await check('verdict broken', async () => {
      const { summary } = await (await fetch(`${server.url}/api/beads/e2e-try-broken`)).json() as { summary: { tryRevision: string } }
      const refused = await send(server, 'POST', '/api/issues/e2e-try-broken/try/verdict', { revision: summary.tryRevision, verdict: 'broken' })
      expect(refused.status === 400, `broken without a note answered ${refused.status}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-try-broken/try/verdict', { revision: summary.tryRevision, verdict: 'broken', note: 'it sticks halfway' }), 'verdict')
      const issue = show('e2e-try-broken')
      const labels = issue.labels ?? []
      expect(issue.status !== 'closed', 'closed')
      expect(!labels.includes('try-it') && labels.includes('from-human'), `labels ${labels}`)
      expect(lastComment('e2e-try-broken')?.text.includes('it sticks halfway'), 'note missing from the comment')
      return `open, try-it off, flagged: ${labels.join(' ')}`
    })

    await check("verdict couldn't check", async () => {
      const { summary } = await (await fetch(`${server.url}/api/beads/e2e-try-cant`)).json() as { summary: { tryRevision: string } }
      okStatus(await send(server, 'POST', '/api/issues/e2e-try-cant/try/verdict', { revision: summary.tryRevision, verdict: 'cant', note: 'away from home' }), 'verdict')
      const labels = show('e2e-try-cant').labels ?? []
      expect(labels.includes('try-it') && labels.includes('from-human'), `labels ${labels}`)
      return `try-it kept, flagged: ${labels.join(' ')}`
    })

    for (const status of ['in_progress', 'blocked']) {
      await check(`undo snooze to ${status}`, async () => {
        const path = '/api/issues/e2e-snooze/status'
        okStatus(await send(server, 'POST', path, { status }), 'prepare')
        okStatus(await send(server, 'POST', path, { status: 'deferred', until: '+4w' }), 'snooze')
        expect(!!show('e2e-snooze').defer_until, 'missing defer date')
        okStatus(await send(server, 'POST', path, { status }), 'undo')
        const after = show('e2e-snooze')
        expect(after.status === status && !after.defer_until, `${after.status} ${after.defer_until}`)
        return `${status}, defer date cleared`
      })
    }

    await check('status close, with reason', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-close/status', { status: 'closed', reason: 'given back' }), 'close')
      const issue = show('e2e-close')
      expect(issue.status === 'closed' && issue.close_reason === 'given back', `${issue.status} / ${issue.close_reason}`)
      return `closed, reason "${issue.close_reason}"`
    })

    await check('status reopen', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-close/status', { status: 'open' }), 'reopen')
      expect(show('e2e-close').status === 'open', 'not reopened')
      return 'open again'
    })

    await check('status defer (snooze)', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-snooze/status', { status: 'deferred', until: '+2w' }), 'defer')
      const issue = show('e2e-snooze')
      const until = Date.parse(issue.defer_until ?? '')
      const days = (until - Date.now()) / 86_400_000
      expect(issue.status === 'deferred' && days > 12 && days < 16, `${issue.status}, defer_until ${issue.defer_until}`)
      return `deferred until ${issue.defer_until}`
    })

    await check('priority', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-due/priority', { priority: 0 }), 'priority')
      expect(show('e2e-due').priority === 0, 'priority unchanged')
      return 'p0'
    })

    await check('labels', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-due/labels', { add: ['house'], remove: ['garden'] }), 'labels')
      const labels = show('e2e-due').labels ?? []
      expect(labels.includes('house') && !labels.includes('garden'), `labels ${labels}`)
      return `labels ${labels.join(' ')}`
    })

    await check('keep', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-stale/keep', {}), 'keep')
      const kept = show('e2e-stale').metadata?.['kept_at']
      expect(kept === localDay(), `kept_at ${kept}`)
      return `kept_at ${kept}`
    })

    await check('due', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-due/due', { due: '2027-01-15' }), 'due')
      const due = show('e2e-due').due_at ?? ''
      expect(due.startsWith('2027-01-1'), `due_at ${due}`)
      return `due_at ${due}`
    })

    await check('due cleared', async () => {
      okStatus(await send(server, 'POST', '/api/issues/e2e-due/due', { due: null }), 'due clear')
      const due = show('e2e-due').due_at
      expect(!due, `due_at ${due}`)
      return 'due_at gone'
    })

    await check('refused close leaves the bead as it was', async () => {
      const before = show('e2e-epic')
      expect(before.assignee === 'agent:planter', `seeded assignee ${before.assignee}`)
      const refused = await send(server, 'POST', '/api/issues/e2e-epic/status', { status: 'closed' })
      expect(refused.status !== 200, `closing an epic with an open child answered ${refused.status}`)
      const after = show('e2e-epic')
      expect(after.status === 'open' && after.assignee === 'agent:planter', `${after.status}, assignee ${after.assignee}`)
      return `${refused.status} "${String(refused.json['error']).slice(0, 60)}…", still open, assignee ${after.assignee}`
    })

    // the undos the board sends, each read back from the store: the bead exactly as it was
    await check('undo of a close puts back status, holder, priority and date', async () => {
      const before = show('e2e-held')
      expect(before.status === 'in_progress' && before.assignee === 'agent:planter', `seeded ${before.status} ${before.assignee}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/status', { status: 'closed', reason: 'done' }), 'close')
      const closed = show('e2e-held')
      expect(closed.status === 'closed', `not closed: ${closed.status}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/status', { status: 'in_progress', assignee: 'agent:planter' }), 'undo')
      const after = show('e2e-held')
      const same = after.status === before.status && after.assignee === before.assignee && after.priority === before.priority && after.due_at === before.due_at
      expect(same, `after undo: ${after.status} ${after.assignee} p${after.priority} ${after.due_at}`)
      return `closed, then ${after.status}, held by ${after.assignee}, p${after.priority}, due as before`
    })

    await check('undo of priority, labels and due', async () => {
      const before = show('e2e-held')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/priority', { priority: 0 }), 'priority')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/priority', { priority: before.priority }), 'undo priority')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/labels', { add: ['garden'], remove: ['house'] }), 'labels')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/labels', { add: ['house'], remove: ['garden'] }), 'undo labels')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/due', { due: '+2w' }), 'due')
      okStatus(await send(server, 'POST', '/api/issues/e2e-held/due', { due: before.due_at }), 'undo due')
      const after = show('e2e-held')
      expect(after.priority === before.priority, `priority ${after.priority}`)
      expect((after.labels ?? []).join() === (before.labels ?? []).join(), `labels ${after.labels}`)
      expect(Date.parse(after.due_at ?? '') === Date.parse(before.due_at ?? ''), `due ${after.due_at} vs ${before.due_at}`)
      expect(after.status === before.status && after.assignee === before.assignee, `${after.status} ${after.assignee}`)
      return `p${after.priority}, ${(after.labels ?? []).join(' ')}, due ${after.due_at}`
    })

    await check('a refused close says what stops it, not --force', async () => {
      const refused = await send(server, 'POST', '/api/issues/e2e-waits/status', { status: 'closed' })
      const error = String(refused.json['error'])
      expect(refused.status === 409 && !/force/.test(error) && error.includes('e2e-blocker'), `${refused.status} "${error}"`)
      expect(show('e2e-waits').status === 'open', 'closed anyway')
      return `409 "${error}"`
    })

    await check('an edit does not move when a wait started', async () => {
      type Wire = { beads: { id: string; waitAt: string | null; waitFrom: string | null }[] }
      const read = async () => ((await (await fetch(`${server.url}/api/board`)).json()) as Wire).beads.find((b) => b.id === 'e2e-old-talk')!
      const before = await read()
      okStatus(await send(server, 'POST', '/api/issues/e2e-old-talk/priority', { priority: 1 }), 'priority')
      okStatus(await send(server, 'POST', '/api/issues/e2e-old-talk/priority', { priority: 2 }), 'undo priority')
      const after = await read()
      expect(after.waitAt === before.waitAt && after.waitFrom === 'filed' && after.waitAt?.startsWith('2026-10-01'), JSON.stringify({ before, after }))
      return `still ${after.waitAt} (${after.waitFrom}) after a priority change and its undo`
    })

    await check('a note that clears answers with the bead no longer waiting', async () => {
      type Wire = { beads: { id: string; wait: string | null }[] }
      const board = (await (await fetch(`${server.url}/api/board`)).json()) as Wire
      expect(board.beads.find((b) => b.id === 'e2e-clear')?.wait === 'decide', 'seeded bead does not wait as a call')
      const response = await send(server, 'POST', '/api/issues/e2e-clear/comment', { text: 'the grey one', clear: true })
      okStatus(response, 'note')
      const summary = response.json['waits'] as { labels: string[]; wait: string | null }
      expect(!summary.labels.includes('needs-human') && summary.wait === null, JSON.stringify(summary))
      return `answer carries labels ${summary.labels.join(' ')}, wait ${summary.wait}`
    })

    await check('a label write answers with why the bead waits now', async () => {
      const off = await send(server, 'POST', '/api/issues/e2e-old-talk/labels', { remove: ['talk-first'] })
      okStatus(off, 'labels')
      const waits = off.json['waits'] as { wait: string | null; labels: string[] }
      expect(waits.wait === null && !waits.labels.includes('talk-first'), JSON.stringify(waits))
      const on = await send(server, 'POST', '/api/issues/e2e-old-talk/labels', { add: ['talk-first'] })
      expect((on.json['waits'] as { wait: string | null }).wait === 'talk', JSON.stringify(on.json['waits']))
      return 'talk-first off: wait null; back on: wait talk'
    })

    await check('answer on a closed bead refused', async () => {
      const before = comments('e2e-closed-ask').length
      const refused = await send(server, 'POST', '/api/issues/e2e-closed-ask/ask/answer', { text: 'late' })
      expect(refused.status === 409, `answered ${refused.status} ${JSON.stringify(refused.json)}`)
      const ask = show('e2e-closed-ask').metadata?.['ask'] as { answered?: unknown } | undefined
      expect(comments('e2e-closed-ask').length === before && !ask?.answered, 'something landed on the closed bead')
      return `409, "${String(refused.json['error'])}", store unchanged`
    })

    await check('undo of a reopened snooze keeps its date', async () => {
      const snoozed = show('e2e-snooze')
      expect(snoozed.status === 'deferred' && snoozed.defer_until, `seeded by the defer check: ${snoozed.status} ${snoozed.defer_until}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-snooze/status', { status: 'open' }), 'reopen')
      // the undo the board sends: back to deferred with the date it had
      okStatus(await send(server, 'POST', '/api/issues/e2e-snooze/status', { status: 'deferred', until: snoozed.defer_until }), 'undo')
      const back = show('e2e-snooze')
      expect(back.status === 'deferred' && Date.parse(back.defer_until ?? '') === Date.parse(snoozed.defer_until!), `${back.status} ${back.defer_until}`)
      return `deferred until ${back.defer_until} again`
    })

    await check('snoozed beads wait on nobody', async () => {
      const board = (await (await fetch(`${server.url}/api/board`)).json()) as { beads: { id: string; wait: string | null; snoozed: boolean }[] }
      const bead = board.beads.find((b) => b.id === 'e2e-snooze')
      expect(bead?.snoozed === true && bead.wait === null, JSON.stringify(bead))
      return 'snoozed, no wait'
    })

    let captured = ''
    await check('capture', async () => {
      const response = await send(server, 'POST', '/api/issues', { title: 'Plant a cherry tree' })
      okStatus(response, 'capture')
      captured = (response.json['issue'] as { id: string }).id
      const issue = show(captured)
      const labels = issue.labels ?? []
      expect(labels.includes('idea') && labels.includes('garden'), `labels ${labels}`)
      return `${captured}, labels ${labels.join(' ')}`
    })

    await check('capture undo closes, keeping a comment added since', async () => {
      // another actor follows up on the fresh capture before the human presses undo
      bd(['comments', 'add', captured, '--author=agent:second', '--', 'I can source the tree'])
      // the board's undo of a capture: a close with this reason, never a delete
      okStatus(await send(server, 'POST', `/api/issues/${captured}/status`, { status: 'closed', reason: 'capture undone from beadside' }), 'undo')
      expect(exists(captured), `${captured} is gone`)
      const issue = show(captured)
      expect(issue.status === 'closed' && issue.close_reason === 'capture undone from beadside', `${issue.status} ${issue.close_reason}`)
      const thread = comments(captured)
      expect(thread.some((c) => c.author === 'agent:second' && c.text === 'I can source the tree'), `comments ${JSON.stringify(thread)}`)
      const gone = await send(server, 'DELETE', `/api/issues/${captured}`)
      expect(gone.status === 404 && exists(captured), `the old delete route answered ${gone.status}`)
      // and it comes back the way any closed bead does
      okStatus(await send(server, 'POST', `/api/issues/${captured}/status`, { status: 'open' }), 'reopen')
      expect(show(captured).status === 'open', `reopened as ${show(captured).status}`)
      return `${captured} closed with its comment, delete route gone (404), reopened`
    })

    await check('seen', async () => {
      const before = (await (await fetch(`${server.url}/api/board`)).json()) as { beads: { id: string; wait: string | null; reply: { at: string } | null }[] }
      const reply = before.beads.find((b) => b.id === 'e2e-reply')
      expect(reply?.wait === 'reply' && reply.reply, `e2e-reply waits as ${reply?.wait}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-reply/seen', { at: reply.reply.at }), 'seen')
      const key = `beadside.seen.${server.device}.e2e-reply`
      expect(kv()[key] === reply.reply.at, `kv ${key} = ${String(kv()[key])}`)
      // the next write's answer, before any board read, already knows the marker
      const write = await send(server, 'POST', '/api/issues/e2e-reply/labels', { add: ['e2e-mark'] })
      okStatus(write, 'labels after seen')
      const waits = write.json['waits'] as { replySeen?: boolean; wait?: string | null } | null
      expect(waits?.replySeen === true && waits.wait === null, `the write after seen answered waits ${JSON.stringify(waits)}`)
      okStatus(await send(server, 'POST', '/api/issues/e2e-reply/labels', { remove: ['e2e-mark'] }), 'labels back')
      const after = (await (await fetch(`${server.url}/api/board`)).json()) as typeof before
      expect(after.beads.find((b) => b.id === 'e2e-reply')?.wait === null, 'still waits as a reply after seen')
      return `${key} = ${reply.reply.at}, the next write and the board stop waiting`
    })

    await check('stale picks', async () => {
      const today = localDay()
      okStatus(await send(server, 'POST', '/api/stale-picks', { day: today, ids: ['e2e-stale'] }), 'stale picks')
      const key = `beadside.picks.${server.device}`
      const stored = JSON.parse(String(kv()[key])) as { day: string; ids: string[] }
      expect(stored.day === today && stored.ids.join() === 'e2e-stale', `kv ${key} = ${String(kv()[key])}`)
      return `${key} = ${stored.ids.join(',')} for ${stored.day}`
    })

    await check('board and detail read the writes', async () => {
      const detail = (await (await fetch(`${server.url}/api/beads/e2e-call`)).json()) as {
        summary: { labels: string[]; unreadNote: boolean; priority: number }
        comments: { who: string; text: string }[]
      }
      expect(detail.summary.unreadNote && detail.comments.at(-1)?.who === 'you', JSON.stringify(detail.summary))
      return 'detail shows the note and the flag'
    })
  } finally {
    await stopServer(server)
  }

  const readOnly = await startServer(['--read-only'])
  try {
    await check('--read-only refuses', async () => {
      const before = comments('e2e-talk').length
      const response = await send(readOnly, 'POST', '/api/issues/e2e-talk/comment', { text: 'should not land' })
      expect(response.status === 403 && response.json['readOnly'] === true, `answered ${response.status} ${JSON.stringify(response.json)}`)
      expect(comments('e2e-talk').length === before, 'a comment landed')
      return `403, "${String(response.json['error'])}", store unchanged`
    })
  } finally {
    await stopServer(readOnly)
  }
}

let fatal: unknown = null
try {
  await run()
} catch (error) {
  fatal = error
} finally {
  if (KEEP) console.log(`store kept at ${store}`)
  else rmSync(store, { recursive: true, force: true })
}

const width = Math.max(...rows.map((r) => r.write.length), 5)
for (const row of rows) console.log(`${row.ok ? 'pass' : 'FAIL'}  ${row.write.padEnd(width)}  ${row.detail}`)
if (fatal) console.error(`e2e could not finish: ${fatal instanceof Error ? fatal.message : String(fatal)}`)
const failed = rows.filter((r) => !r.ok).length
console.log(`${rows.length - failed}/${rows.length} passed`)
process.exit(fatal || failed ? 1 : 0)
