// pictures a bead points at: image paths named in its text and in the markdown or html files it
// links, resolved to local files. nothing here serves a byte that is not an image under one of
// the picture roots; `allowedPicture` is the only door and `/img` calls nothing else.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'

export const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

const IMAGE_END = /\.(?:png|jpe?g|webp|gif|avif)\b/gi
const LINKED_FILE = /(?:~\/|\/)?[\w@.+-]+(?:\/[\w@.+-]+)+\.(?:md|html?)\b/gi
const PATHISH = /(?:~\/|\/)?[\w@.+-]+(?:\/[\w@.+-]+)+\/?/g
const MAX_LINKED_BYTES = 600_000
const MAX_LINKED_FILES = 4
const MAX_PER_LINKED_FILE = 8
const MAX_CONTEXT_DIRS = 10

export interface Picture {
  /** the real file, already checked against the roots */
  path: string
  /** the reference as the bead wrote it */
  ref: string
  /** the file's name, for a caption */
  name: string
  /** `description`, `notes`, `comment` or `linked` */
  from: 'description' | 'notes' | 'comment' | 'linked' | 'kit'
  /** the comment the reference sits in */
  commentId?: string
  /** when the reference was written: the comment's time, else the bead's creation */
  at: string
  /** the linked file the picture was found in, repo-relative where it can be */
  via?: string
}

export interface MissingPicture {
  ref: string
  /** `gone`: nothing at that path here. `outside`: the file exists but not under a picture root */
  why: 'gone' | 'outside'
}

export interface BeadPictures {
  pictures: Picture[]
  missing: MissingPicture[]
}

export interface TextPart {
  from: Picture['from']
  text: string
  at: string
  commentId?: string
}

/** the folders pictures may be served from, each as its real path with a trailing separator */
export class PictureRoots {
  readonly roots: string[]
  /** where relative references are tried first: the repo, then the attic beside it */
  readonly bases: string[]
  readonly home: string
  private readonly real: string[]

  constructor(repo: string, home = homedir(), extra?: string[]) {
    this.home = home
    const attic = join(dirname(repo), 'ccChat-attic')
    this.bases = [repo, attic]
    this.roots = extra ?? [repo, attic, join(home, 'Pictures'), join(home, '.t3', 'userdata', 'attachments')]
    this.real = this.roots.flatMap((root) => {
      try {
        return [realpathSync(root) + sep]
      } catch {
        return []
      }
    })
  }

  /**
   * the real path of an image under one of the roots, or null. symlinks and `..` are resolved
   * first, so a path that only looks like it sits under a root is refused.
   */
  allowed(path: string): string | null {
    if (typeof path !== 'string' || !path || path.includes('\0') || !isAbsolute(path)) return null
    if (!(extname(path).toLowerCase() in IMAGE_EXTENSIONS)) return null
    let real: string
    try {
      real = realpathSync(path)
    } catch {
      return null
    }
    if (!(extname(real).toLowerCase() in IMAGE_EXTENSIONS)) return null
    if (!this.real.some((root) => real.startsWith(root))) return null
    try {
      if (!statSync(real).isFile()) return null
    } catch {
      return null
    }
    return real
  }

  /** whether an existing path sits under a root, whatever its kind */
  private inside(path: string): string | null {
    try {
      const real = realpathSync(path)
      return this.real.some((root) => real.startsWith(root) || real + sep === root) ? real : null
    } catch {
      return null
    }
  }

