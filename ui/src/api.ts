// reads from the prototype server, and the writes that come back "prototype: not saved"
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { BeadDetail, BoardPayload, SearchPayload } from './board-types'

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${url} answered ${response.status}`)
  }
  return (await response.json()) as T
}

export function useBoard() {
  return useQuery({
    queryKey: ['board'],
    queryFn: () => getJson<BoardPayload>('/api/board'),
    refetchInterval: 30_000,
  })
}

export function useDetail(id: string | null) {
  return useQuery({
    queryKey: ['bead', id],
    queryFn: () => getJson<BeadDetail>(`/api/beads/${encodeURIComponent(id!)}`),
    enabled: !!id,
  })
}

export function useSearch(query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: ['search', q],
    queryFn: () => getJson<SearchPayload>(`/api/search?q=${encodeURIComponent(q)}`),
    enabled: q.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  })
}

/** what a write answered: in the prototype always the refusal */
export interface WriteResult {
  saved: boolean
  message: string
}

export async function write(url: string, body: unknown): Promise<WriteResult> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    })
    const payload = (await response.json().catch(() => ({}))) as { error?: string; prototype?: boolean }
    if (response.ok) return { saved: true, message: 'Saved' }
    return { saved: false, message: payload.prototype ? 'Prototype: not saved. The board is read-only.' : (payload.error ?? 'Not saved') }
  } catch {
    return { saved: false, message: 'Not saved: the board server did not answer' }
  }
}

export const pictureUrl = (key: string, size?: 240 | 480 | 960) => `/api/pictures/${key}${size ? `?w=${size}` : ''}`
