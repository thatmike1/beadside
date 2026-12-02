// what the prototype server answers. the shapes mirror server/wall.ts; the page never talks to bd.
export type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'

export interface State {
  text: string
  at: string
  by: string
  kind: 'human' | 'agent' | 'unknown'
  source: 'comment' | 'closed' | 'description' | 'none'
}

export interface Ask {
  question: string
  lean: string | null
  options: { k: string; sub: string }[]
  why: string | null
}

export interface Card {
  id: string
  short: string
  title: string
  status: Status
  type: string
  lane: string | null
  home: string | null
  flags: string[]
  state: State
  moved: string
  comments: number
  thumb: string | null
  pictures: number
  due: string | null
  deferUntil: string | null
  reply: { at: string; by: string } | null
  tryApp: string | null
  tryExpect: string | null
  shape: string | null
  ask: Ask | null
}

export interface Home {
  id: string
  title: string
  lane: string | null
  open: number
  moving: number
  closed: number
  moved: string
  faces: { path: string; bead: string }[]
}

export interface Wall {
  generatedAt: string
  repo: string
  human: string
  lanes: { label: string; note: string; color: string }[]
  cards: Card[]
  homes: Home[]
  pictures: { path: string; name: string; at: string; bead: string; title: string }[]
  counts: { open: number; closed: number; total: number }
}

export interface Picture {
  path: string
  ref: string
  name: string
  from: 'description' | 'notes' | 'comment' | 'linked' | 'kit'
  commentId?: string
  at: string
  via?: string
}

export interface DetailComment {
  id: string
  by: string
  kind: 'human' | 'agent' | 'unknown'
  self: boolean
  at: string
  headline: string
  rest: string
  pictures: string[]
}

export interface Detail {
  card: Card
  description: string
  notes: string | null
  acceptance: string | null
  design: string | null
  labels: string[]
  priority: number
  assignee: string | null
  created: string
  updated: string
  closed: string | null
  closeReason: string | null
  homeTitle: string | null
  comments: DetailComment[]
  pictures: Picture[]
  missing: { ref: string; why: 'gone' | 'outside' }[]
  links: { kind: string; card: Card }[]
  children: Card[]
  tryKit: Record<string, unknown> | null
}

export type Scope = 'all' | 'open' | 'closed'

export interface Hit {
  card: Card
  home: string | null
  field: 'id' | 'title' | 'description' | 'notes' | 'comment'
  excerpt: string
  commentBy: string | null
  commentAt: string | null
}

export interface SearchResult {
  query: string
  scope: Scope
  terms: string[]
  total: number
  hits: Hit[]
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, signal ? { signal } : {})
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `the board answered ${response.status}`)
  }
  return (await response.json()) as T
}

export const fetchWall = (signal?: AbortSignal) => get<Wall>('/api/wall', signal)
export const fetchDetail = (id: string, signal?: AbortSignal) => get<Detail>(`/api/bead/${encodeURIComponent(id)}`, signal)
export const fetchSearch = (query: string, scope: Scope, signal?: AbortSignal) =>
  get<SearchResult>(`/api/search?q=${encodeURIComponent(query)}&scope=${scope}`, signal)

/** a picture the server already resolved; `width` asks for a small copy */
export function img(path: string, width?: number): string {
  return `/img?p=${encodeURIComponent(path)}${width ? `&w=${width}` : ''}`
}

/**
 * sends a write. the prototype server refuses every one, so this resolves to the refusal's
 * words ("prototype: not saved") for the page to show; nothing reaches bd.
 */
export async function write(path: string, body: Record<string, unknown> = {}): Promise<{ saved: boolean; message: string }> {
  try {
    const response = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const answer = (await response.json().catch(() => null)) as { saved?: boolean; error?: string } | null
    if (response.ok && answer?.saved) return { saved: true, message: 'saved' }
    return { saved: false, message: answer?.error ?? `the board answered ${response.status}` }
  } catch {
    return { saved: false, message: 'the board did not answer' }
  }
}
