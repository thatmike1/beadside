// pictures a bead points at: image paths named in its description, notes and comments, images
// inside the markdown and html files it links, and the screenshots in a folder it links. every
// path passes one gate, `allowedPicture`, before it is listed or served: an image extension, and
// a real path (symlinks followed) under one of the picture roots.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, resolve, sep } from 'node:path'

/** what may be served, by extension; svg is left out because it can carry script */
export const PICTURE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
}

export interface PictureRoots {
  /** the beads repo; relative paths in a bead are read against it */
  repo: string
  /** where bulk files moved to, at the same relative paths; null when there is no such checkout */
  attic: string | null
  /** every directory a picture may be served from, as real paths */
  all: string[]
}

function realDir(path: string): string | null {
  try {
    const real = realpathSync(path)
    return statSync(real).isDirectory() ? real : null
  } catch {
    return null
  }
}

/**
 * the directories pictures may come from: the repo, its attic beside it (`ccChat-attic`), the
 * user's Pictures and T3's attachments. a root that does not exist is dropped
 */
export function pictureRoots(repo: string, home: string = homedir()): PictureRoots {
  const repoReal = realDir(repo) ?? resolve(repo)
  const attic = realDir(join(dirname(repoReal), 'ccChat-attic'))
  const extra = [join(home, 'Pictures'), join(home, '.t3', 'userdata', 'attachments')].map(realDir)
  return { repo: repoReal, attic, all: [repoReal, attic, ...extra].filter((dir): dir is string => dir !== null) }
}

const isPictureName = (path: string): boolean => extname(path).toLowerCase() in PICTURE_TYPES

/**
 * the one gate: returns the real path when `path` is an absolute path to an existing image file
 * whose real location is inside a root, otherwise null. `..` segments and symlinks are resolved
 * before the root check, so neither can lead out
 */
export function allowedPicture(path: unknown, roots: readonly string[]): string | null {
  if (typeof path !== 'string' || !path || path.includes('\0') || !isAbsolute(path)) return null
  if (!isPictureName(path)) return null
  let real: string
  try {
    real = realpathSync(path)
  } catch {
    return null
  }
  // a symlink named x.png may point at anything; the target has to be an image too
  if (!isPictureName(real)) return null
  if (!roots.some((root) => real.startsWith(root + sep))) return null
  try {
    if (!statSync(real).isFile()) return null
  } catch {
    return null
  }
  return real
}

/** where in the bead a picture was named */
export interface PictureSource {
  kind: 'description' | 'notes' | 'comment' | 'check'
  /** the comment's time, for `comment` */
  at?: string
}

export interface Picture {
  /** real absolute path; the ui hands it back to /api/pic */
  path: string
  name: string
  /** named in the bead itself, found inside a file the bead links, or sitting in a folder it links */
  via: 'bead' | 'file' | 'folder'
  /** the linked file or folder, relative to its root, for `file` and `folder` */
  link: string | null
  source: PictureSource
}

export interface PictureText {
  text: string
  source: PictureSource
}

// a path-like run: an optional ~/, / or ./ start, then segments. segments after the first may
// hold spaces ("Screenshot From 2026-01-02 03-04-05.png"), so a match can run past the path into
// the sentence; `variants` trims it back word by word
const PATH_TOKEN = /(?:~\/|\.{1,2}\/|\/)?[\w@.+-]+(?:\/[\w@.+ -]*[\w@.+-])+\/?|[\w@+-][\w@.+-]*\.(?:png|jpe?g|webp|gif|avif)\b/gi
const MAX_PER_BEAD = 40
const MAX_PER_FILE = 12
const MAX_PER_FOLDER = 8
const MAX_LINKED_FILE_BYTES = 1_500_000
const SHOT_DIRS = ['', 'shots', 'screenshots']

/** the token and its shorter readings, cut at each space from the right */
function variants(token: string): string[] {
  const out: string[] = []
  let current = token.replace(/[.,;:]+$/, '')
  for (let i = 0; i < 6 && current; i += 1) {
    out.push(current)
    const cut = current.lastIndexOf(' ')
    if (cut <= 0) break
    current = current.slice(0, cut).replace(/[.,;:]+$/, '')
  }
  return out
}

/** the absolute paths a written path may mean: itself, or under the repo and then the attic */
function candidates(written: string, roots: PictureRoots, home: string): string[] {
  let path = written
  if (path.startsWith('~/')) path = join(home, path.slice(2))
  if (isAbsolute(path)) {
    const out = [path]
    // a repo path whose file moved to the attic keeps its relative path there
    if (roots.attic && path.startsWith(roots.repo + sep)) out.push(join(roots.attic, path.slice(roots.repo.length + 1)))
    return out
  }
  const out = [join(roots.repo, path)]
  if (roots.attic) out.push(join(roots.attic, path))
  return out
}