  /** every absolute path a written reference could mean, most literal first */
  candidates(ref: string, contextDirs: readonly string[] = []): string[] {
    let clean = ref.trim().replace(/^file:\/\//, '')
    try {
      if (/%[0-9a-f]{2}/i.test(clean)) clean = decodeURIComponent(clean)
    } catch {
      // not an encoded path
    }
    if (!clean || /^[a-z][a-z0-9+.-]*:\/\//i.test(clean)) return []
    if (clean.startsWith('~/')) return [join(this.home, clean.slice(2))]
    if (isAbsolute(clean)) {
      const out = [clean]
      // a file that moved to the attic keeps its repo-relative path there
      const [repo, attic] = this.bases
      if (repo && attic && clean.startsWith(repo + sep)) out.push(join(attic, clean.slice(repo.length + 1)))
      return out
    }
    const relative = clean.replace(/^\.\//, '')
    return [...this.bases, ...contextDirs].map((base) => resolve(base, relative))
  }

  /** an existing directory or a file's directory under the repo or the attic, for relative references */
  contextDir(ref: string): string | null {
    for (const candidate of this.candidates(ref)) {
      const real = this.inside(candidate)
      if (!real) continue
      try {
        return statSync(real).isDirectory() ? real : dirname(real)
      } catch {
        // gone between the two looks
      }
    }
    return null
  }

  /** a linked markdown or html file under the repo or the attic, small enough to read */
  linkedFile(ref: string): string | null {
    for (const candidate of this.candidates(ref)) {
      const real = this.inside(candidate)
      if (!real || !this.bases.some((base) => real.startsWith(base + sep))) continue
      try {
        const stat = statSync(real)
        if (stat.isFile() && stat.size <= MAX_LINKED_BYTES) return real
      } catch {
        // gone
      }
    }
    return null
  }

  /** a path as the reader should see it: repo-relative, `~/…`, or as it is */
  display(path: string): string {
    for (const base of this.bases) if (path.startsWith(base + sep)) return path.slice(base.length + 1)
    return path.startsWith(this.home + sep) ? `~/${path.slice(this.home.length + 1)}` : path
  }
}

const OPENERS = '`"\'()<>[]|\n\t'

/**
 * every way the text before an image extension could be a path: back to the nearest delimiter
 * (a screenshot name has spaces, so a backtick or quote bounds it), back to a `~/` or `/home/`
 * on the same line, and back to the nearest space. longest first.
 */
export function imageRefs(text: string): string[][] {
  const out: string[][] = []
  for (const match of text.matchAll(IMAGE_END)) {
    const end = match.index + match[0].length
    const lineStart = Math.max(text.lastIndexOf('\n', match.index) + 1, end - 400)
    const line = text.slice(lineStart, end)
    const options: string[] = []
    let delimited = 0
    for (let i = line.length - 1; i >= 0; i -= 1) {
      if (OPENERS.includes(line[i]!)) {
        delimited = i + 1
        break
      }
    }
    options.push(line.slice(delimited))
    for (const marker of ['~/', '/home/', '/mnt/']) {
      const at = line.lastIndexOf(marker)
      if (at >= 0) options.push(line.slice(at))
    }
    const space = Math.max(line.lastIndexOf(' '), line.lastIndexOf(' '))
    options.push(line.slice(Math.max(space + 1, delimited)))
    const unique = [...new Set(options.map((option) => option.trim().replace(/^[:;,=*]+/, '').trim()).filter(Boolean))]
    unique.sort((a, b) => b.length - a.length)
    if (unique.length) out.push(unique)
  }
  return out
}

/** resolves what a bead says about pictures; holds a small cache of linked files it has read */
export class PictureFinder {
  private readonly linked = new Map<string, { mtime: number; refs: string[] }>()

  constructor(readonly roots: PictureRoots) {}

  find(parts: readonly TextPart[]): BeadPictures {
    const pictures: Picture[] = []
    const missing = new Map<string, MissingPicture>()
    const seen = new Set<string>()
    const all = parts.map((part) => part.text).join('\n')

    // folders the bead talks about, so a later `shots/wide.png` can be read against a project folder named earlier
    const context: string[] = []
    for (const match of all.matchAll(PATHISH)) {
      if (context.length >= MAX_CONTEXT_DIRS) break
      const dir = this.roots.contextDir(match[0])
      if (!dir) continue
      for (const candidate of [dir, dirname(dir), dirname(dirname(dir))]) {
        if (this.roots.bases.some((base) => candidate.startsWith(base + sep)) && !context.includes(candidate)) context.push(candidate)
      }
    }

    const take = (options: string[], part: TextPart, extra: string[], via?: string): boolean => {
      let outside = false
      for (const ref of options) {
        for (const candidate of this.roots.candidates(ref, [...extra, ...context])) {
          const real = this.roots.allowed(candidate)
          if (real) {
            if (seen.has(real)) return true
            seen.add(real)
            pictures.push({
              path: real,
              ref,
              name: real.slice(real.lastIndexOf(sep) + 1),
              from: via ? 'linked' : part.from,
              at: part.at,
              ...(part.commentId ? { commentId: part.commentId } : {}),
              ...(via ? { via: this.roots.display(via) } : {}),
            })
            return true
          }
          if (existsSync(candidate)) outside = true
        }
      }
      // only a reference that reads as a path is worth reporting; a bare `plan.png` in prose is not
      const shortest = options[options.length - 1]!
      if (!via && (shortest.includes('/') || outside) && !missing.has(shortest)) {
        missing.set(shortest, { ref: shortest, why: outside ? 'outside' : 'gone' })
      }
      return false
    }

    for (const part of parts) {
      for (const options of imageRefs(part.text)) take(options, part, [])
    }

    // files the bead links: a report page or a readme often holds the screenshots
    let files = 0
    for (const part of parts) {
      for (const match of part.text.matchAll(LINKED_FILE)) {
        if (files >= MAX_LINKED_FILES) break
        const file = this.roots.linkedFile(match[0])
        if (!file) continue
        files += 1
        let taken = 0
        for (const ref of this.linkedRefs(file)) {
          if (taken >= MAX_PER_LINKED_FILE) break
          if (take([ref], part, [dirname(file)], file)) taken += 1
        }
      }
    }

    pictures.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    return { pictures, missing: [...missing.values()].filter((entry) => !pictures.some((picture) => picture.ref === entry.ref)) }
  }

  /** image sources inside a markdown or html file: `![](…)`, `<img src>`, and bare paths */
  private linkedRefs(file: string): string[] {
    let mtime = 0
    try {
      mtime = statSync(file).mtimeMs
    } catch {
      return []
    }
    const cached = this.linked.get(file)
    if (cached && cached.mtime === mtime) return cached.refs
    let text = ''
    try {
      text = readFileSync(file, 'utf8')
    } catch {
      return []
    }
    const refs: string[] = []
    const add = (ref: string | undefined) => {
      const clean = ref?.trim().split(/[?#]/)[0]
      if (clean && !refs.includes(clean) && extname(clean).toLowerCase() in IMAGE_EXTENSIONS) refs.push(clean)
    }
    for (const match of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?/g)) add(match[1])
    for (const match of text.matchAll(/<(?:img|source)\b[^>]*?\bsrc(?:set)?\s*=\s*["']([^"'\s]+)/gi)) add(match[1])
    for (const match of text.matchAll(/url\(\s*["']?([^"')\s]+)/gi)) add(match[1])
    this.linked.set(file, { mtime, refs })
    return refs
  }
}

const THUMB_WIDTHS = [360, 720, 1440] as const

/**
 * small copies of big screenshots, made once with imagemagick and kept under the user's cache
 * folder. the source is always a path `allowed` returned; a failure answers null and the caller
 * serves the original.
 */
export class Thumbnailer {
  private readonly dir: string
  private readonly pending = new Map<string, Promise<string | null>>()
  private running = 0
  private readonly queue: (() => void)[] = []

  constructor(dir = join(homedir(), '.cache', 'beadside-proto-a', 'thumbs')) {
    this.dir = dir
  }

  static width(raw: string | undefined): number | null {
    const wanted = Number(raw)
    if (!Number.isFinite(wanted) || wanted <= 0) return null
    return THUMB_WIDTHS.find((width) => width >= wanted) ?? null
  }

  async thumb(real: string, width: number): Promise<string | null> {
    let stat
    try {
      stat = statSync(real)
    } catch {
      return null
    }
    // a small file is its own thumbnail
    if (stat.size < 120_000) return null
    const key = createHash('sha1').update(`${real}\n${stat.mtimeMs}\n${stat.size}\n${width}`).digest('hex')
    const out = join(this.dir, `${key}.webp`)
    if (existsSync(out)) return out
    const waiting = this.pending.get(out)
    if (waiting) return waiting
    const job = this.slot().then(
      () =>
        new Promise<string | null>((done) => {
          mkdirSync(this.dir, { recursive: true })
          execFile(
            'magick',
            [`${real}[0]`, '-auto-orient', '-thumbnail', `${width}x${width * 2}>`, '-quality', '80', `webp:${out}`],
            { timeout: 20_000 },
            (error) => {
              this.release()
              this.pending.delete(out)
              done(error || !existsSync(out) ? null : out)
            },
          )
        }),
    )
    this.pending.set(out, job)
    return job
  }

  private slot(): Promise<void> {
    if (this.running < 3) {
      this.running += 1
      return Promise.resolve()
    }
    return new Promise((go) => this.queue.push(go))
  }

  private release(): void {
    const next = this.queue.shift()
    if (next) next()
    else this.running -= 1
  }
}
