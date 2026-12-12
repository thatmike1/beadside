// finds the pictures a bead points at and serves them from local files only. a reference is
// any image path in the bead's text: absolute, `~/…`, relative to a root, or a bare name that
// one file under a directory the bead mentions answers to. markdown and html files the bead
// links are read one level deep for their own images. every resolved file must sit under one
// of the allowed roots after symlinks are followed; the client only ever sees an opaque key.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, normalize, relative, sep } from 'node:path'

export const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'])
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}
const MAX_IMAGE_BYTES = 60 * 1024 * 1024
const MAX_LINKED_BYTES = 512 * 1024
const MAX_LINKED_FILES = 12
/** generic agent files many beads mention; their pictures are never the bead's */
const SKIP_LINKED = new Set(['CLAUDE.md', 'AGENTS.md', 'SKILL.md', 'MEMORY.md', 'ARCHIVE.md'])
const SKIP_DIRS = new Set(['node_modules', '.git', '.beads', '.cache', 'dist', '.venv', '__pycache__', '.next'])

const IMAGE_REF = /(?<![\w/~.:@-])((?:~|\.{1,2})?\/?(?:[\w@+.,-]+\/)*[\w@+.,-]*[\w@+-]\.(?:png|jpe?g|webp|gif|avif))(?![\w/])/gi
const LINKED_REF = /(?<![\w/~.:@-])((?:~|\.{1,2})?\/?(?:[\w@+.,-]+\/)+[\w@+.,-]+\.(?:md|html?))(?![\w/])/gi
const DIR_REF = /(?<![\w/~.:@-])((?:~\/|\/)?(?:[\w@+.,-]+\/){1,12})/g

export interface Resolved {
  key: string
  path: string
}

export interface FoundPicture {
  key: string
  name: string
  ref: string
  from: string
  at: string
}

export interface PictureText {
  /** label for where this text sits: description, notes, comment */
  from: string
  at: string
  text: string
}

/** a configured folder as an absolute path: `~/` is the home folder, a relative path sits in the repo */
export function expandFolder(entry: string, repo: string, home = homedir()): string {
  if (entry === '~') return home
  if (entry.startsWith('~/')) return join(home, entry.slice(2))
  return isAbsolute(entry) ? normalize(entry) : join(repo, entry)
}

/**
 * the folders a board over `repo` reads pictures from: the repo first, then the configured
 * roots, and the bases relative references are tried against, the repo first. duplicates drop
 */
export function pictureFolders(
  pictures: { roots: readonly string[]; bases: readonly string[] },
  repo: string,
  home = homedir(),
): { roots: string[]; bases: string[] } {
  const expand = (list: readonly string[]) => [...new Set([repo, ...list.map((entry) => expandFolder(entry, repo, home))])]
  return { roots: expand(pictures.roots), bases: expand(pictures.bases) }
}

/** where thumbnails are cached: `$XDG_CACHE_HOME/beadside/thumbs`, else `~/.cache/beadside/thumbs` */
export function thumbFolder(env: NodeJS.ProcessEnv = process.env, home = homedir()): string {
  const cache = env['XDG_CACHE_HOME'] && isAbsolute(env['XDG_CACHE_HOME']) ? env['XDG_CACHE_HOME'] : join(home, '.cache')
  return join(cache, 'beadside', 'thumbs')
}

/** the key a client asks for; derived from the real path, never parsed back into one */
export function keyOf(path: string): string {
  return createHash('sha1').update(path).digest('hex').slice(0, 16)
}

