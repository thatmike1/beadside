// the server's shapes and the few calls the prototype makes. reads come from /api/wall and
// /api/bead; the writes go to the real routes, where the read-only client refuses them

export type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'
export type Flag = 'answer' | 'talk' | 'try'

export interface Author {
  kind: 'human' | 'agent' | 'unknown'
  name: string
  self: boolean
}

export interface Latest {
  headline: string
  at: string
  by: Author
}

export interface WallBead {
  id: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  lane: string | null
  home: string | null
  flag: Flag | null
  thought: boolean
  reply: { at: string; name: string } | null
  latest: Latest | null
  lead: string
  comments: number
  created_at: string
  updated_at: string
  closed_at: string | null
  pic: string | null
  pics: number
}

export interface Wall {
  beads: WallBead[]
  seen: Record<string, string>
  fetchedAt: string
}

export interface Picture {
  path: string
  name: string
  via: 'bead' | 'file' | 'folder'
  link: string | null
  source: { kind: 'description' | 'notes' | 'comment' | 'check'; at?: string }
}

export interface BeadComment {
  id: string
  text: string
  created_at: string
  by: Author
  headline: string
  more: boolean
}

export interface BeadLink {
  id: string
  title: string
  status: Status
  relation: string
}

export type KitItem =
  | { type: 'spec'; label: string; value: string }
  | { type: 'copy'; label: string; text: string }
  | { type: 'link'; label: string; href: string }
  | { type: 'path'; label: string; path: string; href: string | null }
  | { type: 'qr'; label: string; text: string }
  | { type: 'image'; src: string; alt: string }

export interface TryKit {
  title: string
  app: string | null
  where: string | null
  why: string | null
  verified: string | null
  expect: string | null
  shipped: string | null
  minutes: number | null
  kit: KitItem[]
  steps: { id: string; title: string; note: string | null }[]
  last: { result: 'works' | 'broken' | 'cant'; at: string; note: string | null } | null
}

export interface BeadDetail {
  id: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  description: string
  notes: string
  close_reason: string
  created_at: string
  updated_at: string
  closed_at: string | null
  defer_until: string | null
  due_at: string | null
  comments: BeadComment[]
  pictures: Picture[]
  links: BeadLink[]
  try: TryKit | null
}

export interface LaneConfig {
  label: string
  note: string | null
  glyph: string
  color: string
}

export interface Session {
  token: string
  repo: { name: string; path: string }
  config: { lanes: LaneConfig[]; human: { id: string; name: string } | null }
}

export type SearchScope = 'all' | 'open' | 'closed'

export interface SearchHit {
  id: string
  title: string
  status: Status
  field: 'id' | 'title' | 'description' | 'notes' | 'comment'
  excerpt: string
  comment: { by: Author; created_at: string } | null
}

export interface SearchResult {
  query: string
  terms: string[]
  total: number
  hits: SearchHit[]
}

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${response.status} from ${url}`)
  }
  return (await response.json()) as T
}

export const getSession = () => read<Session>('/api/session')
export const getWall = () => read<Wall>('/api/wall')
export const getBead = (id: string) => read<BeadDetail>(`/api/bead/${encodeURIComponent(id)}`)
export const search = (query: string, scope: SearchScope) =>
  read<SearchResult>(`/api/search?q=${encodeURIComponent(query)}&scope=${scope}&limit=80`)

/** the url of a picture the server agreed to list */
export const picUrl = (path: string) => `/api/pic?p=${encodeURIComponent(path)}`

/**
 * sends a write to the board's real route and returns what the server said. in the prototype the
 * answer is always the refusal, which is the point: the button is wired, bd is never reached
 */
export async function write(token: string, path: string, body: Record<string, unknown>): Promise<string> {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-bd-token': token },
      body: JSON.stringify(body),
    })
    const answer = (await response.json().catch(() => null)) as { error?: string } | null
    if (response.ok) return 'Saved.'
    return answer?.error ?? `The server answered ${response.status}.`
  } catch {
    return 'The server did not answer.'
  }
}
