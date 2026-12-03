// a lane that empties says so: a stamp when you just cleared it, a quiet line when it was empty
// already. the front page's lanes and loose ends share it
import { useEffect, useRef, useState } from 'react'

/** true from the moment a lane's count drops to zero while the page is open */
export function useCleared(count: number): boolean {
  const [cleared, setCleared] = useState(false)
  const was = useRef(count)
  useEffect(() => {
    if (was.current > 0 && count === 0) setCleared(true)
    if (count > 0) setCleared(false)
    was.current = count
  }, [count])
  return cleared
}

/** what an empty lane says: a stamp when you just cleared it, a quiet line when it was empty */
export function Clear({ cleared, empty = 'Nothing waits here.' }: { cleared: boolean; empty?: string }) {
  if (!cleared) return <p className="lane-empty quiet">{empty}</p>
  return (
    <div className="lane-clear" role="status">
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <circle cx="24" cy="24" r="21" />
        <path d="M14 25 l7 7 l13 -15" />
      </svg>
      <span>All clear.</span>
    </div>
  )
}

