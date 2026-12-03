// the board's http client: reads as react-query hooks, and one typed function per write, each
// with the per-launch session token. the routes are in docs/api.md. writes that refresh the
// board, toast and offer undo are in writes.ts; call those from views, these only from there

import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { BeadDetail, BoardPayload, SearchHitView, SearchPayload, Status } from './board-types'
import { overlayBoard, overlayDetail } from './overlays'
import { POLL_MS, useLive } from './live'
import { keys, queryClient } from './query'

export type { Status }

/** a bd issue as the write routes answer it; the board reads summaries instead */
export interface Issue {
  id: string
  title: string
  status: Status
  priority: number
  labels: string[]
  due_at?: string | null
  defer_until?: string | null
  closed_at?: string | null
  metadata?: Record<string, unknown>
  [extra: string]: unknown
}

export interface SessionInfo {
  token: string
  repo: { name: string; path: string }
  agentsview: string | null
  /** the stored author id the board writes comments as */
  me: string
  human: { id: string; name: string }
  /** true when the server refuses every write (`--read-only`) */
  readOnly: boolean
  /** the name this board's kv keys carry */
  device: string
  config: {
    note: { addLabel: string | null; offerToClear: string[] }
    capture: { labels: string[] }
    asks: { key: string; title: string } | null
    tryIt: { label: string; key: string; title: string } | null
    thoughts: { label: string } | null
    [extra: string]: unknown
  }
}

export type Verdict = 'works' | 'broken' | 'cant'

/** what a verdict recorded as `try.last` */
export interface VerdictMark {
  result: Verdict
  at: string
  note: string | null
}

/** the stale beads picked for one day */
export interface StalePicks {
  day: string
  ids: string[]
}

/** what the inbox remembers across devices, from bd's key-value store */
export interface InboxState {
  device: string
  /** per bead, the newest agent reply any device opened it at */
  seen: Record<string, string>
  /** the day's picks from the device that drew first, null when none has */
  picks: StalePicks | null
}

/** a failed call: the server's message, and whether it was the read-only refusal */
export class ApiError extends Error {
  readonly status: number
  readonly readOnly: boolean
  constructor(message: string, status: number, readOnly: boolean) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.readOnly = readOnly
  }
}

/** json fetch that turns `{ error }` bodies into an ApiError */
async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, init)
  } catch {
    throw new ApiError('the board server did not answer', 0, false)
  }
  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      throw new ApiError(`${path}: the answer was not json`, response.status, false)
    }
  }
  if (!response.ok) {
    const record = body && typeof body === 'object' ? (body as { error?: unknown; readOnly?: unknown }) : {}
    const message = typeof record.error === 'string' ? record.error : `${response.status} ${response.statusText}`
    throw new ApiError(message, response.status, record.readOnly === true)
  }
  return body as T
}

// ---- session and token

let token: string | null = null

/** the session: the write token, who the board writes as, whether it is read-only */
export async function getSession(): Promise<SessionInfo> {
  const info = await call<SessionInfo>('/api/session')
  token = info.token
  return info
}

export function useSession() {
  return useQuery({ queryKey: keys.session, queryFn: getSession, staleTime: Infinity })
}

/** a write with the token; a restarted server hands out a new one, so a token refusal refetches it once */
async function withToken<T>(send: (token: string) => Promise<T>): Promise<T> {
  const first = token ?? (await getSession()).token
  try {
    return await send(first)
  } catch (error) {
    if (!(error instanceof ApiError) || !/x-bd-token/.test(error.message)) throw error
    token = null
    return send((await getSession()).token)
  }
}

function post<T>(path: string, body: unknown): Promise<T> {
  return withToken((t) =>
    call<T>(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bd-token': t },
      body: JSON.stringify(body),
    }),
  )
}

function del<T>(path: string): Promise<T> {
  return withToken((t) => call<T>(path, { method: 'DELETE', headers: { 'x-bd-token': t } }))
}

const bead = (id: string) => `/api/issues/${encodeURIComponent(id)}`

// ---- reads

/** the whole board; polls only while the live stream is down */
export function useBoard() {
  const live = useLive()
  return useQuery({
    queryKey: keys.board,
    // a write still on its way keeps its change over a read that started before it answered
    queryFn: async () => overlayBoard(await call<BoardPayload>('/api/board')),
    refetchInterval: live ? false : POLL_MS,
  })
}

export async function getDetail(id: string): Promise<BeadDetail> {
  return overlayDetail(await call<BeadDetail>(`/api/beads/${encodeURIComponent(id)}`))
}

/** reads a bead's detail ahead, so it is there when it is shown */
export function prefetchDetail(id: string): Promise<void> {
  return queryClient.prefetchQuery({ queryKey: keys.bead(id), queryFn: () => getDetail(id) })
}

