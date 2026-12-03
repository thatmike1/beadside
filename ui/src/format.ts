// dates and small text helpers

const DAY = 86_400_000

/** "just now", "3 h ago", "yesterday", "4 days ago", "12 Oct" */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const diff = now - t
  if (diff < 60_000) return 'just now'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} min ago`
  if (diff < DAY && new Date(t).getDate() === new Date(now).getDate()) return `${Math.floor(diff / 3_600_000)} h ago`
  const days = Math.round((startOfDay(now) - startOfDay(t)) / DAY)
  if (days <= 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  if (days < 14) return 'last week'
  const d = new Date(t)
  const sameYear = d.getFullYear() === new Date(now).getFullYear()
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
}

export function fullDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function startOfDay(t: number): number {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/** "today", "yesterday", "Monday 30 Nov" for feed day headings */
export function dayHeading(iso: string, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(Date.parse(iso))) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })
}

export const daysSince = (iso: string | null | undefined, now = Date.now()) =>
  iso ? (now - Date.parse(iso)) / DAY : Number.POSITIVE_INFINITY

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** the words of a query, for highlighting, folded like the server folds them */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** "09:51" for today and yesterday, else the short "ago" */
export function clockOrAgo(iso: string, now = Date.now()): string {
  const days = Math.round((startOfDay(now) - startOfDay(Date.parse(iso))) / DAY)
  if (days <= 1) return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return ago(iso, now)
}

/** how long something has waited, as a length: "today", "1 day", "4 days", "3 weeks", "2 months" */
export function waited(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const days = Math.floor(daysSince(iso, now))
  if (!Number.isFinite(days)) return ''
  if (days < 1) return 'today'
  if (days < 14) return plural(days, 'day')
  if (days < 61) return plural(Math.floor(days / 7), 'week')
  return plural(Math.floor(days / 30), 'month')
}
