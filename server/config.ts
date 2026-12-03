// types, defaults, validation and loader for .beadside.json (.bd-board.json, the pre-rename name, still loads)
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { HumanIdentity } from './authors'
import { assertLabel, BdError } from './bd'

export interface LaneConfig {
  label: string
  note?: string | null
  glyph?: string | null
  color?: string | null
}

export interface ResolvedLaneConfig {
  label: string
  note: string | null
  glyph: string
  color: string
}

export interface UnlanedConfig {
  title?: string | null
  note?: string | null
}

export interface ResolvedUnlanedConfig {
  title: string
  note: string | null
}

export interface WaitingConfig {
  labels?: string[]
  title?: string | null
  note?: string | null
}

export interface ResolvedWaitingConfig {
  labels: string[]
  title: string
  note: string | null
}

export interface NoteConfig {
  addLabel?: string | null
  offerToClear?: string[]
}

export interface ResolvedNoteConfig {
  addLabel: string | null
  offerToClear: string[]
}

export interface InboxConfig {
  labels?: string[]
}

export interface ResolvedInboxConfig {
  /** labels that put a bead in the inbox: a call the human clears in one action */
  labels: string[]
}

export interface ThoughtsConfig {
  label: string
  title?: string | null
  note?: string | null
}

export interface ResolvedThoughtsConfig {
  label: string
  title: string
  note: string | null
}

export interface CaptureConfig {
  labels?: string[]
  /** author ids of assistants you dictate captures to, with the name to show: their beads count as your words */
  via?: Record<string, string>
}

export interface ResolvedCaptureConfig {
  labels: string[]
  via: Record<string, string>
}

export interface QuickJobsConfig {
  label?: string
}

export interface ResolvedQuickJobsConfig {
  /** the label that marks a few minutes of manual work only the human can do */
  label: string
}

export interface AsksConfig {
  key?: string
  title?: string | null
  note?: string | null
}

export interface ResolvedAsksConfig {
  /** the metadata key a stored question sits under */
  key: string
  title: string
  note: string | null
}

export interface TryItConfig {
  label?: string
  key?: string
  title?: string | null
  note?: string | null
}

export interface ResolvedTryItConfig {
  /** the label that marks a bead ready to try */
  label: string
  /** the metadata key the check kit sits under */
  key: string
  title: string
  note: string | null
}

export interface ResolvedDerivedConfig {
  allFlags: string[]
  hotChips: string[]
}

export interface PicturesConfig {
  /**
   * folders pictures may be served from, besides the repo itself, which is always one. `~/`
   * expands to the home folder; a relative path is read against the repo
   */
  roots?: string[]
  /**
   * folders a relative picture path in a bead is read against, in order, after the repo. a
   * picture moved from one base to another at the same relative path is still found. each
   * must also sit under a root
   */
  bases?: string[]
}

export interface ResolvedPicturesConfig {
  /** as written, unexpanded; `pictureFolders` in pictures.ts expands them against the repo */
  roots: string[]
  bases: string[]
}

export interface HumanConfig {
  id: string
  name?: string | null
}

export interface BoardConfig {
  human?: HumanConfig | null
  agentsview?: string | null
  notesDir?: string | null
  lanes?: LaneConfig[]
  unlaned?: UnlanedConfig
  subLabels?: string[]
  waiting?: WaitingConfig
  note?: NoteConfig
  inbox?: InboxConfig
  thoughts?: ThoughtsConfig
  flags?: string[]
  capture?: CaptureConfig
  asks?: AsksConfig | null
  tryIt?: TryItConfig | null
  quickJobs?: QuickJobsConfig | null
  /** extra Host names the board answers under, besides loopback: a tailscale or proxy name */
  hosts?: string[]
  /** where the pictures beads point at may be read from; the repo alone when absent */
  pictures?: PicturesConfig | null
}

