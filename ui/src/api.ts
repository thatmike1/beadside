// the prototype's api: types mirror server/wall.ts, fetchers are plain json gets and posts

export type Status = 'open' | 'in_progress' | 'blocked' | 'deferred' | 'pinned' | 'closed'
export type YoursKind = 'reply' | 'decide' | 'due' | 'try' | 'quick' | 'talk' | 'thought'

export interface Author {
  kind: 'human' | 'agent' | 'unknown'
  name: string
  self: boolean
}

export interface Word {
  text: string
  more: boolean
  by: Author | null
  at: string
  source: 'comment' | 'description' | 'title'
}

export interface Lane {
  label: string
  glyph: string
  color: string
}

export interface Home {
  id: string
  title: string
}

export interface Picture {
  src: string
  ref: string
  from: string
  at: string
}

export interface Dispatch {
  id: string
  short: string
  title: string
  status: Status
  type: string
  priority: number
  labels: string[]
  lane: Lane | null
  home: Home | null
  created_at: string
  updated_at: string
  closed_at: string | null
  close_reason: string | null
  due_at: string | null
  word: Word
  yours: { kind: YoursKind; since: string } | null
  reply: { at: string; name: string } | null
  noteWaiting: boolean
  picture: Picture | null
  pictures: number
  missingPictures: number
  comments: number
  children: number
}

export interface WallData {
  generated: string
  human: { id: string; name: string }
  readOnly: boolean
  total: { all: number; open: number }
  lanes: (Lane & { note: string })[]
  homes: (Home & { lane: Lane | null })[]
  beads: Dispatch[]
}

export interface CommentView {
  id: string
  text: string
  at: string
  by: Author
}

export interface LinkView {
  type: string
  outgoing: boolean
  id: string
  title: string
  status: Status | null
}

export interface TryKit {
  app?: string
  expect?: string
  minutes?: number
  steps?: { id: string; title: string; note?: string }[]
  last?: { at: string; result: string; note: string | null }
}

export interface Detail {
  dispatch: Dispatch
  description: string
  notes: string
  acceptance: string
  comments: CommentView[]
  pictures: Picture[]
  missing: string[]
  children: Dispatch[]
  links: LinkView[]
  tryKit: TryKit | null
  quickKit: unknown
}

export interface SearchData {
  query: string
  terms: string[]
  total: number
  hits: { dispatch: Dispatch; field: string; excerpt: string }[]
}

export interface PictureEntry {
  picture: Picture
  id: string
  short: string
  title: string
  status: Status
  home: Home | null
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error((await res.json().catch(() => ({ error: res.statusText }))).error ?? res.statusText)
  return res.json() as Promise<T>
}

export const fetchWall = () => get<WallData>('/api/wall')
export const fetchBead = (id: string) => get<Detail>(`/api/bead/${encodeURIComponent(id)}`)
export const fetchSearch = (q: string) => get<SearchData>(`/api/search?q=${encodeURIComponent(q)}`)
export const fetchPictures = () => get<{ pictures: PictureEntry[] }>('/api/pictures')

export interface WriteResult {
  saved: boolean
  message: string
}

/** every write in the prototype ends here; the server refuses it before bd runs */
export async function write(path: string, body: Record<string, unknown> = {}): Promise<WriteResult> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = (await res.json().catch(() => ({}))) as { saved?: boolean; error?: string; refused?: string }
  if (json.saved) return { saved: true, message: 'saved' }
  return { saved: false, message: json.refused ? `${json.error} — refused: bd ${json.refused}` : (json.error ?? 'not saved') }
}

/** a picture url at a thumbnail width the server makes: 240, 480 or 960 */
export const thumb = (src: string, width: 240 | 480 | 960) => `${src}&w=${width}`