export function useDetail(id: string | null) {
  return useQuery({
    queryKey: keys.bead(id ?? ''),
    queryFn: () => getDetail(id!),
    enabled: !!id,
  })
}

interface SearchResultWire {
  query: string
  terms: string[]
  total: number
  hits: {
    id: string
    title: string
    status: Status
    field: SearchHitView['field']
    fields: SearchHitView['field'][]
    excerpt: string
    comment: { created_at: string; by: { name: string; self: boolean } } | null
    score: number
  }[]
}

/** ranked search over ids, titles, descriptions, notes and comments; the same ranking as `beadside search` */
export async function search(query: string, signal?: AbortSignal): Promise<SearchPayload> {
  const params = new URLSearchParams({ q: query, scope: 'all', limit: '120' })
  const result = await call<SearchResultWire>(`/api/search?${params.toString()}`, signal ? { signal } : undefined)
  return {
    query: result.query,
    terms: result.terms,
    total: result.total,
    hits: result.hits.map((hit) => ({
      id: hit.id,
      title: hit.title,
      status: hit.status,
      field: hit.field,
      fields: hit.fields,
      excerpt: hit.excerpt,
      comment: hit.comment ? { name: hit.comment.by.self ? 'you' : hit.comment.by.name, at: hit.comment.created_at } : null,
      score: hit.score,
    })),
  }
}

export function useSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: [...keys.search, q],
    queryFn: ({ signal }) => search(q, signal),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
}

/** seen markers and the day's stale picks, shared by every board on this beads database */
export function getInboxState(day: string): Promise<InboxState> {
  return call<InboxState>(`/api/inbox-state?day=${encodeURIComponent(day)}`)
}

export const pictureUrl = (key: string, size?: 240 | 480 | 960) => `/api/pictures/${key}${size ? `?w=${size}` : ''}`

// ---- writes, one per route

/** a note from the human: the comment, the note flag on, and with `clear` the waiting labels off */
export function postComment(id: string, text: string, clear?: boolean): Promise<unknown> {
  return post(`${bead(id)}/comment`, clear === undefined ? { text } : { text, clear })
}

/** answers the stored question: the same note, then the question stamped answered. `clear` false keeps the waiting labels */
export function answerAsk(id: string, text: string, clear?: boolean): Promise<unknown> {
  return post(`${bead(id)}/ask/answer`, clear === undefined ? { text } : { text, clear })
}

/**
 * works closes the bead; broken hands it back to agents; cant keeps it ready to try. broken and
 * cant need a note. the whole answer comes back: the mark, and the bead's fresh detail with why it
 * waits now (`waits`) and its thread (`views`), which the writes lay over the screen at once
 */
export function sendVerdict(id: string, verdict: Verdict, note?: string): Promise<{ verdict: VerdictMark; [fresh: string]: unknown }> {
  return post(`${bead(id)}/try/verdict`, note ? { verdict, note } : { verdict })
}

/** close (with a reason), defer (until a date bd reads: +4w, next monday), reopen, or any status */
/** `assignee` puts a holder back after the move (an undo of a close that dropped the claim); null or '' takes it off */
export function setStatus(id: string, status: Status, extra?: { reason?: string; until?: string; assignee?: string | null }): Promise<{ issue: Issue }> {
  return post(`${bead(id)}/status`, { status, ...extra })
}

/** 0 is highest */
export function setPriority(id: string, priority: number): Promise<{ issue: Issue }> {
  return post(`${bead(id)}/priority`, { priority })
}

/** adds and removes labels in one call */
export function editLabels(id: string, change: { add?: string[]; remove?: string[] }): Promise<{ issue: Issue }> {
  return post(`${bead(id)}/labels`, change)
}

/** keeps a stale bead as it is: stamps `kept_at`, which moves it off the stale list */
export function keepIssue(id: string): Promise<{ issue: Issue }> {
  return post(`${bead(id)}/keep`, {})
}

/** re-dates a due bead; bd reads +1w, next monday, a date or an ISO timestamp */
/** `null` takes the date off */
export function setDue(id: string, due: string | null): Promise<{ issue: Issue }> {
  return post(`${bead(id)}/due`, { due })
}

/** quick capture; the labels default to the config's capture labels */
export function createIssue(title: string, labels?: string[]): Promise<{ issue: Issue }> {
  return post('/api/issues', labels && labels.length ? { title, labels } : { title })
}

/** removes a bead this server session filed; the server refuses any other id */
export function deleteIssue(id: string): Promise<{ deleted: string }> {
  return del(bead(id))
}

/** marks the bead's agent reply seen at `at`, the reply's own time */
export function markSeen(id: string, at: string): Promise<{ id: string; at: string }> {
  return post(`${bead(id)}/seen`, { at })
}

/** stores a day's stale picks; the answer holds the picks that stand, another device's when it drew first */
export function setStalePicks(picks: StalePicks): Promise<InboxState> {
  return post('/api/stale-picks', picks)
}