/** true when `child` is `root` or lies inside it */
export function isInside(root: string, child: string): boolean {
  const rel = relative(root, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..'))
}

export class PictureIndex {
  readonly roots: string[]
  /** the first root relative references are read against (the beads repo) */
  private readonly bases: string[]
  private readonly realRoots: string[]
  private readonly byKey = new Map<string, string>()
  /** lowercased file name → every image file under the roots with it */
  private readonly byName = new Map<string, string[]>()
  private readonly thumbDir: string
  private thumbsRunning = 0
  private readonly thumbQueue: (() => void)[] = []

  constructor(roots: string[], bases: string[], thumbDir: string) {
    this.roots = roots.filter((root) => existsSync(root))
    this.realRoots = this.roots.map((root) => realpathSync(root))
    this.bases = bases.filter((base) => existsSync(base))
    this.thumbDir = thumbDir
    for (const root of this.roots) this.walk(root, 0)
  }

  private walk(dir: string, depth: number): void {
    if (depth > 14) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) this.walk(join(dir, entry.name), depth + 1)
      } else if (entry.isFile() && IMAGE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        const name = entry.name.toLowerCase()
        const list = this.byName.get(name)
        const path = join(dir, entry.name)
        if (list) list.push(path)
        else this.byName.set(name, [path])
      }
    }
  }

  /** the real path of a file allowed to be served, or null */
  private allowed(path: string, wantImage: boolean): string | null {
    let real: string
    try {
      real = realpathSync(path)
      const stat = statSync(real)
      if (!stat.isFile()) return null
      if (stat.size > (wantImage ? MAX_IMAGE_BYTES : MAX_LINKED_BYTES)) return null
    } catch {
      return null
    }
    if (wantImage && !IMAGE_EXTENSIONS.has(extname(real).toLowerCase())) return null
    if (!this.realRoots.some((root) => isInside(root, real))) return null
    return real
  }

  /** The exact local image named by a check, without fuzzy name matching. */
  imagePath(path: string): string | null {
    return isAbsolute(path) && IMAGE_EXTENSIONS.has(extname(path).toLowerCase()) ? this.allowed(path, true) : null
  }

  /** an absolute candidate for a reference against one base, `~` expanded */
  private candidates(ref: string, contextDirs: string[]): string[] {
    const clean = ref.replace(/^\.\//, '')
    if (clean.startsWith('~/')) return [join(homedir(), clean.slice(2))]
    if (isAbsolute(clean)) return [normalize(clean)]
    return [...contextDirs, ...this.bases].map((base) => join(base, clean))
  }

  /** resolves one image reference to a servable file */
  resolve(ref: string, contextDirs: string[]): Resolved | null {
    for (const candidate of this.candidates(ref, contextDirs)) {
      const real = this.allowed(candidate, true)
      if (real) return this.register(real)
    }
    if (isAbsolute(ref) || ref.startsWith('~')) {
      // moved to the attic at the same relative path
      const home = ref.startsWith('~') ? join(homedir(), ref.slice(2)) : ref
      for (const base of this.bases) {
        for (const other of this.bases) {
          if (base === other || !isInside(base, home)) continue
          const real = this.allowed(join(other, relative(base, home)), true)
          if (real) return this.register(real)
        }
      }
      return null
    }
    // a bare or partial name: one file under the roots that ends with it
    const tail = ref.replace(/^(\.\.?\/)+/, '')
    const all = this.byName.get(basename(tail).toLowerCase()) ?? []
    let matches = all.filter((path) => path.toLowerCase().endsWith(`/${tail.toLowerCase()}`))
    if (matches.length > 1 && contextDirs.length) {
      const near = matches.filter((path) => contextDirs.some((dir) => isInside(dir, path)))
      if (near.length) matches = near
    }
    // a bare name with several owners is a guess; only a partial path or a context dir may pick
    if (matches.length === 1 && (tail.includes('/') || contextDirs.some((dir) => isInside(dir, matches[0]!)))) {
      const real = this.allowed(matches[0]!, true)
      if (real) return this.register(real)
    }
    if (matches.length === 1 && !tail.includes('/') && all.length === 1 && basename(tail).length >= 14) {
      // a long unique file name is as good as a path
      const real = this.allowed(matches[0]!, true)
      if (real) return this.register(real)
    }
    return null
  }

  private register(real: string): Resolved {
    const key = keyOf(real)
    this.byKey.set(key, real)
    return { key, path: real }
  }

  /** the real path behind a key, only for keys this index handed out */
  pathOf(key: string): string | null {
    if (!/^[0-9a-f]{16}$/.test(key)) return null
    const path = this.byKey.get(key)
    if (!path) return null
    // checked again at serve time: the file may have been swapped for a symlink since
    return this.allowed(path, true)
  }

  mimeOf(path: string): string {
    return MIME[extname(path).toLowerCase()] ?? 'application/octet-stream'
  }

  /** directories a text names that exist under the roots, for resolving bare names */
  contextDirs(texts: string[]): string[] {
    const dirs = new Set<string>()
    for (const text of texts) {
      for (const match of text.matchAll(DIR_REF)) {
        const ref = match[1]!
        for (const candidate of this.candidates(ref, [])) {
          try {
            const real = realpathSync(candidate)
            if (statSync(real).isDirectory() && this.realRoots.some((root) => isInside(root, real)) && !this.realRoots.includes(real)) {
              dirs.add(real)
            }
          } catch {
            // not a directory here
          }
        }
        if (dirs.size > 40) break
      }
    }
    return [...dirs]
  }

  /**
   * every picture a bead's texts point at, newest mention first, deduplicated by file, plus the
   * references that resolve to nothing servable
   */
  collect(texts: PictureText[]): { pictures: FoundPicture[]; missing: string[]; refs: Record<string, string> } {
    const contextDirs = this.contextDirs(texts.map((t) => t.text))
    const found: FoundPicture[] = []
    const seen = new Set<string>()
    const missing = new Set<string>()
    const refs: Record<string, string> = {}

    const take = (ref: string, from: string, at: string, dirs: string[]) => {
      const hit = this.resolve(ref, dirs)
      if (!hit) {
        missing.add(ref)
        return
      }
      refs[ref] = hit.key
      if (seen.has(hit.key)) return
      seen.add(hit.key)
      found.push({ key: hit.key, name: basename(hit.path), ref, from, at })
    }

    const linked: { path: string; from: string; at: string }[] = []
    for (const { from, at, text } of texts) {
      for (const match of text.matchAll(IMAGE_REF)) take(match[1]!, from, at, contextDirs)
      for (const match of text.matchAll(LINKED_REF)) {
        const ref = match[1]!
        if (SKIP_LINKED.has(basename(ref))) continue
        for (const candidate of this.candidates(ref, [])) {
          const real = this.allowed(candidate, false)
          if (real && !linked.some((l) => l.path === real)) {
            linked.push({ path: real, from: `linked file ${basename(real)}`, at })
            break
          }
        }
      }
    }
    for (const file of linked.slice(0, MAX_LINKED_FILES)) {
      let body: string
      try {
        body = readFileSync(file.path, 'utf8')
      } catch {
        continue
      }
      const dir = dirname(file.path)
      for (const match of body.matchAll(IMAGE_REF)) {
        const ref = match[1]!
        // a linked file's own relative images resolve against its folder first; misses there are not the bead's
        const hit = this.resolve(ref, [dir])
        if (!hit || seen.has(hit.key)) continue
        seen.add(hit.key)
        found.push({ key: hit.key, name: basename(hit.path), ref, from: file.from, at: file.at })
      }
    }
    found.sort((a, b) => b.at.localeCompare(a.at))
    return { pictures: found, missing: [...missing].filter((ref) => !refs[ref]), refs }
  }

  /**
   * a cached webp thumbnail no wider or taller than `size`, made with imagemagick; falls back
   * to the original when it cannot be made
   */
  async thumbnail(key: string, size: number): Promise<string | null> {
    const path = this.pathOf(key)
    if (!path) return null
    if (extname(path).toLowerCase() === '.gif') return path
    const out = join(this.thumbDir, `${key}-${size}.webp`)
    try {
      if (statSync(out).mtimeMs >= statSync(path).mtimeMs) return out
    } catch {
      // not made yet
    }
    // one job per thumbnail: a second request waits for the first instead of reading a half-written file
    const running = this.making.get(out)
    if (running) return running
    const job = this.make(path, out, size).finally(() => this.making.delete(out))
    this.making.set(out, job)
    return job
  }

  private readonly making = new Map<string, Promise<string>>()

  private async make(path: string, out: string, size: number): Promise<string> {
    mkdirSync(this.thumbDir, { recursive: true })
    const temp = `${out}.${process.pid}.tmp.webp`
    await this.slot()
    try {
      await new Promise<void>((resolve, reject) => {
        execFile(
          'magick',
          [`${path}[0]`, '-auto-orient', '-thumbnail', `${size}x${size}>`, '-quality', '80', temp],
          { timeout: 30_000 },
          (error) => (error ? reject(error) : resolve()),
        )
      })
      renameSync(temp, out)
      return out
    } catch {
      return path
    } finally {
      this.release()
    }
  }

  private slot(): Promise<void> {
    if (this.thumbsRunning < 3) {
      this.thumbsRunning++
      return Promise.resolve()
    }
    return new Promise((resolve) => this.thumbQueue.push(() => resolve()))
  }

  private release(): void {
    const next = this.thumbQueue.shift()
    if (next) next()
    else this.thumbsRunning--
  }
}
