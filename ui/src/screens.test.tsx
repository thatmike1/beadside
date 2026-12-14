// @vitest-environment happy-dom
// the whole app rendered in a DOM over a fake server, for the screens a reviewer keeps opening:
// the reader switching beads, the reader after each write's answer lands, the run-through giving a
// verdict and moving on, a lane row leaving, and a Loose ends row settled and undone. the fake
// server's reads can be held, so a test sees the screen the write's own answer made, before the
// refetch could have fixed it
import { QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './app'
import { forgetDrafts } from './components/reader'
import type { BeadDetail, BeadSummary, BoardPayload, CommentView, WaitFields } from './board-types'
import { queryClient } from './query'
import { fakeBead } from './test-beads'
import { toasts } from './toasts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// a browser marks a cancelled animation's `finished` rejection as handled; happy-dom reports it
const animate = Element.prototype.animate
Element.prototype.animate = function (...args: Parameters<Element['animate']>) {
  const animation = animate.apply(this, args)
  animation.finished.catch(() => undefined)
  return animation
}

const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString()

// ---- the fake server

interface Store {
  beads: Map<string, BeadSummary>
  comments: Map<string, CommentView[]>
  extra: Map<string, Partial<BeadDetail>>
}

let store: Store
let sent: { path: string; body: unknown }[]
/** while set, every read of the board or a bead waits for it */
let readGate: Promise<void> | null
/** paths a write refuses with a 500 */
let failing: Set<string>
/** writes held on their way: the next write to a path waits for its answer, true refuses it */
let holds: { path: string; refused: Promise<boolean> }[]
/** every console.error and warning react raised */
let warnings: string[]
/** the server says it was started with --read-only */
let readOnly: boolean

function gate() {
  let open = () => {}
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { promise, open }
}

/** holds the next write to `path` until the returned function is called: true refuses it, false lets it save */
function holdNext(path: string) {
  let answer = (_refuse: boolean) => {}
  const refused = new Promise<boolean>((resolve) => {
    answer = resolve
  })
  holds.push({ path, refused })
  return answer
}

const waitsOf = (b: BeadSummary): WaitFields => ({
  id: b.id,
  status: b.status,
  labels: b.labels,
  wait: b.wait,
  waitAt: b.waitAt,
  waitFrom: b.waitFrom,
  question: b.question,
  reply: b.reply,
  replySeen: b.replySeen,
  unreadNote: b.unreadNote,
  readyToTry: b.readyToTry,
  snoozed: b.snoozed,
  assignee: b.assignee,
})

function detailOf(id: string): BeadDetail {
  const summary = store.beads.get(id)!
  return {
    summary,
    description: `what ${summary.title} is about`,
    notes: '',
    design: '',
    acceptance: '',
    closeReason: '',
    comments: store.comments.get(id) ?? [],
    links: [],
    pictures: [],
    missing: [],
    refs: {},
    tryKit: null,
    ask: null,
    clearable: summary.labels.filter((l) => l === 'needs-human'),
    noteRead: null,
    sessions: null,
    noteLines: [],
    ...store.extra.get(id),
  }
}

const comment = (id: string, who: 'you' | 'agent', headline: string): CommentView => ({
  id,
  who,
  name: who === 'you' ? 'You' : 'Claude',
  at: iso(Date.now()),
  headline,
  rest: '',
  text: headline,
} as CommentView)

function update(id: string, change: Partial<BeadSummary>) {
  store.beads.set(id, { ...store.beads.get(id)!, ...change })
}

function fakeServer() {
  return vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = String(input)
    const method = init?.method ?? 'GET'
    if (path === '/api/session') {
      return Response.json({
        token: 't',
        readOnly,
        human: { id: 'human:sam', name: 'Sam' },
        me: 'human:sam',
        device: 'test',
        repo: { name: 'demo', path: '/demo' },
        agentsview: null,
        config: { note: { addLabel: 'from-human', offerToClear: ['needs-human'] } },
      })
    }
    if (path.startsWith('/api/inbox-state')) return Response.json({ device: 'test', seen: {}, picks: { day: 'x', ids: ['demo-s'] } })
    if (method === 'GET') {
      if (readGate) await readGate
      if (path === '/api/board') {
        const board: BoardPayload = { generated: '', repo: 'demo', human: 'Sam', readOnly, live: false, lanes: [], beads: [...store.beads.values()] }
        return Response.json(board)
      }
      const bead = /^\/api\/beads\/(.+)$/.exec(path)
      if (bead) return Response.json(detailOf(decodeURIComponent(bead[1]!)))
      return Response.json({ error: 'not here' }, { status: 404 })
    }
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    sent.push({ path, body })
    const at = holds.findIndex((h) => h.path === path)
    if (at >= 0) {
      const [held] = holds.splice(at, 1)
      if (await held!.refused) return Response.json({ error: 'the store is busy' }, { status: 500 })
    }
    if (failing.has(path)) return Response.json({ error: 'the store is busy' }, { status: 500 })
    const write = /^\/api\/issues\/([^/]+)\/(.+)$/.exec(path)
    if (!write) return Response.json({ error: 'not here' }, { status: 404 })
    const id = decodeURIComponent(write[1]!)
    const route = write[2]!
    const fresh = () => {
      const d = detailOf(id)
      return { issue: { id, status: d.summary.status, labels: d.summary.labels }, waits: waitsOf(d.summary), views: d.comments }
    }
    if (route === 'comment') {
      store.comments.set(id, [...(store.comments.get(id) ?? []), comment(`n${sent.length}`, 'you', body.text)])
      const labels = store.beads.get(id)!.labels.filter((l) => !(body.clear && l === 'needs-human'))
      update(id, { labels: [...labels, 'from-human'], wait: body.clear ? null : store.beads.get(id)!.wait })
      return Response.json(fresh())
    }
    if (route === 'try/verdict') {
      store.comments.set(id, [...(store.comments.get(id) ?? []), comment(`v${sent.length}`, 'you', `Tried it: ${body.verdict}`)])
      if (body.verdict === 'works') update(id, { status: 'closed', readyToTry: false, wait: null, labels: [] })
      return Response.json({ ...fresh(), verdict: { result: body.verdict, at: iso(Date.now()) } })
    }
    if (route === 'due') {
      const due = body.due === null ? null : body.due.startsWith('+') ? iso(Date.now() + Number(body.due.slice(1, -1)) * 7 * DAY) : body.due
      update(id, { due })
      return Response.json({ issue: { id, status: store.beads.get(id)!.status, labels: [], due_at: due } })
    }
    if (route === 'status') {
      update(id, { status: body.status })
      return Response.json({ issue: { id, status: body.status, labels: [] }, waits: waitsOf(store.beads.get(id)!) })
    }
    if (route === 'seen') return Response.json({ id, at: body.at })
    return Response.json({ issue: { id, status: 'open', labels: [] } })
  })
}

