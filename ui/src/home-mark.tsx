// every home gets an icon and a colour of its own, so a strand, a moved item and a home page
// can be told apart at a glance. the colour stays in its money lane's hue family, nudged per
// home, so the lane still reads; the icon is what separates homes inside one lane
import {
  Anchor,
  BookOpen,
  Bot,
  Boxes,
  Brain,
  Briefcase,
  Camera,
  Church,
  Clover,
  Coins,
  Compass,
  Diamond,
  Factory,
  Feather,
  Flame,
  FolderGit2,
  Gamepad2,
  Gem,
  GitFork,
  HeartPulse,
  Hexagon,
  Hourglass,
  House,
  Inbox,
  Leaf,
  Lightbulb,
  type LucideIcon,
  Mic,
  Monitor,
  Moon,
  Mountain,
  Music,
  Orbit,
  Palette,
  Puzzle,
  Rocket,
  Shapes,
  Shell,
  ShieldCheck,
  Sparkles,
  Sprout,
  Store,
  Telescope,
  Users,
  Waves,
  Wrench,
  Zap,
} from 'lucide-react'

export interface HomeMark {
  Icon: LucideIcon
  /** the ink: strands, the icon tile, the home's name */
  color: string
  /** a pale wash of the same hue, behind the icon */
  fill: string
}

/** generic words a home's title may carry, first match wins; order matters where titles overlap */
const RULES: [RegExp, LucideIcon][] = [
  [/unattended|overnight|supervisor/, Moon],
  [/store|shop|listing/, Store],
  [/photo|camera/, Camera],
  [/music|\bdj\b|audio|sound/, Music],
  [/game/, Gamepad2],
  [/health|routine|sleep/, HeartPulse],
  [/friend|favour|family/, Users],
  [/\bhome\b|\bdesk\b|house/, House],
  [/security|account|backup/, ShieldCheck],
  [/voice|dictation|speech/, Mic],
  [/memory|archive/, Brain],
  [/machine|desktop|laptop/, Monitor],
  [/model|agent/, Bot],
  [/portfolio|profile|\bcv\b/, Briefcase],
  [/hourly|\bgig/, Hourglass],
  [/income|money|\bbet\b/, Coins],
  [/workflow|tool/, Wrench],
  [/repo|housekeeping/, FolderGit2],
  [/render|church|cathedral/, Church],
  [/reader|reading|book/, BookOpen],
  [/\bfork\b/, GitFork],
  [/factory/, Factory],
  [/\blook\b|design|sites?\b/, Palette],
]

/** for homes no rule names: distinct shapes handed out in a stable order */
const SPARE: LucideIcon[] = [Sparkles, Rocket, Compass, Lightbulb, Boxes, Feather, Flame, Gem, Shapes, Sprout, Telescope, Zap, Puzzle, Shell, Mountain, Clover, Orbit, Hexagon, Diamond, Anchor, Leaf, Waves]

export const NO_HOME_MARK: HomeMark = { Icon: Inbox, color: themed('#6f7278', '#9a9da3'), fill: themed('#e7e8e3', '#2a2b2f') }

/* ---------- colour: hex to oklch and back to a css string ---------- */

function oklch(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1]!, 16)
  const lin = (v: number) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const r = lin((n >> 16) & 255)
  const g = lin((n >> 8) & 255)
  const b = lin(n & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const mm = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * mm - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * mm + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * mm - 0.808675766 * s
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360]
}

const css = (l: number, c: number, h: number) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`

/**
 * one colour for light paper and one for dark, as a css value: the root's color-scheme picks,
 * so a mark set inline follows the theme without anyone re-rendering
 */
export function themed(light: string, dark: string): string {
  return `light-dark(${light}, ${dark})`
}

/** a lane's configured colour, raised to a lightness that reads on dark paper */
export function laneInk(color: string): string {
  return themed(color, `oklch(from ${color} max(l, 0.74) c h)`)
}

/**
 * marks for every home, keyed by home id. `homes` lists each home with its lane colour; homes
 * in one lane fan out around the lane's hue in a stable (id) order
 */
export function markHomes(homes: { id: string; title: string; laneColor: string | null }[]): Map<string, HomeMark> {
  const out = new Map<string, HomeMark>()
  const sorted = [...homes].sort((a, b) => a.id.localeCompare(b.id))
  const used = new Set<LucideIcon>()
  const icons = new Map<string, LucideIcon>()
  for (const home of sorted) {
    const title = home.title.toLowerCase()
    const rule = RULES.find(([pattern, icon]) => pattern.test(title) && !used.has(icon))
    if (rule) {
      icons.set(home.id, rule[1])
      used.add(rule[1])
    }
  }
  let spare = 0
  for (const home of sorted) {
    if (icons.has(home.id)) continue
    while (spare < SPARE.length - 1 && used.has(SPARE[spare]!)) spare++
    const icon = SPARE[spare % SPARE.length]!
    icons.set(home.id, icon)
    used.add(icon)
  }

  const byLane = new Map<string, typeof sorted>()
  for (const home of sorted) {
    const key = home.laneColor ?? ''
    byLane.set(key, [...(byLane.get(key) ?? []), home])
  }
  for (const [color, list] of byLane) {
    const base = color ? oklch(color) : null
    const step = Math.min(16, 90 / Math.max(1, list.length))
    list.forEach((home, i) => {
      const Icon = icons.get(home.id)!
      if (!base) {
        out.set(home.id, { Icon, color: themed(css(0.5, 0.02, 250), css(0.78, 0.02, 250)), fill: themed(css(0.93, 0.01, 250), css(0.3, 0.012, 250)) })
        return
      }
      const [l, c, h] = base
      const offset = (i - (list.length - 1) / 2) * step
      // alternate a little lightness too, so neighbours in hue still differ
      const lightness = Math.min(0.6, Math.max(0.45, l + (i % 2 ? 0.05 : -0.02)))
      const chroma = Math.max(0.09, c * 1.15)
      // on dark paper the same hue sits lighter, on a dim tile of itself
      const color = themed(css(lightness, chroma, h + offset), css(lightness + 0.25, chroma * 0.9, h + offset))
      out.set(home.id, { Icon, color, fill: themed(css(0.935, 0.04, h + offset), css(0.31, 0.045, h + offset)) })
    })
  }
  return out
}

/** the icon on its little tile, in the home's colour */
export function HomeIcon({ mark, size = 'normal', title }: { mark: HomeMark; size?: 'small' | 'normal' | 'big'; title?: string }) {
  const px = size === 'small' ? 12 : size === 'big' ? 22 : 15
  return (
    <span className={`home-icon hi-${size}`} style={{ color: mark.color, background: mark.fill }} title={title} aria-hidden={title ? undefined : true}>
      <mark.Icon size={px} strokeWidth={2.1} />
    </span>
  )
}
