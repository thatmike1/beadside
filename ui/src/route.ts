// a hash router: #/<view>[/<arg>][?b=<open bead>&q=<search>]. the back button walks it
import { useCallback, useEffect, useState } from 'react'

export type View = 'front' | 'home' | 'pictures' | 'thoughts' | 'done' | 'try' | 'loose'

export interface Route {
  view: View
  /** the home's bead id for view home */
  arg: string | null
  /** the bead open in the reader */
  bead: string | null
  /** the search query; search replaces the view while it has words */
  q: string
}

const VIEWS: View[] = ['front', 'home', 'pictures', 'thoughts', 'done', 'try', 'loose']

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '')
  const [path = '', query = ''] = raw.split('?')
  const [view = 'front', arg] = path.split('/').map(decodeURIComponent)
  const params = new URLSearchParams(query)
  return {
    view: (VIEWS as string[]).includes(view) ? (view as View) : 'front',
    arg: arg || null,
    bead: params.get('b'),
    q: params.get('q') ?? '',
  }
}

export function formatHash(route: Route): string {
  const path = route.view === 'front' ? '' : route.arg ? `${route.view}/${encodeURIComponent(route.arg)}` : route.view
  const params = new URLSearchParams()
  if (route.q) params.set('q', route.q)
  if (route.bead) params.set('b', route.bead)
  const query = params.toString()
  return `#/${path}${query ? `?${query}` : ''}`
}

export function useRoute(): [Route, (next: Partial<Route>, options?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const go = useCallback((next: Partial<Route>, options?: { replace?: boolean }) => {
    const target = formatHash({ ...parseHash(window.location.hash), ...next })
    if (target === window.location.hash) return
    if (options?.replace) window.history.replaceState(null, '', target)
    else window.history.pushState(null, '', target)
    setRoute(parseHash(target))
  }, [])
  return [route, go]
}