// ---- rendering

let root: Root | null = null
let host: HTMLElement

const settle = async (ms = 0) => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

/** waits, a tick at a time, until `check` holds; fails with what it last saw */
async function until(check: () => boolean, what: string, ms = 2000) {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await settle(10)
  }
}

async function mount(hash = '#/') {
  window.location.hash = hash
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>,
    )
  })
  await until(() => !!host.querySelector('.masthead'), 'the board')
}

async function go(hash: string) {
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
  await settle()
}

const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)]
const one = (selector: string) => {
  const found = host.querySelector<HTMLElement>(selector)
  if (!found) throw new Error(`nothing matches ${selector}`)
  return found
}
const text = (selector: string) => host.querySelector(selector)?.textContent ?? ''
const button = (label: string | RegExp, within: ParentNode = host) => {
  const found = [...within.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
    typeof label === 'string' ? b.textContent?.trim() === label : label.test(b.textContent ?? ''),
  )
  if (!found) throw new Error(`no button ${label}`)
  return found
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
  await settle()
}

/** types into a controlled textarea or input the way a browser does */
async function type(el: HTMLTextAreaElement | HTMLInputElement, value: string) {
  await act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  const now = Date.now()
  store = { beads: new Map(), comments: new Map(), extra: new Map() }
  const beads = [
    fakeBead('demo-a', { title: 'Paint the fence', wait: 'decide', waitAt: iso(now - DAY), labels: ['needs-human'] }),
    fakeBead('demo-b', { title: 'Fix the gate' }),
    fakeBead('demo-c', { title: 'Order the seeds' }),
    fakeBead('demo-t', { title: 'Ship the lamp', tryTitle: 'Switch the lamp on at dusk', wait: 'try', tryRevision: 'fixture', readyToTry: true, labels: ['try-it'] }),
    fakeBead('demo-u', { title: 'Ship the bell', tryTitle: 'Ring the bell twice', wait: 'try', tryRevision: 'fixture', readyToTry: true, labels: ['try-it'] }),
    fakeBead('demo-d', { title: 'Renew the permit', due: iso(now - 3 * DAY) }),
    fakeBead('demo-r', { title: 'Sort the shed', wait: 'reply', reply: { at: iso(now - DAY), name: 'Claude' } }),
    fakeBead('demo-s', { title: 'Sweep the attic', updated: iso(now - 60 * DAY) }),
  ]
  for (const b of beads) store.beads.set(b.id, b)
  store.comments.set('demo-a', [comment('a1', 'agent', 'Which colour do you want?')])
  for (const id of ['demo-t', 'demo-u']) {
    const b = store.beads.get(id)!
    store.extra.set(id, {
      tryKit: { live: true, title: b.tryTitle!, app: null, why: null, verified: null, expect: null, shipped: null, commit: null, steps: [], kit: [], last: null },
    })
  }
  sent = []
  readGate = null
  failing = new Set()
  holds = []
  warnings = []
  readOnly = false
  vi.stubGlobal('fetch', fakeServer())
  const record = (...args: unknown[]) => warnings.push(args.map(String).join(' '))
  vi.spyOn(console, 'error').mockImplementation(record)
  vi.spyOn(console, 'warn').mockImplementation(record)
  queryClient.clear()
  toasts.dismiss()
  forgetDrafts()
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = null
  host?.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  // nothing on any screen made react complain: no duplicate keys, no updates outside act
  expect(warnings.filter((w) => /Warning|key|act\(/.test(w))).toEqual([])
})

