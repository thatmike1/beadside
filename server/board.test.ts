// what the board says waits on the human, built straight from an export: a snoozed bead waits on
// nobody whatever it carries, ready to try lists every check /api/tries lists, a closed or settled
// check or question is read-only, and a kit's shipped value is read the way kits write it. every
// bead here is made up
import { describe, expect, it } from 'vitest'
import type { Comment, Issue, IssueWithComments } from './bd'
import { askView, buildBoard, descSize, detailOf, shippedAt, shippedNote, tryView } from './board'
import { resolveConfig } from './config'
import { tryEntries } from './tries'

const NOW = new Date('2026-12-03T09:00:00Z')
const HUMAN = { id: 'human:sam', name: 'Sam' }

const config = resolveConfig({
  lanes: [{ label: 'garden' }],
  waiting: { labels: ['needs-human', 'talk-first'] },
  note: { addLabel: 'from-human', offerToClear: ['needs-human'] },
  thoughts: { label: 'idea' },
  capture: { labels: ['idea'] },
  asks: {},
  tryIt: {},
  quickJobs: { label: 'quick-job' },
})

const issue = (id: string, extra: Partial<Issue> = {}): Issue => ({
  id,
  title: `bead ${id}`,
  description: '',
  status: 'open',
  priority: 2,
  issue_type: 'task',
  labels: [],
  created_at: '2026-11-01T10:00:00Z',
  updated_at: '2026-11-20T10:00:00Z',
  comment_count: 0,
  dependency_count: 0,
  dependent_count: 0,
  ...extra,
})

const entry = (i: Issue, comments: Comment[] = []): IssueWithComments => ({ issue: i, comments })

const replyTo = (id: string): Comment[] => [
  { id: `${id}-1`, issue_id: id, author: 'human:sam', text: 'is it done?', created_at: '2026-11-28T09:00:00Z' },
  { id: `${id}-2`, issue_id: id, author: 'agent:claude', text: 'Done, have a look.', created_at: '2026-11-28T10:00:00Z' },
]

const KIT = { try: { title: 'Open the gate', kit: [], steps: [] } }
const ASK = { ask: { question: 'Blue or green?', options: [{ k: 'blue' }, { k: 'green' }] } }

/** one bead per wait kind, each in three states: awake, snoozed by status, snoozed by a date ahead */
function everyKind(prefix: string, snooze: Partial<Issue>): IssueWithComments[] {
  return [
    entry(issue(`${prefix}-decide`, { labels: ['needs-human'], ...snooze })),
    entry(issue(`${prefix}-ask`, { metadata: ASK, ...snooze })),
    entry(issue(`${prefix}-reply`, snooze), replyTo(`${prefix}-reply`)),
    entry(issue(`${prefix}-quick`, { labels: ['quick-job'], ...snooze })),
    entry(issue(`${prefix}-try`, { labels: ['try-it'], metadata: KIT, ...snooze })),
    entry(issue(`${prefix}-talk`, { labels: ['talk-first'], ...snooze })),
  ]
}

const build = (corpus: IssueWithComments[]) => buildBoard(corpus, config, HUMAN, null, {}, NOW)

describe('snoozed beads', () => {
  const corpus = [
    ...everyKind('awake', {}),
    ...everyKind('parked', { status: 'deferred' }),
    ...everyKind('dated', { defer_until: '2027-01-01T00:00:00Z' }),
    // a snooze whose date passed is awake again, even before bd reopens it
    ...everyKind('woken', { status: 'deferred', defer_until: '2026-12-01T00:00:00Z' }),
  ]
  const board = build(corpus)
  const wait = (id: string) => board.beads.find((b) => b.id === id)!.wait

  it('wait on nobody, in every kind, until their date passes', () => {
    for (const kind of ['decide', 'ask', 'reply', 'quick', 'try', 'talk']) {
      expect(wait(`awake-${kind}`)).toBe(kind)
      expect(wait(`parked-${kind}`)).toBeNull()
      expect(wait(`dated-${kind}`)).toBeNull()
      expect(wait(`woken-${kind}`)).toBe(kind)
    }
  })

  it('say they are snoozed, so the board can leave them out of ready to try', () => {
    const snoozed = board.beads.filter((b) => b.snoozed).map((b) => b.id.split('-')[0])
    expect(new Set(snoozed)).toEqual(new Set(['parked', 'dated']))
  })
})

