// the loose ends for today, with the stale picks shared through bd's kv store: the first device
// to open the board on a day draws three and stores them, every other device takes those. a
// read-only board or an unreachable store still gets three, held only by the date seed

import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as api from './api'
import type { BeadSummary } from './board-types'
import { dailyPicks, localDay, looseEnds, staleBeads, type LooseEnds } from './loose-ends'
import { keys, queryClient } from './query'

export interface LooseEndsState extends LooseEnds {
  /** false until today's picks are known, so the stale list never flashes a different three */
  ready: boolean
  day: string
}

/** today's loose ends over the board's beads; pass null until the board has loaded */
export function useLooseEnds(beads: BeadSummary[] | null, options: { readOnly?: boolean; now?: Date } = {}): LooseEndsState {
  const now = options.now ?? new Date()
  const day = localDay(now)
  const query = useQuery({
    queryKey: keys.inboxState(day),
    queryFn: () => api.getInboxState(day),
    staleTime: 30_000,
    retry: 1,
  })
  const stale = useMemo(() => (beads ? staleBeads(beads, now) : null), [beads, day])

  // nobody drew today yet: draw once the board is in, store it, take whatever the server says holds
  const drawn = useRef<string | null>(null)
  const [own, setOwn] = useState<api.StalePicks | null>(null)
  const needDraw = query.isSuccess && !query.data.picks && stale !== null
  useEffect(() => {
    if (!needDraw || drawn.current === day || !stale) return
    drawn.current = day
    const picks = dailyPicks(stale, day, null)
    setOwn(picks)
    if (options.readOnly || !picks.ids.length) return
    api
      .setStalePicks(picks)
      .then((next) => queryClient.setQueryData(keys.inboxState(day), next))
      .catch(() => {
        // the date seed still holds them for this page
      })
  }, [needDraw, stale, day, options.readOnly])

  const fallback = query.isError && stale ? dailyPicks(stale, day, null).ids : null
  const picks = query.data?.picks?.ids ?? (own?.day === day ? own.ids : (fallback ?? []))
  const ends = useMemo(() => looseEnds(beads ?? [], now, picks), [beads, picks.join(','), day])
  return { ...ends, ready: beads !== null && (query.isSuccess || query.isError), day }
}
