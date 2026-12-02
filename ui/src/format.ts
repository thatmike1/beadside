// small display helpers shared by the zones

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** 3 Sep, with the year only when it is not this one */
export function formatDate(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const day = `${d.getDate()} ${MONTHS[d.getMonth()] ?? ''}`
  return d.getFullYear() === now.getFullYear() ? day : `${day} ${d.getFullYear()}`
}

/** 17:35, local 24h clock */
export function formatTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toTimeString().slice(0, 5)
}

/** 3 Sep 17:35 */
export function formatDateTime(iso: string | null | undefined): string {
  const day = formatDate(iso)
  return day ? `${day} ${formatTime(iso)}` : ''
}

/** how long ago, as short as it stays readable: now, 12 min, 3 h, 2 days, 5 weeks, 4 months */
export function ago(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return ''
  const minutes = Math.max(0, Math.round((now.getTime() - t) / 60_000))
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.round(hours / 24)
  if (days < 14) return `${days} ${days === 1 ? 'day' : 'days'}`
  if (days < 60) return `${Math.round(days / 7)} weeks`
  if (days < 365) return `${Math.round(days / 30)} months`
  return `${Math.round(days / 365)} ${Math.round(days / 365) === 1 ? 'year' : 'years'}`
}

const dayKey = (d: Date): string => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

/** Today, Yesterday, Monday 30 Nov: the heading a day of the feed sits under */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  if (dayKey(d) === dayKey(now)) return 'Today'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (dayKey(d) === dayKey(yesterday)) return 'Yesterday'
  return `${DAYS[d.getDay()] ?? ''} ${formatDate(iso, now)}`
}

/** status as it reads in a sentence */
export function statusWords(status: string): string {
  if (status === 'in_progress') return 'in motion'
  if (status === 'deferred') return 'snoozed'
  return status
}

/** lowercase with diacritics stripped, one utf-16 unit per unit, matching the server's search fold */
export function fold(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!
    const base = ch.normalize('NFD')[0] ?? ch
    out += base.toLowerCase()[0] ?? ch
  }
  return out
}

/** splits text into plain and matched runs for the search terms */
export function highlightRuns(text: string, terms: string[]): { text: string; hit: boolean }[] {
  const folded = fold(text)
  const marks = new Array<boolean>(text.length).fill(false)
  for (const term of terms) {
    if (!term) continue
    let at = folded.indexOf(term)
    while (at >= 0) {
      marks.fill(true, at, at + term.length)
      at = folded.indexOf(term, at + 1)
    }
  }
  const runs: { text: string; hit: boolean }[] = []
  for (let i = 0; i < text.length; i += 1) {
    const last = runs[runs.length - 1]
    if (last && last.hit === marks[i]) last.text += text[i]
    else runs.push({ text: text[i]!, hit: marks[i]! })
  }
  return runs
}

/** `n thing` or `n things` */
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`