describe('the reader', () => {
  it('switching between three beads shows one header, the right title, and keeps each draft', async () => {
    await mount('#/?b=demo-a')
    await until(() => !!host.querySelector('.note-box textarea'), 'the note box of a')
    await type(one('.note-box textarea') as HTMLTextAreaElement, 'blue, not green')

    await go('#/?b=demo-b')
    await until(() => text('.reader-title').startsWith('Fix the gate') && !!host.querySelector('.note-box textarea'), 'b in the reader')
    expect(all('.reader-top')).toHaveLength(1)
    expect((one('.note-box textarea') as HTMLTextAreaElement).value).toBe('')
    await type(one('.note-box textarea') as HTMLTextAreaElement, 'oil the hinge')

    await go('#/?b=demo-c')
    await until(() => text('.reader-title').startsWith('Order the seeds') && !!host.querySelector('.note-box textarea'), 'c in the reader')
    expect(all('.reader-top')).toHaveLength(1)
    expect(all('.reader-top .id').map((e) => e.textContent)).toEqual(['demo-c'])

    await go('#/?b=demo-a')
    await until(() => text('.reader-title').startsWith('Paint the fence') && !!host.querySelector('.note-box textarea'), 'a again')
    expect(all('.reader-top')).toHaveLength(1)
    expect((one('.note-box textarea') as HTMLTextAreaElement).value).toBe('blue, not green')
    await go('#/?b=demo-b')
    await until(() => text('.reader-title').startsWith('Fix the gate') && !!host.querySelector('.note-box textarea'), 'b again')
    expect((one('.note-box textarea') as HTMLTextAreaElement).value).toBe('oil the hinge')
  })

  it('keeps an unticked clear unticked after another bead, and the note then leaves the label on', async () => {
    await mount('#/?b=demo-a')
    await until(() => !!host.querySelector('.clear-toggle input'), 'the clear box of a')
    const box = () => one('.clear-toggle input') as HTMLInputElement
    expect(box().checked).toBe(true)
    await click(box())
    expect(box().checked).toBe(false)
    await type(one('.note-box textarea') as HTMLTextAreaElement, 'not yet, still thinking')

    await go('#/?b=demo-b')
    await until(() => text('.reader-title').startsWith('Fix the gate'), 'b in the reader')
    await go('#/?b=demo-a')
    await until(() => text('.reader-title').startsWith('Paint the fence') && !!host.querySelector('.clear-toggle input'), 'a again')
    expect(box().checked).toBe(false)
    expect(text('.note-box')).not.toContain('needs-human comes off')

    await click(button('Send note'))
    await until(() => sent.some((w) => w.path.endsWith('/comment')), 'the note sent')
    expect((sent.find((w) => w.path.endsWith('/comment'))!.body as { clear?: boolean }).clear).toBe(false)
    expect(store.beads.get('demo-a')!.labels).toContain('needs-human')
    await settle()
  })

  it('shows a note with clear at once: latest, no clear offered again, the lane row leaves', async () => {
    await mount('#/?b=demo-a')
    await until(() => !!host.querySelector('.note-box textarea'), 'the note box')
    expect(all('.lane-row').some((r) => r.textContent?.includes('Paint the fence'))).toBe(true)
    expect(text('.note-box')).toContain('and clear needs-human')
    await type(one('.note-box textarea') as HTMLTextAreaElement, 'blue it is')
    // the refetch after the write waits: what shows comes from the write's own answer
    const held = gate()
    readGate = held.promise
    await click(button('Send note'))
    await until(() => toasts.get()?.message === 'Note on demo-a, needs-human cleared', 'the toast')
    expect(text('.now .now-headline')).toBe('blue it is')
    expect(text('.note-box')).not.toContain('and clear')
    await click(button('Write another'))
    expect(text('.note-box')).not.toContain('needs-human comes off')
    expect(text('.note-box')).not.toContain('and clear')
    // the row leaves its lane
    await until(() => !all('.lane-row:not([data-leaving])').some((r) => r.textContent?.includes('Paint the fence')), 'the row leaving')
    readGate = null
    held.open()
    await settle()
  })

  it('shows a works verdict at once: closed in Manage, the stamp, the latest, the count', async () => {
    await mount('#/?b=demo-t')
    await until(() => !!host.querySelector('.try .chip.good'), 'the check')
    expect(text('.try-mark')).toContain('2 ready to try')
    const held = gate()
    readGate = held.promise
    await click(one('.try .chip.good'))
    await until(() => /works, closed/.test(toasts.get()?.message ?? ''), 'the toast')
    await click(one('.reader-top .manage-gear'))
    expect(text('.manage-now')).toBe('done')
    expect(all('.done-stamp')).toHaveLength(1)
    expect(text('.now .now-headline')).toBe('Tried it: works')
    expect(text('.try-mark')).toContain('1 ready to try')
    readGate = null
    held.open()
    await settle()
  })

  it('tries a seen mark that did not save again the next time the bead opens', async () => {
    failing.add('/api/issues/demo-r/seen')
    await mount('#/?b=demo-r')
    await until(() => sent.filter((s) => s.path.endsWith('/seen')).length === 1, 'the first mark')
    await until(() => toasts.get()?.tone === 'error', 'the failure')
    failing.clear()
    await go('#/')
    await go('#/?b=demo-r')
    await until(() => sent.filter((s) => s.path.endsWith('/seen')).length === 2, 'the second mark')
  })
})