describe('ready to try', () => {
  it('holds every open, awake try-it bead whatever else waits on it, the same set as /api/tries', () => {
    const corpus = [
      entry(issue('t-plain', { labels: ['try-it'], metadata: KIT })),
      entry(issue('t-reply', { labels: ['try-it'], metadata: KIT }), replyTo('t-reply')),
      entry(issue('t-call', { labels: ['try-it', 'needs-human'], metadata: KIT })),
      entry(issue('t-ask', { labels: ['try-it'], metadata: { ...KIT, ...ASK } })),
      entry(issue('t-quick', { labels: ['try-it', 'quick-job'], metadata: KIT })),
      entry(issue('t-snoozed', { labels: ['try-it'], status: 'deferred', metadata: KIT })),
      entry(issue('t-closed', { labels: ['try-it'], status: 'closed', metadata: KIT })),
      entry(issue('t-nokit', { labels: ['try-it'] })),
    ]
    const board = build(corpus)
    const ready = board.beads.filter((b) => b.readyToTry && !b.snoozed).map((b) => b.id).sort()
    expect(ready).toEqual(['t-ask', 't-call', 't-nokit', 't-plain', 't-quick', 't-reply'])
    expect(ready).toEqual(tryEntries(corpus, 'try-it', 'try', NOW).map((e) => e.id).sort())
    // the single wait still says what is strongest; ready to try does not depend on it
    expect(board.beads.find((b) => b.id === 't-reply')!.wait).toBe('reply')
  })

  it('dates a check by what its kit says it shipped, the commit after the date included', () => {
    const board = build([entry(issue('t-sha', { labels: ['try-it'], metadata: { try: { ...KIT.try, shipped: '2026-11-27 f6cf4dfad' } } }))])
    const bead = board.beads[0]!
    expect(bead.shipped).toBe(new Date(2026, 10, 27).toISOString())
    expect(bead.waitAt).toBe(bead.shipped)
    expect(bead.tryTitle).toBe('Open the gate')
  })
})

describe('since when a bead waits', () => {
  it('dates a wait by a moment no edit moves: a priority change and its undo leave it where it was', () => {
    const asked: Comment = { id: 'w-1', issue_id: 'w-talk', author: 'agent:claude', text: 'want to talk this through?', created_at: '2026-11-10T09:00:00Z' }
    const mine: Comment = { id: 'w-2', issue_id: 'w-talk', author: 'human:sam', text: 'tomorrow', created_at: '2026-11-15T09:00:00Z' }
    // updated_at is today: an edit, not a new wait
    const board = build([
      entry(issue('w-talk', { labels: ['talk-first'], updated_at: '2026-12-03T08:59:00Z' }), [asked, mine]),
      entry(issue('w-bare', { labels: ['talk-first'], updated_at: '2026-12-03T08:59:00Z' })),
      entry(issue('w-call', { labels: ['needs-human'], updated_at: '2026-12-03T08:59:00Z' })),
      entry(issue('w-quick', { labels: ['quick-job'], updated_at: '2026-12-03T08:59:00Z' })),
    ])
    const at = (id: string) => board.beads.find((b) => b.id === id)!
    expect(at('w-talk')).toMatchObject({ waitAt: '2026-11-10T09:00:00Z', waitFrom: 'asked' })
    // nothing says when it started to wait: the day it was filed, said as such
    for (const id of ['w-bare', 'w-call', 'w-quick']) expect(at(id)).toMatchObject({ waitAt: '2026-11-01T10:00:00Z', waitFrom: 'filed' })
  })

  it('dates a reply by the reply itself', () => {
    const board = build([entry(issue('w-reply'), replyTo('w-reply'))])
    expect(board.beads[0]).toMatchObject({ waitAt: '2026-11-28T10:00:00Z', waitFrom: 'answered' })
  })
})

describe('the check while a works verdict finishes', () => {
  it('stays on the card between the close and the label coming off, reading as works', () => {
    const pending = { try: { ...KIT.try, last: { result: 'cant', at: '2026-11-01T09:00:00Z' }, pending: { result: 'works', at: '2026-12-03T08:00:00Z' } } }
    const view = tryView(issue('k-9', { status: 'closed', labels: ['try-it'], metadata: pending }), 'try-it', 'try')
    expect(view).toMatchObject({ live: false, last: { result: 'works' } })
    // a first verdict: no earlier last to fall back on, the card used to drop out altogether
    const first = { try: { ...KIT.try, pending: { result: 'works', at: '2026-12-03T08:00:00Z' } } }
    expect(tryView(issue('k-11', { status: 'closed', labels: ['try-it'], metadata: first }), 'try-it', 'try')).toMatchObject({ last: { result: 'works' } })
    // with no pending marker and no last verdict, a closed bead still shows no card
    expect(tryView(issue('k-10', { status: 'closed', labels: ['try-it'], metadata: KIT }), 'try-it', 'try')).toBeNull()
  })
})

describe('shippedAt and shippedNote', () => {
  it('read a date, a date and a time, and either followed by a commit', () => {
    expect(shippedAt('2026-11-27')).toBe(new Date(2026, 10, 27).toISOString())
    expect(shippedAt('2026-11-27 f6cf4dfad')).toBe(new Date(2026, 10, 27).toISOString())
    expect(shippedAt('2026-11-27T10:30:00Z')).toBe('2026-11-27T10:30:00.000Z')
    expect(shippedAt('2026-11-27T10:30:00Z 1f78683')).toBe('2026-11-27T10:30:00.000Z')
    expect(shippedAt('2026-11-27 10:30 1f78683')).toBe(new Date(2026, 10, 27, 10, 30).toISOString())
    expect(shippedNote('2026-11-27 f6cf4dfad')).toBe('f6cf4dfad')
    expect(shippedNote('2026-11-27 10:30 1f78683')).toBe('1f78683')
    expect(shippedNote('2026-11-27')).toBeNull()
  })

  it('give nothing for a value with no date in front', () => {
    for (const bad of ['', 'yesterday', 'f6cf4dfad', '2026-13-45', '20261127']) expect(shippedAt(bad)).toBeNull()
    expect(shippedNote('f6cf4dfad')).toBeNull()
  })
})