export interface ResolvedBoardConfig {
  /** null means main.ts falls back to `human:<git user.name>` */
  human: HumanIdentity | null
  agentsview: string | null
  notesDir: string | null
  lanes: ResolvedLaneConfig[]
  unlaned: ResolvedUnlanedConfig
  subLabels: string[]
  waiting: ResolvedWaitingConfig
  note: ResolvedNoteConfig
  inbox: ResolvedInboxConfig
  thoughts: ResolvedThoughtsConfig | null
  flags: string[]
  capture: ResolvedCaptureConfig
  /** questions stored on beads, answered from the board; null keeps the feature off */
  asks: ResolvedAsksConfig | null
  /** checks only the human can make, given a verdict from the board; null keeps the feature off */
  tryIt: ResolvedTryItConfig | null
  /** a few minutes of manual work, shown with the calls; null keeps the feature off */
  quickJobs: ResolvedQuickJobsConfig | null
  /** Host names the board answers under besides loopback, lowercased; `name` or `name:port` */
  hosts: string[]
  pictures: ResolvedPicturesConfig
  derived: ResolvedDerivedConfig
}

/** a host name with an optional port: letters, digits, dots and dashes, or a bracketed ipv6 address */
const HOST_NAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,62})(?:\.[a-z0-9](?:[a-z0-9-]{0,62}))*|\[[0-9a-f:.]+\])(?::\d{1,5})?$/

/** what a metadata key may look like: it goes to bd inside a JSON object, never as a flag */
const METADATA_KEY = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/

export class ConfigError extends Error {
  readonly field?: string
  constructor(message: string, field?: string) {
    super(message)
    this.name = 'ConfigError'
    this.field = field
  }
}

export const BUILTIN_PALETTE: readonly string[] = [
  '#a06a2c',
  '#2f6a60',
  '#47598a',
  '#8b4a68',
  '#6b7040',
  '#8c5e58',
  '#556b82',
  '#7a627a',
]

function validateString(val: unknown, field: string): string {
  if (typeof val !== 'string') throw new ConfigError(`${field} must be a string`, field)
  return val
}

function validateOptionalString(val: unknown, field: string): string | null {
  if (val === undefined || val === null) return null
  if (typeof val !== 'string') throw new ConfigError(`${field} must be a string`, field)
  return val
}

function validateLabel(val: unknown, field: string): string {
  try {
    return assertLabel(val)
  } catch (err) {
    const msg = err instanceof BdError ? err.message : String(err)
    throw new ConfigError(`${field}: ${msg}`, field)
  }
}

function validateLabelArray(val: unknown, field: string): string[] {
  if (val === undefined || val === null) return []
  if (!Array.isArray(val)) throw new ConfigError(`${field} must be an array`, field)
  return val.map((item, i) => {
    try {
      return assertLabel(item)
    } catch (err) {
      const msg = err instanceof BdError ? err.message : String(err)
      throw new ConfigError(`${field}[${i}]: ${msg}`, `${field}[${i}]`)
    }
  })
}