describe('the run-through', () => {
  function title(id: string, value: string) {
    update(id, { tryTitle: value })
    store.extra.get(id)!.tryKit!.title = value
  }

  it('shows the request in each row, keeping older checks under Try and empty filters disabled', async () => {
    title('demo-t', 'Confirm the lamp came on')
    await mount('#/try')
    const filters = one('.run-filters')
    expect(button(/^All 2$/, filters).getAttribute('aria-pressed')).toBe('true')
    expect(button(/^Judge 0$/, filters).disabled).toBe(true)
    await click(button(/^Confirm 1$/, filters))
    expect(all('.run-item')).toHaveLength(1)
    expect(text('.run-item-title')).toBe('Confirm the lamp came on')
    expect(text('.run-title')).toBe('Confirm the lamp came on')
    await click(button(/^Try 1$/, filters))
    expect(text('.run-item-title')).toContain('Ring the bell twice')
    expect(text('.run-kind')).toBe('Try')
    expect(text('.run-title')).toBe('Ring the bell twice')
    expect(sent).toHaveLength(0)
  })

  it('keeps verdict drafts and skip navigation inside their checks across filters', async () => {
    title('demo-t', 'Judge the light')
    title('demo-u', 'Try ringing the bell')
    await mount('#/try')
    const filters = one('.run-filters')
    await click(button(/^Judge/, filters))
    await until(() => host.querySelector<HTMLButtonElement>('.verdict.good')?.disabled === false, 'the lamp')
    await click(button(/^Still broken/, one('.verdicts')))
    await type(one('.verdict-note textarea') as HTMLTextAreaElement, 'too dim')
    await click(button(/^Try/, filters))
    await click(button(/^Skip/, one('.verdicts')))
    expect(text('.run-title')).toBe('Try ringing the bell')
    expect(one('.verdict-note').classList.contains('open')).toBe(false)
    expect((one('.verdict-note textarea') as HTMLTextAreaElement).value).toBe('')
    await click(button(/^Judge/, filters))
    expect((one('.verdict-note textarea') as HTMLTextAreaElement).value).toBe('too dim')
    await click(button(/^All/, filters))
    expect(all('.run-item')).toHaveLength(2)
    expect(text('.run-title')).toBe('Judge the light')
    expect(all('.run-item.v-skip')).toHaveLength(1)
    expect(sent).toHaveLength(0)
  })

  it('moves to another check of the same kind after Works and keeps the mark in All', async () => {
    title('demo-t', 'Confirm the light came on')
    title('demo-u', 'Try ringing the bell')
    const copy = { ...store.beads.get('demo-t')!, id: 'demo-v', tryTitle: 'Confirm the light went off' }
    store.beads.set(copy.id, copy)
    store.extra.set(copy.id, { tryKit: { ...store.extra.get('demo-t')!.tryKit!, title: copy.tryTitle } })
    await mount('#/try')
    await click(button(/^Confirm 2$/, one('.run-filters')))
    await until(() => host.querySelector<HTMLButtonElement>('.verdict.good')?.disabled === false, 'a verdict')
    const first = text('.run-title')
    await click(button(/^Works/, one('.verdicts')))
    await until(() => text('.run-title') !== first, 'the second confirmation')
    expect(text('.run-title')).toMatch(/^Confirm /)
    expect(text('.run-heading')).toContain('1 of 2 answered')
    await click(button(/^All 3$/, one('.run-filters')))
    expect(all('.run-item.v-works')).toHaveLength(1)
    expect(text('.run-heading')).toContain('1 of 3 answered')
  })

  it('gives a verdict, names the check in the toast and moves on to the next', async () => {
    await mount('#/try')
    await until(() => host.querySelector<HTMLButtonElement>('.verdict.good')?.disabled === false, 'the first check and its verdict buttons')
    const first = text('.run-title')
    expect(['Switch the lamp on at dusk', 'Ring the bell twice']).toContain(first)
    await click(button(/^Works/, one('.verdicts')))
    await until(() => /works, closed/.test(toasts.get()?.message ?? ''), 'the toast')
    expect(toasts.get()?.message).toContain(`“${first}”`)
    expect(sent.find((w) => w.path.endsWith('/try/verdict'))?.body).toMatchObject({ revision: 'fixture' })
    await until(() => text('.run-title') !== first && text('.run-title') !== '', 'the next check')
    expect(all('.run-title')).toHaveLength(1)
  })

  it('keeps an unsent verdict note on its check while another check is looked at', async () => {
    await mount('#/try')
    await until(() => host.querySelector<HTMLButtonElement>('.verdict.good')?.disabled === false, 'the first check and its verdict buttons')
    const first = text('.run-title')
    await click(button(/^Still broken/, one('.verdicts')))
    await until(() => !!host.querySelector('.verdict-note textarea'), 'the note box')
    await type(one('.verdict-note textarea') as HTMLTextAreaElement, 'the lamp stays dark')

    await click(all('.run-item').find((r) => !r.classList.contains('on'))!)
    await until(() => text('.run-title') !== first && text('.run-title') !== '', 'the other check')
    // the other check has no note of its own open
    expect(button(/^Still broken/, one('.verdicts')).textContent).not.toContain('Send')

    await click(all('.run-item').find((r) => !r.classList.contains('on'))!)
    await until(() => text('.run-title') === first, 'the first check again')
    expect((one('.verdict-note textarea') as HTMLTextAreaElement).value).toBe('the lamp stays dark')
    expect(button(/Still broken/, one('.verdicts')).textContent).toContain('Send')
    expect(sent.filter((w) => w.path.endsWith('/try/verdict'))).toEqual([])
  })
})

describe('search', () => {
  it('brings the page to its top when / opens search on a board scrolled down', async () => {
    await mount('#/')
    const scrolled = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '/', bubbles: true }))
    })
    expect(document.activeElement?.id).toBe('search-box')
    await type(one('#search-box') as HTMLInputElement, 'fence')
    await until(() => window.location.hash.includes('q=fence'), 'the search in the address')
    await settle()
    expect(scrolled).toHaveBeenCalledWith({ top: 0 })
  })
})

describe('the run-through ticks', () => {
  it('keeps the steps ticked on a check after another check is looked at', async () => {
    for (const id of ['demo-t', 'demo-u']) {
      const kit = store.extra.get(id)!.tryKit!
      const steps = [
        { id: 's1', title: 'Wait for dusk', note: null },
        { id: 's2', title: 'Flip the switch', note: null },
      ]
      store.extra.set(id, { tryKit: { ...kit, steps } })
    }
    await mount('#/try')
    await until(() => all('.run-steps input[type=checkbox]').length === 2, 'the steps of the first check')
    const first = text('.run-title')
    const boxes = () => all('.run-steps input[type=checkbox]') as HTMLInputElement[]
    await click(boxes()[1]!)
    expect(boxes().map((b) => b.checked)).toEqual([false, true])

    await click(all('.run-item').find((r) => !r.classList.contains('on'))!)
    await until(() => text('.run-title') !== first && boxes().length === 2, 'the other check')
    expect(boxes().map((b) => b.checked)).toEqual([false, false])

    await click(all('.run-item').find((r) => !r.classList.contains('on'))!)
    await until(() => text('.run-title') === first && boxes().length === 2, 'the first check again')
    expect(boxes().map((b) => b.checked)).toEqual([false, true])
  })
})

