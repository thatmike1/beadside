// full-screen picture viewer: arrows step, escape closes, a click outside closes
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { pictureUrl } from '../api'
import type { PictureRef } from '../board-types'
import { ago } from '../format'
import { useLayer } from '../layers'

interface Shown {
  pictures: PictureRef[]
  index: number
  title: string | null
  beadId: string | null
}

interface LightboxApi {
  show: (pictures: PictureRef[], index: number, title?: string | null, beadId?: string | null) => void
}

const Ctx = createContext<LightboxApi>({ show: () => {} })

export const useLightbox = () => useContext(Ctx)

export function LightboxProvider({ children, onOpenBead }: { children: ReactNode; onOpenBead: (id: string) => void }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const show = useCallback<LightboxApi['show']>((pictures, index, title = null, beadId = null) => {
    if (pictures.length) setShown({ pictures, index, title, beadId })
  }, [])
  const api = useMemo(() => ({ show }), [show])

  useLayer('lightbox', shown !== null)
  // back and forward leave the view it opened over, so it goes with it
  useEffect(() => {
    if (!shown) return
    const leave = () => setShown(null)
    window.addEventListener('popstate', leave)
    return () => window.removeEventListener('popstate', leave)
  }, [shown])
  useEffect(() => {
    if (!shown) return
    // the lightbox is the topmost layer: its keys stop here, so nothing behind it moves
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        setShown(null)
      } else if (event.key === 'ArrowRight') {
        event.stopPropagation()
        setShown((s) => s && { ...s, index: (s.index + 1) % s.pictures.length })
      } else if (event.key === 'ArrowLeft') {
        event.stopPropagation()
        setShown((s) => s && { ...s, index: (s.index - 1 + s.pictures.length) % s.pictures.length })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [shown])

  const picture = shown?.pictures[shown.index]
  return (
    <Ctx.Provider value={api}>
      {children}
      {shown && picture && (
        <div className="lightbox" role="dialog" aria-label="picture" onClick={() => setShown(null)}>
          <img src={pictureUrl(picture.key)} alt={picture.name} onClick={(e) => e.stopPropagation()} />
          <div className="lightbox-bar" onClick={(e) => e.stopPropagation()}>
            <div>
              <strong>{picture.name}</strong>
              <span>
                from the {picture.from}, {ago(picture.at)}
                {shown.title ? ` in “${shown.title}”` : ''}
              </span>
            </div>
            <div className="lightbox-actions">
              {shown.pictures.length > 1 && (
                <span className="count">
                  {shown.index + 1} of {shown.pictures.length}
                </span>
              )}
              {shown.beadId && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenBead(shown.beadId!)
                    setShown(null)
                  }}
                >
                  Open the bead
                </button>
              )}
              <a href={pictureUrl(picture.key)} target="_blank" rel="noreferrer">
                Full size
              </a>
              <button type="button" onClick={() => setShown(null)}>
                Close
              </button>
            </div>
          </div>
          {shown.pictures.length > 1 && (
            <>
              <button
                type="button"
                className="lightbox-step prev"
                aria-label="previous picture"
                onClick={(e) => {
                  e.stopPropagation()
                  setShown((s) => s && { ...s, index: (s.index - 1 + s.pictures.length) % s.pictures.length })
                }}
              >
                ‹
              </button>
              <button
                type="button"
                className="lightbox-step next"
                aria-label="next picture"
                onClick={(e) => {
                  e.stopPropagation()
                  setShown((s) => s && { ...s, index: (s.index + 1) % s.pictures.length })
                }}
              >
                ›
              </button>
            </>
          )}
        </div>
      )}
    </Ctx.Provider>
  )
}