/** validates and resolves a raw config object against schema and defaults */
export function resolveConfig(raw: unknown): ResolvedBoardConfig {
  if (raw === undefined || raw === null) raw = {}
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ConfigError('config must be an object', 'config')
  }
  const obj = raw as Record<string, unknown>

  let human: HumanIdentity | null = null
  if (obj['human'] !== undefined && obj['human'] !== null) {
    if (typeof obj['human'] !== 'object' || Array.isArray(obj['human'])) {
      throw new ConfigError('human must be an object', 'human')
    }
    const h = obj['human'] as Record<string, unknown>
    const id = validateString(h['id'], 'human.id').trim()
    // stored as the bd comment author: an agent-looking or flag-looking id would misread
    if (!id || id.length > 128 || /\s/.test(id) || id.startsWith('-') || /^agent(:|$)/i.test(id)) {
      throw new ConfigError('human.id must be 1-128 characters, no whitespace, not starting with - or agent', 'human.id')
    }
    const name = validateOptionalString(h['name'], 'human.name')?.trim() || id.replace(/^human:/i, '')
    human = { id, name }
  }

  const agentsview = validateOptionalString(obj['agentsview'], 'agentsview')
  const notesDir = validateOptionalString(obj['notesDir'], 'notesDir')

  let lanes: ResolvedLaneConfig[] = []
  if (obj['lanes'] !== undefined && obj['lanes'] !== null) {
    if (!Array.isArray(obj['lanes'])) {
      throw new ConfigError('lanes must be an array', 'lanes')
    }
    lanes = obj['lanes'].map((lane, i): ResolvedLaneConfig => {
      if (!lane || typeof lane !== 'object' || Array.isArray(lane)) {
        throw new ConfigError(`lanes[${i}] must be an object`, `lanes[${i}]`)
      }
      const l = lane as Record<string, unknown>
      const label = validateLabel(l['label'], `lanes[${i}].label`)
      const note = validateOptionalString(l['note'], `lanes[${i}].note`)
      const glyph =
        l['glyph'] !== undefined && l['glyph'] !== null
          ? validateString(l['glyph'], `lanes[${i}].glyph`)
          : '\u00b7'
      const color =
        l['color'] !== undefined && l['color'] !== null
          ? validateString(l['color'], `lanes[${i}].color`)
          : BUILTIN_PALETTE[i % BUILTIN_PALETTE.length]!

      return { label, note, glyph, color }
    })
  }

  let unlaned: ResolvedUnlanedConfig
  if (obj['unlaned'] !== undefined && obj['unlaned'] !== null) {
    if (typeof obj['unlaned'] !== 'object' || Array.isArray(obj['unlaned'])) {
      throw new ConfigError('unlaned must be an object', 'unlaned')
    }
    const u = obj['unlaned'] as Record<string, unknown>
    const defaultTitle = lanes.length === 0 ? 'open' : 'no lane'
    const title =
      u['title'] !== undefined && u['title'] !== null
        ? validateString(u['title'], 'unlaned.title')
        : defaultTitle
    const note = validateOptionalString(u['note'], 'unlaned.note')
    unlaned = { title, note }
  } else {
    unlaned = {
      title: lanes.length === 0 ? 'open' : 'no lane',
      note: null,
    }
  }

  const subLabels = validateLabelArray(obj['subLabels'], 'subLabels')

  let waiting: ResolvedWaitingConfig
  if (obj['waiting'] !== undefined && obj['waiting'] !== null) {
    if (typeof obj['waiting'] !== 'object' || Array.isArray(obj['waiting'])) {
      throw new ConfigError('waiting must be an object', 'waiting')
    }
    const w = obj['waiting'] as Record<string, unknown>
    const labels = validateLabelArray(w['labels'], 'waiting.labels')
    const title =
      w['title'] !== undefined && w['title'] !== null
        ? validateString(w['title'], 'waiting.title')
        : 'waiting on you'
    const note = validateOptionalString(w['note'], 'waiting.note')
    waiting = { labels, title, note }
  } else {
    waiting = { labels: [], title: 'waiting on you', note: null }
  }

  let noteConfig: ResolvedNoteConfig
  if (obj['note'] !== undefined && obj['note'] !== null) {
    if (typeof obj['note'] !== 'object' || Array.isArray(obj['note'])) {
      throw new ConfigError('note must be an object', 'note')
    }
    const n = obj['note'] as Record<string, unknown>
    const addLabel =
      n['addLabel'] !== undefined && n['addLabel'] !== null
        ? validateLabel(n['addLabel'], 'note.addLabel')
        : null
    const offerToClear = validateLabelArray(n['offerToClear'], 'note.offerToClear')
    noteConfig = { addLabel, offerToClear }
  } else {
    noteConfig = { addLabel: null, offerToClear: [] }
  }

  // without its own block the inbox takes the labels a note offers to clear, which are the
  // ones a single reply settles
  let inbox: ResolvedInboxConfig
  if (obj['inbox'] !== undefined && obj['inbox'] !== null) {
    if (typeof obj['inbox'] !== 'object' || Array.isArray(obj['inbox'])) {
      throw new ConfigError('inbox must be an object', 'inbox')
    }
    const i = obj['inbox'] as Record<string, unknown>
    inbox = { labels: validateLabelArray(i['labels'], 'inbox.labels') }
  } else {
    inbox = { labels: [...noteConfig.offerToClear] }
  }

  let thoughts: ResolvedThoughtsConfig | null = null
  if (obj['thoughts'] !== undefined && obj['thoughts'] !== null) {
    if (typeof obj['thoughts'] !== 'object' || Array.isArray(obj['thoughts'])) {
      throw new ConfigError('thoughts must be an object', 'thoughts')
    }
    const t = obj['thoughts'] as Record<string, unknown>
    const label = validateLabel(t['label'], 'thoughts.label')
    const title =
      t['title'] !== undefined && t['title'] !== null
        ? validateString(t['title'], 'thoughts.title')
        : 'thoughts'
    const note = validateOptionalString(t['note'], 'thoughts.note')
    thoughts = { label, title, note }
  }

  const flags = validateLabelArray(obj['flags'], 'flags')

  let capture: ResolvedCaptureConfig
  if (obj['capture'] !== undefined && obj['capture'] !== null) {
    if (typeof obj['capture'] !== 'object' || Array.isArray(obj['capture'])) {
      throw new ConfigError('capture must be an object', 'capture')
    }
    const c = obj['capture'] as Record<string, unknown>
    const labels = validateLabelArray(c['labels'], 'capture.labels')
    const via: Record<string, string> = {}
    if (c['via'] !== undefined && c['via'] !== null) {
      if (typeof c['via'] !== 'object' || Array.isArray(c['via'])) {
        throw new ConfigError('capture.via must map author ids to names', 'capture.via')
      }
      for (const [author, name] of Object.entries(c['via'] as Record<string, unknown>)) {
        if (!author.trim() || typeof name !== 'string' || !name.trim()) {
          throw new ConfigError('capture.via must map author ids to names', 'capture.via')
        }
        via[author.trim()] = name.trim()
      }
    }
    capture = { labels, via }
  } else {
    capture = { labels: [], via: {} }
  }

  let asks: ResolvedAsksConfig | null = null
  if (obj['asks'] !== undefined && obj['asks'] !== null) {
    if (typeof obj['asks'] !== 'object' || Array.isArray(obj['asks'])) {
      throw new ConfigError('asks must be an object', 'asks')
    }
    const a = obj['asks'] as Record<string, unknown>
    const key = a['key'] === undefined || a['key'] === null ? 'ask' : validateString(a['key'], 'asks.key')
    if (!METADATA_KEY.test(key)) {
      throw new ConfigError('asks.key must be 1-64 letters, digits, _ . or -, not starting with . or -', 'asks.key')
    }
    const title =
      a['title'] !== undefined && a['title'] !== null ? validateString(a['title'], 'asks.title') : 'decisions'
    const note = validateOptionalString(a['note'], 'asks.note')
    asks = { key, title, note }
  }

  let tryIt: ResolvedTryItConfig | null = null
  if (obj['tryIt'] !== undefined && obj['tryIt'] !== null) {
    if (typeof obj['tryIt'] !== 'object' || Array.isArray(obj['tryIt'])) {
      throw new ConfigError('tryIt must be an object', 'tryIt')
    }
    const t = obj['tryIt'] as Record<string, unknown>
    const label = t['label'] === undefined || t['label'] === null ? 'try-it' : validateLabel(t['label'], 'tryIt.label')
    const key = t['key'] === undefined || t['key'] === null ? 'try' : validateString(t['key'], 'tryIt.key')
    if (!METADATA_KEY.test(key)) {
      throw new ConfigError('tryIt.key must be 1-64 letters, digits, _ . or -, not starting with . or -', 'tryIt.key')
    }
    if (asks && asks.key === key) throw new ConfigError('tryIt.key must differ from asks.key', 'tryIt.key')
    const title =
      t['title'] !== undefined && t['title'] !== null ? validateString(t['title'], 'tryIt.title') : 'ready to try'
    const note = validateOptionalString(t['note'], 'tryIt.note')
    tryIt = { label, key, title, note }
  }

  let quickJobs: ResolvedQuickJobsConfig | null = null
  if (obj['quickJobs'] !== undefined && obj['quickJobs'] !== null) {
    if (typeof obj['quickJobs'] !== 'object' || Array.isArray(obj['quickJobs'])) {
      throw new ConfigError('quickJobs must be an object', 'quickJobs')
    }
    const q = obj['quickJobs'] as Record<string, unknown>
    const label = q['label'] === undefined || q['label'] === null ? 'quick-job' : validateLabel(q['label'], 'quickJobs.label')
    quickJobs = { label }
  }

  const hosts: string[] = []
  if (obj['hosts'] !== undefined && obj['hosts'] !== null) {
    if (!Array.isArray(obj['hosts'])) throw new ConfigError('hosts must be an array of host names', 'hosts')
    for (const entry of obj['hosts']) {
      const host = typeof entry === 'string' ? entry.trim().toLowerCase() : ''
      if (!HOST_NAME.test(host)) {
        throw new ConfigError('each of hosts must be a host name, optionally with :port, like box.tailnet.ts.net', 'hosts')
      }
      hosts.push(host)
    }
  }

  const pictures: ResolvedPicturesConfig = { roots: [], bases: [] }
  if (obj['pictures'] !== undefined && obj['pictures'] !== null) {
    if (typeof obj['pictures'] !== 'object' || Array.isArray(obj['pictures'])) {
      throw new ConfigError('pictures must be an object with roots and bases', 'pictures')
    }
    const p = obj['pictures'] as Record<string, unknown>
    for (const field of ['roots', 'bases'] as const) {
      const value = p[field]
      if (value === undefined || value === null) continue
      if (!Array.isArray(value)) throw new ConfigError(`pictures.${field} must be an array of folder paths`, `pictures.${field}`)
      value.forEach((entry, i) => {
        if (typeof entry !== 'string' || !entry.trim() || entry.includes('\0')) {
          throw new ConfigError(`pictures.${field}[${i}] must be a folder path`, `pictures.${field}[${i}]`)
        }
        pictures[field].push(entry.trim())
      })
    }
  }

  const allFlagsSet = new Set<string>([
    ...waiting.labels,
    ...(noteConfig.addLabel ? [noteConfig.addLabel] : []),
    ...noteConfig.offerToClear,
    ...inbox.labels,
    ...(thoughts ? [thoughts.label] : []),
    ...(tryIt ? [tryIt.label] : []),
    ...(quickJobs ? [quickJobs.label] : []),
    ...flags,
  ])
  // hot chips are the labels the note box writes or offers to clear
  const hotChipsSet = new Set<string>([
    ...(noteConfig.addLabel ? [noteConfig.addLabel] : []),
    ...noteConfig.offerToClear,
  ])

  const derived: ResolvedDerivedConfig = {
    allFlags: Array.from(allFlagsSet),
    hotChips: Array.from(hotChipsSet),
  }

  return {
    human,
    agentsview,
    notesDir,
    lanes,
    unlaned,
    subLabels,
    waiting,
    note: noteConfig,
    inbox,
    thoughts,
    flags,
    capture,
    asks,
    tryIt,
    quickJobs,
    hosts,
    pictures,
    derived,
  }
}

