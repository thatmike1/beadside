// the picture gate and the reading of picture paths out of bead text, on a scratch tree
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { allowedPicture, picturesIn, type PictureRoots } from './pictures'

let base: string
let roots: PictureRoots
let home: string

beforeAll(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'beadside-pics-')))
  home = join(base, 'home')
  const repo = join(base, 'git', 'repo')
  const attic = join(base, 'git', 'ccChat-attic')
  for (const dir of [join(repo, 'projects', 'app', 'shots'), join(attic, 'projects', 'moved'), join(home, 'Pictures', 'Screenshots'), join(base, 'outside')]) {
    mkdirSync(dir, { recursive: true })
  }
  writeFileSync(join(repo, 'projects', 'app', 'look.png'), 'png')
  writeFileSync(join(repo, 'projects', 'app', 'shots', 'wide.png'), 'png')
  writeFileSync(join(repo, 'projects', 'app', 'report.md'), '# report\n![the page](shots/wide.png)\n<img src="../../../../outside/secret.png">')
  writeFileSync(join(repo, 'projects', 'app', 'notes.txt'), 'text')
  writeFileSync(join(attic, 'projects', 'moved', 'old.jpg'), 'jpg')
  writeFileSync(join(home, 'Pictures', 'Screenshots', 'Screenshot From 2026-01-02 03-04-05.png'), 'png')
  writeFileSync(join(base, 'outside', 'secret.png'), 'png')
  writeFileSync(join(base, 'outside', 'secret.txt'), 'text')
  symlinkSync(join(base, 'outside', 'secret.png'), join(repo, 'projects', 'app', 'escape.png'))
  symlinkSync(join(base, 'outside', 'secret.txt'), join(repo, 'projects', 'app', 'disguised.png'))
  roots = { repo, attic, all: [repo, attic, join(home, 'Pictures')] }
})

afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('allowedPicture', () => {
  it('serves an image under a root', () => {
    expect(allowedPicture(join(roots.repo, 'projects/app/look.png'), roots.all)).toBe(join(roots.repo, 'projects/app/look.png'))
  })

  it('refuses traversal, other file types, relative paths and anything outside the roots', () => {
    const refused = [
      join(roots.repo, 'projects/app/../../../../outside/secret.png'),
      join(base, 'outside', 'secret.png'),
      join(roots.repo, 'projects/app/notes.txt'),
      join(roots.repo, 'projects/app/report.md'),
      'projects/app/look.png',
      join(roots.repo, 'projects/app/missing.png'),
      join(roots.repo, 'projects/app'),
      `${join(roots.repo, 'projects/app/notes.txt')}\0.png`,
      '/etc/passwd',
      '',
      undefined,
      42,
    ]
    for (const path of refused) expect(allowedPicture(path, roots.all), String(path)).toBeNull()
  })

  it('refuses a symlink that leaves the roots or points at a non-image', () => {
    expect(allowedPicture(join(roots.repo, 'projects/app/escape.png'), roots.all)).toBeNull()
    expect(allowedPicture(join(roots.repo, 'projects/app/disguised.png'), roots.all)).toBeNull()
  })
})

describe('picturesIn', () => {
  const read = (text: string) => picturesIn([{ text, source: { kind: 'description' } }], roots, home)

  it('reads relative, absolute, home and markdown-image paths', () => {
    const found = read(
      `See projects/app/look.png and ![shot](${join(roots.repo, 'projects/app/shots/wide.png')}), ` +
        'also ~/Pictures/Screenshots/Screenshot From 2026-01-02 03-04-05.png which shows it.',
    )
    expect(found.map((p) => p.name)).toEqual(['look.png', 'wide.png', 'Screenshot From 2026-01-02 03-04-05.png'])
    expect(found.every((p) => p.via === 'bead')).toBe(true)
  })

  it('finds a repo path that moved to the attic', () => {
    expect(read('old capture: projects/moved/old.jpg').map((p) => p.path)).toEqual([join(roots.attic!, 'projects/moved/old.jpg')])
    expect(read(`was at ${join(roots.repo, 'projects/moved/old.jpg')}`).map((p) => p.path)).toEqual([join(roots.attic!, 'projects/moved/old.jpg')])
  })

  it('reads the images of a linked file and a linked folder, never one outside the roots', () => {
    const viaFile = read('the report is projects/app/report.md')
    expect(viaFile.map((p) => [p.name, p.via, p.link])).toEqual([['wide.png', 'file', 'projects/app/report.md']])
    const viaFolder = read('everything is in projects/app/ now')
    expect(viaFolder.map((p) => p.name).sort()).toEqual(['look.png', 'wide.png'])
    expect(viaFolder.every((p) => p.via === 'folder')).toBe(true)
  })

  it('lists nothing for a missing file or a path outside the roots', () => {
    expect(read(`gone: projects/app/nope.png, outside: ${join(base, 'outside', 'secret.png')}, /etc/hosts.png`)).toEqual([])
  })
})
