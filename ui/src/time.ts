const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const startOfDay = (date: Date): number => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** how many local calendar days back a moment is: 0 today, 1 yesterday */
export function daysBack(iso: string, now = new Date()): number {
  return Math.round((startOfDay(now) - startOfDay(new Date(iso))) / 86_400_000)
}

/** `12 Nov`, with the year only when it is not this one */
export function shortDate(iso: string, now = new Date()): string {
  const date = new Date(iso)
  const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`
  return `${date.getDate()} ${MONTHS[date.getMonth()]}${year}`
}

export function clock(iso: string): string {
  const date = new Date(iso)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** `just now`, `40 min ago`, `3 h ago`, `yesterday`, `4 days ago`, then a date */
export function ago(iso: string, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(iso).getTime()) / 60_000)
  if (minutes < 2) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const back = daysBack(iso, now)
  if (back === 0 || minutes < 6 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (back === 1) return 'yesterday'
  if (back < 14) return `${back} days ago`
  return shortDate(iso, now)
}

/** the heading a day gets in a dated list: `today`, `yesterday`, `Monday 30 Nov` */
export function dayHeading(iso: string, now = new Date()): string {
  const back = daysBack(iso, now)
  if (back === 0) return 'today'
  if (back === 1) return 'yesterday'
  const date = new Date(iso)
  return `${DAYS[date.getDay()]} ${shortDate(iso, now)}`
}

/** date and time in full, for a title attribute */
export function full(iso: string): string {
  const date = new Date(iso)
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${clock(iso)}`
}