describe('the check and the question in the reader', () => {
  const RICH = {
    try: {
      title: 'Scan the code',
      why: 'proves the phone flow',
      verified: 'the build ran green',
      shipped: '2026-11-29 abc1234',
      kit: [
        { type: 'qr', label: 'phone link', text: 'https://example.com/x' },
        { type: 'image', src: '/srv/shots/a.png', alt: 'local shot' },
        { type: 'image', src: 'https://example.com/b.png', alt: 'web shot' },
        { type: 'copy', label: 'code', text: 'X-1' },
        { type: 'path', label: 'log', path: '/var/log/x.log' },
      ],
      last: { result: 'cant', at: '2026-12-01T10:00:00Z', note: 'no phone on me' },
    },
  }

  it('offers the verdicts only on an open bead that carries the label, with everything the kit holds', () => {
    const view = tryView(issue('k-1', { labels: ['try-it'], metadata: RICH }), 'try-it', 'try')!
    expect(view).toMatchObject({ live: true, why: 'proves the phone flow', verified: 'the build ran green', commit: 'abc1234' })
    expect(view.last).toEqual({ result: 'cant', at: '2026-12-01T10:00:00Z', note: 'no phone on me' })
    expect(view.kit.map((k) => [k.type, k.href])).toEqual([
      ['qr', null],
      ['image', '/api/tries/k-1/image/0'],
      ['image', 'https://example.com/b.png'],
      ['copy', null],
      ['path', null],
    ])
  })

  it('shows a settled check read-only, and none at all when it never got a verdict', () => {
    expect(tryView(issue('k-2', { status: 'closed', labels: ['try-it'], metadata: RICH }), 'try-it', 'try')).toMatchObject({ live: false })
    expect(tryView(issue('k-3', { labels: [], metadata: RICH }), 'try-it', 'try')).toMatchObject({ live: false })
    expect(tryView(issue('k-4', { status: 'closed', labels: ['try-it'], metadata: KIT }), 'try-it', 'try')).toBeNull()
    // a closed check's local picture is not served any more
    expect(tryView(issue('k-2', { status: 'closed', metadata: RICH }), 'try-it', 'try')!.kit[1]!.href).toBeNull()
  })

  it('offers an answer only while the question is open on an open bead', () => {
    expect(askView(issue('q-1', { metadata: ASK }), 'ask')).toMatchObject({ live: true, closed: false, answered: null })
    expect(askView(issue('q-2', { status: 'closed', metadata: ASK }), 'ask')).toMatchObject({ live: false, closed: true })
    const answered = { ask: { ...ASK.ask, answered: { at: '2026-12-02T10:00:00Z', by: 'human:sam', text: 'green' } } }
    expect(askView(issue('q-3', { metadata: answered }), 'ask')).toMatchObject({ live: false, answered: { text: 'green' } })
  })

  it('carries both into the detail', () => {
    const model = build([entry(issue('d-1', { status: 'closed', labels: ['try-it'], metadata: { ...RICH, ...ASK } }))])
    const detail = detailOf(model, 'd-1', config, HUMAN)!
    expect(detail.tryKit?.live).toBe(false)
    expect(detail.ask?.live).toBe(false)
  })
})

describe('what the reader draws before the detail arrives', () => {
  it('sizes the description in characters and blocks', () => {
    expect(descSize('')).toEqual({ chars: 0, blocks: 0 })
    expect(descSize(null)).toEqual({ chars: 0, blocks: 0 })
    expect(descSize('one line')).toEqual({ chars: 8, blocks: 1 })
    expect(descSize('para one\n\n- a\n- b\n\npara two')).toEqual({ chars: 27, blocks: 4 })
  })

  it('carries the open ask and the check to try, as the detail reads them, and nothing for a plain bead', () => {
    const board = build([
      entry(issue('r-ask', { metadata: ASK, labels: ['needs-human'] })),
      entry(issue('r-try', { labels: ['try-it'], metadata: KIT })),
      entry(issue('r-plain', { description: 'just words' })),
    ])
    const of = (id: string) => board.beads.find((b) => b.id === id)!
    const ask = detailOf(board, 'r-ask', config, HUMAN)!
    const check = detailOf(board, 'r-try', config, HUMAN)!
    expect(of('r-ask').cards).toEqual({ tryKit: null, ask: ask.ask, clearable: ask.clearable })
    expect(of('r-ask').cards?.clearable).toEqual(['needs-human'])
    expect(of('r-try').cards).toEqual({ tryKit: check.tryKit, ask: null, clearable: check.clearable })
    expect(of('r-plain').cards).toBeNull()
    expect(of('r-plain').descSize).toEqual({ chars: 10, blocks: 1 })
  })
})
