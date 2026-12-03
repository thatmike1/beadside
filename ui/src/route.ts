// a hash router: #/<view>[/<arg>][?m=<maximized part>&b=<open bead>&q=<search>]. the back button walks it
import { useCallback, useEffect, useState } from 'react'

export type View = 'front' | 'home' | 'pictures' | 'thoughts' | 'done' | 'try' | 'loose'

/** a part of the front page that can take the screen: one of the three lanes, or the side column */
export type Maxed = 'decide' | 'reply' | 'talk' | 'side'
const MAXED: Maxed[] = ['decide', 'reply', 'talk', 'side']

export interface Route {
  view: View
  /** the home's bead id for view home */
  arg: string | null
  /** the bead open in the reader */
  bead: string | null
  /** the search query; search replaces the view while it has words */
  q: string
  /** the lane or column that takes the screen, front page only */
  max: Maxed | null
  /**
   * a bead named the way master's board names it, `#<short id>` or `#<full id>`, as links in old
   * notes and chats carry it. the app reads it against the backlog and replaces it with `b`
   */
  legacy: string | null
}

const VIEWS: View[] = ['front', 'home', 'pictures', 'thoughts', 'done', 'try', 'loose']

/** the bead an old-style hash names (`#76w7`, `#repo-76w7`), still unread against the backlog */
export function legacyBead(hash: string): string | null {
  if (!hash.startsWith('#') || hash.startsWith('#/') || hash.length < 2) return null
  let wanted: string
  try {
    wanted = decodeURIComponent(hash.slice(1)).trim()
  } catch {
    return null
  }
  // an id: letters, digits, dashes and dots, nothing a route would carry
  return /^[\w.-]+$/.test(wanted) ? wanted : null
}

/**
 * the bead an old-style link means, as master read it: the full id when one matches, else the id
 * whose short form (without `<repo>-`) matches. an id that is not on the board (a closed bead it
 * no longer lists) is read as the full id when it carries a dash, else as `<repo>-<short>`
 */
export function resolveLegacy(wanted: string, ids: readonly string[], repo: string): string {
  if (ids.includes(wanted)) return wanted
  const prefix = `${repo}-`
  const short = ids.find((id) => id.startsWith(prefix) && id.slice(prefix.length) === wanted)
  if (short) return short
  // a short id carries no dash, so one with a dash is a full id, this repo's or another's
  if (wanted.includes('-')) return wanted
  return repo ? `${prefix}${wanted}` : wanted
}

export function parseHash(hash: string): Route {
  const legacy = legacyBead(hash)
  if (legacy) return { view: 'front', arg: null, bead: null, q: '', max: null, legacy }
  const raw = hash.replace(/^#\/?/, '')
  const [path = '', query = ''] = raw.split('?')
  const [view = 'front', arg] = path.split('/').map(decodeURIComponent)
  const params = new URLSearchParams(query)
  return {
    view: (VIEWS as string[]).includes(view) ? (view as View) : 'front',
    arg: arg || null,
    bead: params.get('b'),
    q: params.get('q') ?? '',
    max: (MAXED as string[]).includes(params.get('m') ?? '') ? (params.get('m') as Maxed) : null,
    legacy: null,
  }
}

export function formatHash(route: Route): string {
  const path = route.view === 'front' ? '' : route.arg ? `${route.view}/${encodeURIComponent(route.arg)}` : route.view
  const params = new URLSearchParams()
  if (route.max && route.view === 'front') params.set('m', route.max)
  if (route.q) params.set('q', route.q)
  if (route.bead) params.set('b', route.bead)
  const query = params.toString()
  return `#/${path}${query ? `?${query}` : ''}`
}

export interface GoOptions {
  replace?: boolean
  /** stored with the history entry, read back from history.state */
  state?: unknown
}

export function useRoute(): [Route, (next: Partial<Route>, options?: GoOptions) => void] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((next: Partial<Route>, options?: GoOptions) => {
    const target = formatHash({ ...parseHash(window.location.hash), ...next, legacy: null })
    if (target === window.location.hash) return
    const state = options?.state ?? null
    if (options?.replace) window.history.replaceState(state, '', target)
    else window.history.pushState(state, '', target)
    setRoute(parseHash(target))
  }, [])
  return [route, go]
}
