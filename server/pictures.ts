// pictures a bead names: image paths in its description, notes and comments, resolved to
// files on this machine. only image extensions, only real paths under the allowed roots, so
// the image route can never hand out anything else.
import { readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'

export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif)$/i

export const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
}

/** the folders pictures may come from, in the order a relative path is tried */
export function defaultRoots(repo: string): string[] {
  const home = homedir()
  return [repo, join(home, 'git', 'ccChat-attic'), join(home, 'Pictures'), join(home, '.t3', 'userdata', 'attachments')]
}

// a path-ish token ending in an image extension; quotes, brackets and pipes end it
const TOKEN = /[^\s`'"()<>[\]|,;*{}]+\.(?:png|jpe?g|webp|gif|avif)\b/gi
const MD_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
// a folder mentioned in text, `projects/home-base/shots/` or `job-stuff/cv`
const DIR_TOKEN = /(?:~\/|\/)?[\w.@-]+(?:\/[\w.@-]+)+\/?/g

/** image references in one text, in order of appearance, deduplicated, urls dropped */
export function extractRefs(text: string): string[] {
  const out: string[] = []
  const push = (raw: string) => {
    let ref = raw.trim().replace(/[.:]+$/, '')
    if (/^[a-z]+:\/\//i.test(ref) || ref.startsWith('//') || ref.includes('://')) return
    if (ref.startsWith('file://')) ref = ref.slice(7)
    if (!IMAGE_EXT.test(ref)) return
    if (basename(ref).startsWith('.') || basename(ref).startsWith('-')) return
    if (!out.includes(ref)) out.push(ref)
  }
  for (const match of text.matchAll(MD_IMAGE)) push(match[1]!)
  for (const match of text.matchAll(TOKEN)) {
    const before = text.slice(Math.max(0, match.index! - 3), match.index!)
    if (before.endsWith('://') || before.endsWith('//')) continue
    push(match[0])
  }
  return out
}

/** folders a text names, as written; resolved later against the roots */
export function extractDirs(text: string): string[] {
  const out = new Set<string>()
  for (const match of text.matchAll(DIR_TOKEN)) {
    const raw = match[0]
    if (raw.includes('://') || IMAGE_EXT.test(raw)) {
      // the folder of an image path is context too
      if (IMAGE_EXT.test(raw)) out.add(dirname(raw))
      continue
    }
    out.add(raw.replace(/\/$/, ''))
  }
  return [...out]
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.beads', '.venv', 'venv', '.cache', '.pnpm-store', '__pycache__'])

export class PictureIndex {
  readonly roots: string[]
  private readonly realRoots: string[]
  private byName: Map<string, string[]> | null = null

  constructor(roots: string[]) {
    this.roots = roots
    this.realRoots = roots.flatMap((root) => {
      try {
        return [realpathSync(root)]
      } catch {
        return []
      }
    })
  }

  /**
   * the real path of an allowed image, or null. the only gate the image route uses: absolute,
   * an image extension, existing, a regular file, and inside a root after symlinks resolve.
   */
  safePath(path: string): string | null {
    if (typeof path !== 'string' || !isAbsolute(path) || path.includes('\0')) return null
    if (!IMAGE_EXT.test(path)) return null
    let real: string
    try {
      real = realpathSync(normalize(path))
      if (!statSync(real).isFile()) return null
    } catch {
      return null
    }
    if (!IMAGE_EXT.test(real)) return null
    return this.realRoots.some((root) => real === root || real.startsWith(root + sep)) ? real : null
  }

  /** basename to every image under the roots; built once, about 15k files */
  private names(): Map<string, string[]> {
    if (this.byName) return this.byName
    const map = new Map<string, string[]>()
    const walk = (dir: string, depth: number) => {
      if (depth > 12) return
      let entries: import('node:fs').Dirent[]
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), depth + 1)
        } else if (entry.isFile() && IMAGE_EXT.test(entry.name)) {
          const list = map.get(entry.name) ?? []
          list.push(join(dir, entry.name))
          map.set(entry.name, list)
        }
      }
    }
    for (const root of this.realRoots) walk(root, 0)
    this.byName = map
    return map
  }

  /** a folder named in text, as real folders under the roots */
  private dirCandidates(raw: string): string[] {
    const expanded = raw.startsWith('~/') ? join(homedir(), raw.slice(2)) : raw
    const tries = isAbsolute(expanded) ? [expanded] : this.roots.map((root) => join(root, expanded))
    return tries.filter((dir) => {
      try {
        return statSync(dir).isDirectory()
      } catch {
        return false
      }
    })
  }

  /**
   * one reference to a file, or null. absolute and `~/` paths are taken as they are; a relative
   * path is tried under each root and under every folder the bead names; a bare name falls back
   * to the basename index when it is unique there or sits in one of the bead's folders.
   */
  resolve(ref: string, contextDirs: string[]): string | null {
    const expanded = ref.startsWith('~/') ? join(homedir(), ref.slice(2)) : ref
    if (isAbsolute(expanded)) {
      const direct = this.safePath(expanded)
      if (direct) return direct
      // a leading slash on a repo-relative path (`/shots/1040.webp`)
    }
    const relative = expanded.replace(/^\.?\//, '')
    const dirs = contextDirs.flatMap((dir) => this.dirCandidates(dir))
    for (const base of [...this.roots, ...dirs]) {
      const hit = this.safePath(join(base, relative))
      if (hit) return hit
    }
    const name = basename(relative)
    const hits = (this.names().get(name) ?? []).map((path) => this.safePath(path)).filter((p): p is string => !!p)
    if (hits.length === 0) return null
    const tail = relative.includes('/') ? sep + relative : null
    const inContext = hits.filter(
      (path) => (tail && path.endsWith(tail)) || dirs.some((dir) => path.startsWith(dir + sep)),
    )
    if (inContext.length > 0) return inContext[0]!
    return hits.length === 1 ? hits[0]! : null
  }
}

export interface PictureRef {
  /** what the text said */
  ref: string
  /** the real file, null when it is not on this machine or outside the allowed folders */
  path: string | null
  /** where the bead named it: `description`, `notes`, or a comment id */
  from: string
  at: string
}

export interface PictureSource {
  description: string
  notes: string
  created_at: string
  comments: { id: string; text: string; created_at: string }[]
}

/** every picture a bead names, newest mention first, one entry per resolved file */
export function picturesOf(bead: PictureSource, index: PictureIndex): PictureRef[] {
  const texts: { from: string; at: string; text: string }[] = [
    { from: 'description', at: bead.created_at, text: bead.description },
    { from: 'notes', at: bead.created_at, text: bead.notes },
    ...bead.comments.map((c) => ({ from: c.id, at: c.created_at, text: c.text })),
  ]
  const allDirs = new Set<string>()
  for (const t of texts) for (const dir of extractDirs(t.text)) allDirs.add(dir)
  const context = [...allDirs]
  const seen = new Set<string>()
  const out: PictureRef[] = []
  for (const t of texts) {
    for (const ref of extractRefs(t.text)) {
      const path = index.resolve(ref, context)
      const key = path ?? `missing:${ref}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ ref, path, from: t.from, at: t.at })
    }
  }
  return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
}
