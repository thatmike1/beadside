// a maximized part uses the room it is given. with few beads on a wide screen, newspaper columns
// of a fixed width leave most of the panel empty, so the layout is chosen instead: the fewest
// columns (each as wide as reads well) whose content still fits the panel's height, and the text
// grows with the column. css `zoom` scales a column's type, padding and pictures together, so
// the cards keep their proportions. when nothing fits, the most columns at normal size, and the
// panel scrolls as before
import { useLayoutEffect, type RefObject } from 'react'

export interface FillOptions {
  /** the narrowest column on screen, in px */
  minCol: number
  /** the widest column on screen, in px: past this a line gets too long to read */
  maxCol: number
  /** the column width the content is designed at; a wider column zooms by width / base */
  baseCol: number
  maxZoom: number
  /** when the content still leaves room at maxZoom, how far the text may keep growing to use it */
  growZoom?: number
  /** the gap between columns at zoom 1, in px */
  gap: number
  /** how many items there are: never more columns than items */
  count: number
}

export interface FillPick {
  cols: number
  zoom: number
}

/** the candidates from fewest columns to most, each with its zoom, for a width */
export function fillCandidates(width: number, o: FillOptions): FillPick[] {
  const most = Math.max(1, Math.min(o.count, Math.floor((width + o.gap) / (o.minCol + o.gap))))
  const fewest = Math.max(1, Math.min(most, Math.ceil((width + o.gap) / (o.maxCol + o.gap))))
  const picks: FillPick[] = []
  for (let cols = fewest; cols <= most; cols++) {
    const col = Math.min(o.maxCol, (width - o.gap * (cols - 1)) / cols)
    const zoom = Math.round(Math.min(o.maxZoom, Math.max(1, col / o.baseCol)) * 100) / 100
    picks.push({ cols, zoom })
  }
  return picks
}

/**
 * lays `ref` out as `--cols` columns at `--zoom`, the fewest that fit the scrolling panel around
 * it. measures by trying, synchronously, before paint; reruns when the panel's size changes
 */
export function useFill(ref: RefObject<HTMLElement | null>, options: FillOptions, enabled = true): void {
  const { minCol, maxCol, baseCol, maxZoom, gap, count } = options
  const growZoom = options.growZoom ?? maxZoom
  useLayoutEffect(() => {
    const el = ref.current
    const scroller = el?.closest<HTMLElement>('.max-scroll')
    if (!el || !scroller || !enabled) return
    const apply = ({ cols, zoom }: FillPick) => {
      el.style.setProperty('--cols', String(cols))
      el.style.setProperty('--zoom', String(zoom))
    }
    const fit = () => {
      const width = el.parentElement?.clientWidth ?? el.clientWidth
      const picks = fillCandidates(width, { minCol, maxCol, baseCol, maxZoom, gap, count })
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
      const room = scroller.clientHeight - top - 28
      const tryPick = (pick: FillPick) => {
        apply(pick)
        // no wider than its columns at their widest; zoom scales the element's own width too
        el.style.maxWidth = `${(pick.cols * maxCol + (pick.cols - 1) * gap * pick.zoom) / pick.zoom}px`
        return el.getBoundingClientRect().height <= room
      }
      for (const pick of picks) {
        if (!tryPick(pick)) continue
        // a few short cards still leave the panel half empty: let the text grow into it
        let fits = pick
        for (let zoom = pick.zoom + 0.1; zoom <= growZoom + 0.001; zoom += 0.1) {
          const bigger = { cols: pick.cols, zoom: Math.round(zoom * 100) / 100 }
          if (!tryPick(bigger) || el.getBoundingClientRect().height > room * 0.86) break
          fits = bigger
        }
        tryPick(fits)
        return
      }
      const last = picks.at(-1) ?? { cols: 1, zoom: 1 }
      apply({ cols: last.cols, zoom: 1 })
      el.style.maxWidth = ''
    }
    fit()
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    observer.observe(scroller)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [ref, minCol, maxCol, baseCol, maxZoom, growZoom, gap, count, enabled])
}