function relativeToRoot(path: string, roots: PictureRoots): string {
  for (const root of roots.all) if (path.startsWith(root + sep)) return path.slice(root.length + 1)
  return path
}

/** a real path inside the repo or the attic, the only places a linked file or folder is read from */
function insideRepo(path: string, roots: PictureRoots): string | null {
  let real: string
  try {
    real = realpathSync(path)
  } catch {
    return null
  }
  const homes = [roots.repo, roots.attic].filter((dir): dir is string => dir !== null)
  return homes.some((root) => real.startsWith(root + sep)) ? real : null
}

/** image paths written inside a markdown or html file, as real allowed paths */
function picturesInFile(file: string, roots: PictureRoots, home: string): string[] {
  let body: string
  try {
    if (statSync(file).size > MAX_LINKED_FILE_BYTES) return []
    body = readFileSync(file, 'utf8')
  } catch {
    return []
  }
  const out: string[] = []
  const ref = /(?:src=["']|\]\(|url\(["']?)([^"')\s]+\.(?:png|jpe?g|webp|gif|avif))/gi
  for (const match of body.matchAll(ref)) {
    const written = match[1]!
    if (/^[a-z]+:\/\//i.test(written)) continue
    const path = written.startsWith('~/') ? join(home, written.slice(2)) : resolve(dirname(file), written)
    const real = allowedPicture(path, roots.all)
    if (real && !out.includes(real)) out.push(real)
    if (out.length >= MAX_PER_FILE) break
  }
  return out
}

/** the images sitting in a folder and in its shots or screenshots subfolder, newest first */
function picturesInFolder(folder: string, roots: PictureRoots): string[] {
  const found: { path: string; mtime: number }[] = []
  for (const sub of SHOT_DIRS) {
    const dir = sub ? join(folder, sub) : folder
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names) {
      if (!isPictureName(name)) continue
      const real = allowedPicture(join(dir, name), roots.all)
      if (!real) continue
      try {
        found.push({ path: real, mtime: statSync(real).mtimeMs })
      } catch {
        // gone between the listing and the stat
      }
    }
  }
  found.sort((a, b) => b.mtime - a.mtime)
  return found.slice(0, MAX_PER_FOLDER).map((entry) => entry.path)
}

/**
 * every picture the texts point at, in the order given (callers pass the newest text first, so
 * the first picture is the one closest to the bead's latest state). pictures named in the bead
 * come before those found through a linked file, and those before a linked folder's
 */
export function picturesIn(texts: readonly PictureText[], roots: PictureRoots, home: string = homedir()): Picture[] {
  const direct: Picture[] = []
  const viaFile: Picture[] = []
  const viaFolder: Picture[] = []
  const seen = new Set<string>()
  const visited = new Set<string>()
  const add = (list: Picture[], path: string, via: Picture['via'], link: string | null, source: PictureSource) => {
    if (seen.has(path)) return
    seen.add(path)
    list.push({ path, name: basename(path), via, link, source })
  }

  for (const { text, source } of texts) {
    if (!text) continue
    for (const match of text.matchAll(PATH_TOKEN)) {
      let settled = false
      for (const written of variants(match[0])) {
        const ext = extname(written).toLowerCase()
        const kind = ext in PICTURE_TYPES ? 'picture' : ext === '.md' || ext === '.html' ? 'file' : ext === '' ? 'folder' : null
        if (!kind) continue
        // a bare word is not a folder link; a folder has to be written as a path
        if (kind === 'folder' && !written.replace(/\/$/, '').includes('/')) continue
        for (const candidate of candidates(written, roots, home)) {
          if (kind === 'picture') {
            const real = allowedPicture(candidate, roots.all)
            if (!real) continue
            add(direct, real, 'bead', null, source)
            settled = true
            break
          }
          const real = insideRepo(candidate, roots)
          if (!real) continue
          let isDir: boolean
          try {
            isDir = statSync(real).isDirectory()
          } catch {
            continue
          }
          if ((kind === 'folder') !== isDir) continue
          settled = true
          if (visited.has(real)) break
          visited.add(real)
          const link = relativeToRoot(real, roots)
          if (isDir) for (const path of picturesInFolder(real, roots)) add(viaFolder, path, 'folder', link, source)
          else for (const path of picturesInFile(real, roots, home)) add(viaFile, path, 'file', link, source)
          break
        }
        if (settled) break
      }
    }
  }
  return [...direct, ...viaFile, ...viaFolder].slice(0, MAX_PER_BEAD)
}