/** a local date `days` from today, as the date input gives it */
const dayFromNow = (days: number) => {
  const d = new Date(Date.now() + days * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

describe('loose ends', () => {
  it('settles a row re-dated within the week, and an undo makes it a live row again', async () => {
    await mount('#/loose')
    await until(() => all('.loose-row').some((r) => r.textContent?.includes('Renew the permit')), 'the overdue row')
    const row = () => all('.loose-row').find((r) => r.textContent?.includes('Renew the permit'))!
    expect(row().querySelector('.loose-why')?.textContent).toMatch(/^overdue/)
    // a date inside the next seven days keeps the bead on the list: it never leaves, so only the undo can say it is live
    const date = dayFromNow(3)
    await type(row().querySelector('input[type=date]') as HTMLInputElement, date)
    await click(button('Set', row()))
    await until(() => row().hasAttribute('data-settled'), 'the row settled')
    expect(row().textContent).toContain(`re-dated to ${date}`)
    await until(() => toasts.get()?.undo != null, 'the undo')
    await act(async () => {
      await toasts.runUndo()
    })
    await settle()
    await until(() => !row().hasAttribute('data-settled'), 'the row live again')
    expect(row().querySelector('.loose-why')?.textContent).toMatch(/^overdue/)
    expect(() => button('+1w', row())).not.toThrow()
  })

  for (const action of ['Snooze 4w', 'Close'] as const) {
    it(`brings a stale row back live after its ${action} is undone`, async () => {
      await mount('#/loose')
      await until(() => all('.loose-row').some((r) => r.textContent?.includes('Sweep the attic')), 'the stale row')
      const row = () => all('.loose-row').find((r) => r.textContent?.includes('Sweep the attic'))!
      await click(button(action, row()))
      await until(() => toasts.get()?.undo != null, 'the undo')
      expect(row().hasAttribute('data-settled')).toBe(true)
      await act(async () => {
        await toasts.runUndo()
      })
      await until(() => !row().hasAttribute('data-settled'), 'the row live again')
      expect(() => button('Keep', row())).not.toThrow()
    })
  }
})

// manage lives behind a gear in the reader's top bar. these reach every control through it
const gear = () => one('.reader-top .manage-gear') as HTMLButtonElement
/** opens the manage panel from the gear, unless it is open already */
async function manage() {
  if (!host.querySelector('.manage')) await click(gear())
  await until(() => !!host.querySelector('.manage'), 'the manage panel')
}
/** a bead in the reader with its gear ready, the panel as it comes back */
async function openBead(id: string, title: string) {
  await go(`#/?b=${id}`)
  await until(() => text('.reader-title').startsWith(title) && !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), `${title} in the reader`)
}
const waiting = () => gear().classList.contains('waiting')

describe('the manage gear', () => {
  const escapeOn = (target: EventTarget) =>
    act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

  it('opens Manage from the top bar, with nothing of it left in the side column, and closes back to the gear', async () => {
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-side') && !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    expect(host.querySelector('.reader-side .manage')).toBeNull()
    expect(host.querySelector('.manage')).toBeNull()
    expect(text('.reader-side')).not.toContain('Filed')
    expect(gear().getAttribute('aria-label')).toBe('Manage this bead')
    expect(gear().getAttribute('aria-expanded')).toBe('false')

    await click(gear())
    expect(gear().getAttribute('aria-expanded')).toBe('true')
    expect(one('.reader-top').contains(one('.manage'))).toBe(true)
    expect(one('.manage').contains(document.activeElement)).toBe(true)
    // when it was filed sits with the rest of the bead's record
    expect(text('.manage')).toContain('Filed')

    await click(one('.manage .manage-shut'))
    expect(host.querySelector('.manage')).toBeNull()
    expect(document.activeElement).toBe(gear())
    await click(gear())
    await click(gear())
    expect(host.querySelector('.manage')).toBeNull()
  })

  it('takes escape before the reader: the panel shuts, then the bead', async () => {
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    // from a control inside the panel
    await manage()
    await escapeOn(document.activeElement!)
    expect(host.querySelector('.manage')).toBeNull()
    expect(host.querySelector('.reader')).not.toBeNull()
    expect(document.activeElement).toBe(gear())
    // and with focus fallen out of it, onto the page
    await manage()
    ;(document.activeElement as HTMLElement).blur()
    await escapeOn(window)
    expect(host.querySelector('.manage')).toBeNull()
    expect(host.querySelector('.reader')).not.toBeNull()
    await escapeOn(window)
    await until(() => !host.querySelector('.reader'), 'the reader closed')
  })

  it('shuts the close form on escape, then the panel, then the reader', async () => {
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    await manage()
    await click(button('Close…', one('.manage')))
    const reason = one('.manage input[aria-label="close reason"]')
    await escapeOn(reason)
    expect(host.querySelector('.manage input[aria-label="close reason"]')).toBeNull()
    expect(host.querySelector('.manage')).not.toBeNull()
    await escapeOn(window)
    expect(host.querySelector('.manage')).toBeNull()
    expect(host.querySelector('.reader')).not.toBeNull()
  })

  it('says on the gear that a label typed and not added waits behind it, after another bead too', async () => {
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    expect(waiting()).toBe(false)
    await manage()
    await type(one('.manage input[aria-label="add a label"]') as HTMLInputElement, 'garden')
    await click(one('.manage .manage-shut'))
    expect(waiting()).toBe(true)
    expect(gear().getAttribute('aria-label')).toBe('Manage this bead, unsent changes wait in it')
    expect(text('.reader-top .manage-gear')).toContain('unsent')

    await openBead('demo-c', 'Order the seeds')
    expect(waiting()).toBe(false)
    await openBead('demo-b', 'Fix the gate')
    expect(host.querySelector('.manage')).toBeNull()
    expect(waiting()).toBe(true)
    await manage()
    expect((one('.manage input[aria-label="add a label"]') as HTMLInputElement).value).toBe('garden')
  })

  it('marks the gear when a refused label comes back with the panel shut', async () => {
    const answer = holdNext('/api/issues/demo-b/labels')
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    await manage()
    await type(one('.manage input[aria-label="add a label"]') as HTMLInputElement, 'garden')
    await click(button('Add', one('.manage')))
    await click(one('.manage .manage-shut'))
    expect(waiting()).toBe(false)
    await act(async () => answer(true))
    await until(() => toasts.get()?.tone === 'error', 'the refusal')
    expect(waiting()).toBe(true)
  })

  it('opens on a read-only board too, says why nothing changes, and every control is off', async () => {
    readOnly = true
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    await manage()
    expect(text('.manage')).toContain('read-only')
    expect((one('.manage .manage-rows') as HTMLFieldSetElement).disabled).toBe(true)
    // with nothing to press, focus goes to the panel's own close button
    expect(document.activeElement).toBe(one('.manage .manage-shut'))
  })

  it('opens again on a bead left with a close form and its reason', async () => {
    await mount('#/?b=demo-b')
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    await manage()
    await click(button('Close…', one('.manage')))
    await type(one('.manage input[aria-label="close reason"]') as HTMLInputElement, 'the gate is new')
    await openBead('demo-c', 'Order the seeds')
    expect(host.querySelector('.manage')).toBeNull()
    await openBead('demo-b', 'Fix the gate')
    expect((one('.manage input[aria-label="close reason"]') as HTMLInputElement).value).toBe('the gate is new')
  })
})

describe('manage drafts', () => {
  const field = (label: string) => one(`.manage input[aria-label="${label}"]`) as HTMLInputElement
  const manageButton = (label: string | RegExp) => button(label, one('.manage'))
  /** a bead in the reader with its manage panel open */
  async function open(id: string, title: string) {
    await openBead(id, title)
    await manage()
  }
  async function start(id = 'demo-b') {
    await mount(`#/?b=${id}`)
    await until(() => !!host.querySelector('.reader-top .manage-gear:not(:disabled)'), 'b with its gear')
    await manage()
  }

  it('keeps a close reason typed and not sent, with its panel open, after another bead', async () => {
    await start()
    await click(manageButton('Close…'))
    await type(field('close reason'), 'the gate is new')
    await open('demo-c', 'Order the seeds')
    expect(host.querySelector('.manage input[aria-label="close reason"]')).toBeNull()
    await openBead('demo-b', 'Fix the gate')
    expect(field('close reason').value).toBe('the gate is new')

    // sent: the reason leaves with the close and is no draft any more
    await click(manageButton('Close it'))
    await until(() => sent.some((w) => w.path.endsWith('/demo-b/status')), 'the close')
    expect(sent.find((w) => w.path.endsWith('/demo-b/status'))!.body).toMatchObject({ status: 'closed', reason: 'the gate is new' })
    await until(() => toasts.get()?.message === 'demo-b closed', 'the toast')
    await act(async () => update('demo-b', { status: 'open' }))
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(host.querySelector('.manage')).toBeNull()
    expect(waiting()).toBe(false)
  })

  it('keeps a close reason whose close did not save, after another bead', async () => {
    failing.add('/api/issues/demo-b/status')
    await start()
    await click(manageButton('Close…'))
    await type(field('close reason'), 'the gate is new')
    await click(manageButton('Close it'))
    await until(() => toasts.get()?.tone === 'error', 'the failure')
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(field('close reason').value).toBe('the gate is new')
  })

  it('keeps a label typed and not added after another bead, and drops it once added', async () => {
    await start()
    await type(field('add a label'), 'garden')
    await open('demo-c', 'Order the seeds')
    expect(field('add a label').value).toBe('')
    await open('demo-b', 'Fix the gate')
    expect(field('add a label').value).toBe('garden')

    await click(manageButton('Add'))
    await until(() => sent.some((w) => w.path.endsWith('/demo-b/labels')), 'the label sent')
    expect(field('add a label').value).toBe('')
    await open('demo-c', 'Order the seeds')
    await open('demo-b', 'Fix the gate')
    expect(field('add a label').value).toBe('')
  })

  it('keeps a due date filled in and not set after another bead, and drops it once set', async () => {
    const date = dayFromNow(10)
    await start()
    await type(field('due on'), date)
    await open('demo-c', 'Order the seeds')
    expect(field('due on').value).toBe('')
    await openBead('demo-b', 'Fix the gate')
    expect(waiting()).toBe(true)
    await manage()
    expect(field('due on').value).toBe(date)

    await click(manageButton('Set'))
    await until(() => sent.some((w) => w.path.endsWith('/demo-b/due')), 'the date sent')
    expect(sent.find((w) => w.path.endsWith('/demo-b/due'))!.body).toEqual({ due: date })
    await open('demo-c', 'Order the seeds')
    await open('demo-b', 'Fix the gate')
    expect(field('due on').value).toBe('')
  })

  it('puts a due date back when the write does not save', async () => {
    const date = dayFromNow(10)
    failing.add('/api/issues/demo-b/due')
    await start()
    await type(field('due on'), date)
    await click(manageButton('Set'))
    await until(() => toasts.get()?.tone === 'error', 'the failure')
    expect(field('due on').value).toBe(date)
  })

  it('leaves the date box empty when an older date is refused after a newer one saved', async () => {
    const first = dayFromNow(10)
    const second = dayFromNow(20)
    const answer = holdNext('/api/issues/demo-b/due')
    await start()
    await type(field('due on'), first)
    await click(manageButton('Set'))
    await open('demo-c', 'Order the seeds')
    await open('demo-b', 'Fix the gate')
    await type(field('due on'), second)
    await click(manageButton('Set'))
    await until(() => store.beads.get('demo-b')!.due === second, 'the newer date saved')
    expect(field('due on').value).toBe('')
    await act(async () => answer(true))
    await until(() => toasts.get()?.tone === 'error', 'the older refusal')
    expect(field('due on').value).toBe('')
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(waiting()).toBe(false)
    await manage()
    expect(field('due on').value).toBe('')
  })

  it('leaves the label box empty when an older label is refused after a newer one was added', async () => {
    const answer = holdNext('/api/issues/demo-b/labels')
    await start()
    await type(field('add a label'), 'garden')
    await click(manageButton('Add'))
    await open('demo-c', 'Order the seeds')
    await open('demo-b', 'Fix the gate')
    await type(field('add a label'), 'shed')
    await click(manageButton('Add'))
    await until(() => sent.filter((w) => w.path.endsWith('/demo-b/labels')).length === 2, 'the newer label sent')
    await settle(20)
    expect(field('add a label').value).toBe('')
    await act(async () => answer(true))
    await until(() => toasts.get()?.tone === 'error', 'the older refusal')
    expect(field('add a label').value).toBe('')
    expect(waiting()).toBe(false)
  })

  it('opens the close form again, with its reason, when the refusal lands after another bead and back', async () => {
    const answer = holdNext('/api/issues/demo-b/status')
    await start()
    await click(manageButton('Close…'))
    await type(field('close reason'), 'the gate is new')
    await click(manageButton('Close it'))
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    await act(async () => answer(true))
    await until(() => toasts.get()?.tone === 'error', 'the refusal')
    // the panel was shut when the refusal landed: the gear says so, and the form is there inside
    expect(waiting()).toBe(true)
    await manage()
    expect(field('close reason').value).toBe('the gate is new')
  })

  it('opens the snooze form again, with its date, when the refusal lands after another bead and back', async () => {
    const date = dayFromNow(10)
    const answer = holdNext('/api/issues/demo-b/status')
    await start()
    await click(manageButton('Snooze…'))
    await type(field('snooze until'), date)
    await click(manageButton('Until then'))
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    await act(async () => answer(true))
    await until(() => toasts.get()?.tone === 'error', 'the refusal')
    expect(waiting()).toBe(true)
    await manage()
    expect(field('snooze until').value).toBe(date)
  })

  it('drops a snooze date filled in once four weeks was chosen instead', async () => {
    await start()
    await click(manageButton('Snooze…'))
    await type(field('snooze until'), dayFromNow(10))
    await click(manageButton('Four weeks'))
    await until(() => store.beads.get('demo-b')!.status === 'deferred', 'the snooze saved')
    await settle(20)
    // back on the list, as after an undo
    await act(async () => {
      update('demo-b', { status: 'open' })
      await queryClient.invalidateQueries()
    })
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(host.querySelector('.manage')).toBeNull()
    expect(waiting()).toBe(false)
    await manage()
    await until(() => [...one('.manage').querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Snooze…'), 'the snooze button')
    await click(manageButton('Snooze…'))
    expect(field('snooze until').value).toBe('')
  })

  it('comes back with only the form that was open, the other draft kept behind its button', async () => {
    const date = dayFromNow(10)
    await start()
    await click(manageButton('Close…'))
    await type(field('close reason'), 'the gate is new')
    await click(manageButton('Snooze…'))
    await type(field('snooze until'), date)
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(field('snooze until').value).toBe(date)
    expect(host.querySelector('.manage input[aria-label="close reason"]')).toBeNull()
    await click(manageButton('Close…'))
    expect(field('close reason').value).toBe('the gate is new')
    expect(host.querySelector('.manage input[aria-label="snooze until"]')).toBeNull()
  })

  it('shuts a form left open and empty, and drops a due date once a button re-dated the bead', async () => {
    await start()
    await click(manageButton('Close…'))
    await type(field('due on'), dayFromNow(10))
    await click(manageButton('+2w'))
    await until(() => !!store.beads.get('demo-b')!.due, 'the re-date saved')
    await settle(20)
    expect(field('due on').value).toBe('')
    await openBead('demo-c', 'Order the seeds')
    await openBead('demo-b', 'Fix the gate')
    expect(host.querySelector('.manage')).toBeNull()
    expect(waiting()).toBe(false)
  })
})

describe('a maximized lane', () => {
  const escape = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

  it('shrinks back on escape the way its button does, and restores when the shrink ends', async () => {
    await mount('#/?m=decide')
    await until(() => !!document.querySelector('.max-panel'), 'the maximized lane')
    const panel = document.querySelector<HTMLElement>('.max-panel')!
    for (const animation of panel.getAnimations()) animation.finish()
    await escape()
    // the shrink is playing: the panel is still on screen
    expect(document.querySelector('.max-panel')).toBe(panel)
    expect(panel.getAnimations().length).toBeGreaterThan(0)
    await act(async () => {
      for (const animation of panel.getAnimations()) animation.finish()
    })
    await until(() => !document.querySelector('.max-panel'), 'the board back')
    expect(window.location.hash).not.toContain('m=decide')
  })

  it('restores at once on a second escape while the shrink plays', async () => {
    await mount('#/?m=decide')
    await until(() => !!document.querySelector('.max-panel'), 'the maximized lane')
    await escape()
    expect(document.querySelector('.max-panel')).not.toBeNull()
    await escape()
    await until(() => !document.querySelector('.max-panel'), 'the board back')
  })
})

describe('arranging a maximized lane', () => {
  // two homes and a bead with none, four talks across them: the garden holds two, so it leads
  beforeEach(() => {
    localStorage.removeItem('beadside.max.arrange')
    const now = Date.now()
    const beads = [
      fakeBead('demo-h1', { title: 'Garden', type: 'epic' }),
      fakeBead('demo-h2', { title: 'Kitchen', type: 'epic' }),
      fakeBead('demo-k1', { title: 'Plan the beds', parent: 'demo-h1', wait: 'talk', waitAt: iso(now - 2 * DAY) }),
      fakeBead('demo-k2', { title: 'Pick the tiles', parent: 'demo-h2', wait: 'talk', waitAt: iso(now - DAY) }),
      fakeBead('demo-k3', { title: 'Prune the roses', parent: 'demo-h1', wait: 'talk', waitAt: iso(now - 20 * DAY) }),
      fakeBead('demo-k4', { title: 'Name the cat', wait: 'talk', waitAt: iso(now - 3 * DAY) }),
    ]
    for (const b of beads) store.beads.set(b.id, b)
  })

  const panel = () => document.querySelector<HTMLElement>('.max-panel')!
  const choice = (label: string) => [...panel().querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent?.trim() === label)!
  const pick = (label: string) => click(choice(label))
  const titles = (within: ParentNode, selector: string) => [...within.querySelectorAll(selector)].map((e) => e.textContent)

  it('starts on the wall and switches to the homes and the list and back', async () => {
    await mount('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel .lane-cards'), 'the wall')
    expect(choice('Wall').getAttribute('aria-checked')).toBe('true')
    expect(panel().querySelectorAll('.lane-card')).toHaveLength(4)

    await pick('By home')
    expect(choice('By home').getAttribute('aria-checked')).toBe('true')
    expect(choice('Wall').getAttribute('aria-checked')).toBe('false')
    expect(panel().querySelector('.lane-cards')).toBeNull()
    expect(panel().querySelectorAll('.max-group')).toHaveLength(3)

    await pick('List')
    expect(panel().querySelector('.max-group')).toBeNull()
    // one line per bead, in the lane's own order: the newest wait first
    expect(titles(panel(), '.max-line .line-title')).toEqual(['Pick the tiles', 'Plan the beds', 'Name the cat', 'Prune the roses'])
    const line = panel().querySelector('.max-line')!
    expect(line.querySelector('.line-home')?.textContent).toBe('Kitchen')
    expect(line.querySelector('.line-waited')?.textContent).toBe('1 day')

    await pick('Wall')
    expect(panel().querySelectorAll('.lane-card')).toHaveLength(4)
  })

  it('puts each bead under its own home, the home with most waiting first and no home last', async () => {
    await mount('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel'), 'the maximized lane')
    await pick('By home')
    const groups = [...panel().querySelectorAll<HTMLElement>('.max-group')]
    expect(groups.map((g) => g.querySelector('.group-name')?.textContent)).toEqual(['Garden', 'Kitchen', 'No home yet'])
    expect(groups.map((g) => g.querySelector('.group-count')?.textContent)).toEqual(['2', '1', '1'])
    expect(titles(groups[0]!, '.row-title')).toEqual(['Plan the beds', 'Prune the roses'])
    expect(titles(groups[1]!, '.row-title')).toEqual(['Pick the tiles'])
    expect(titles(groups[2]!, '.row-title')).toEqual(['Name the cat'])
    // the heading names the home, so the rows under it do not repeat it
    expect(groups[0]!.querySelector('.row-home')).toBeNull()
  })

  it('remembers the arrangement after the lane is left, in another lane and after a reload', async () => {
    await mount('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel'), 'the maximized lane')
    await pick('List')
    await go('#/')
    await until(() => !document.querySelector('.max-panel'), 'the board back')

    await go('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel'), 'the lane again')
    expect(choice('List').getAttribute('aria-checked')).toBe('true')
    expect(panel().querySelector('.max-list')).not.toBeNull()

    await go('#/?m=decide')
    await until(() => document.querySelector('.max-panel')?.getAttribute('data-max') === 'decide', 'the decide lane')
    expect(choice('List').getAttribute('aria-checked')).toBe('true')

    await act(async () => root?.unmount())
    host.remove()
    await mount('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel'), 'the lane after a reload')
    expect(choice('List').getAttribute('aria-checked')).toBe('true')
  })

  it('opens a bead from the list and marks it there', async () => {
    await mount('#/?m=talk')
    await until(() => !!document.querySelector('.max-panel'), 'the maximized lane')
    await pick('List')
    const line = [...panel().querySelectorAll<HTMLElement>('.max-line')].find((l) => l.textContent?.includes('Name the cat'))!
    await click(line)
    expect(window.location.hash).toContain('b=demo-k4')
    expect(window.location.hash).toContain('m=talk')
    await until(() => text('.reader-title').startsWith('Name the cat'), 'the bead in the reader')
    const marked = panel().querySelectorAll('.max-line[aria-current="true"]')
    expect(marked).toHaveLength(1)
    expect(marked[0]!.textContent).toContain('Name the cat')

    // the same bead is marked when the homes are shown
    await pick('By home')
    expect(titles(panel(), '.row.selected .row-title')).toEqual(['Name the cat'])
  })
})
