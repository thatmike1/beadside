// hash routes: `#/page/arg`, with `?b=<id>` when a bead's sheet is open over the page

import { useEffect, useState } from 'react'

export type Page =
  | { name: 'wall' }
  | { name: 'homes' }
  | { name: 'home'; id: string }
  | { name: 'pictures' }
  | { name: 'shelf'; kind: string }
  | { name: 'search'; q: string }

export interface Route {
  page: Page
  bead: string | null
}

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '')
  const [path = '', query = ''] = raw.split('?')
  const bead = new URLSearchParams(query).get('b')
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent)
  let page: Page = { name: 'wall' }
  if (parts[0] === 'homes') page = { name: 'homes' }
  else if (parts[0] === 'home' && parts[1]) page = { name: 'home', id: parts[1] }
  else if (parts[0] === 'pictures') page = { name: 'pictures' }
  else if (parts[0] === 'shelf' && parts[1]) page = { name: 'shelf', kind: parts[1] }
  else if (parts[0] === 'search') page = { name: 'search', q: parts.slice(1).join('/') }
  return { page, bead }
}

export function pageHash(page: Page): string {
  switch (page.name) {
    case 'wall':
      return '#/'
    case 'homes':
      return '#/homes'
    case 'home':
      return `#/home/${encodeURIComponent(page.id)}`
    case 'pictures':
      return '#/pictures'
    case 'shelf':
      return `#/shelf/${page.kind}`
    case 'search':
      return `#/search/${encodeURIComponent(page.q)}`
  }
}

/** the current page with a bead's sheet open over it */
export function beadHref(id: string): string {
  const { page } = parseHash(window.location.hash)
  return `${pageHash(page)}?b=${encodeURIComponent(id)}`
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash))
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash))
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export function go(hash: string, replace = false) {
  if (replace) window.history.replaceState(null, '', hash)
  else window.history.pushState(null, '', hash)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
}