/** config file names looked up in the repo root, in order; `.bd-board.json` is the name from before the rename */
export const CONFIG_NAMES = ['.beadside.json', '.bd-board.json'] as const

/** the config path to read in `repoPath`: the first name that exists, else the current name */
export function configPath(repoPath: string): string {
  for (const name of CONFIG_NAMES) {
    const candidate = join(repoPath, name)
    if (existsSync(candidate)) return candidate
  }
  return join(repoPath, CONFIG_NAMES[0])
}

/** loads and resolves .beadside.json (or the older .bd-board.json) from the repo, or an explicit path */
export function loadConfig(repoPath: string, explicitPath?: string): ResolvedBoardConfig {
  const filePath = explicitPath ? resolve(explicitPath) : configPath(repoPath)
  if (!existsSync(filePath)) {
    if (explicitPath) {
      throw new ConfigError(`config file not found: ${explicitPath}`, 'config')
    }
    return resolveConfig({})
  }

  let text: string
  try {
    text = readFileSync(filePath, 'utf8')
  } catch (err) {
    throw new ConfigError(
      `could not read config file: ${err instanceof Error ? err.message : String(err)}`,
      'config',
    )
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new ConfigError(
      `invalid JSON in config file: ${err instanceof Error ? err.message : String(err)}`,
      'config',
    )
  }

  return resolveConfig(parsed)
}
