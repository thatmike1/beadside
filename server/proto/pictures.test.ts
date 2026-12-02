// pictures are served only from image files under the allowed roots, by keys the index handed out
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PictureIndex } from './pictures'

function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'proto-pictures-'))
  const repo = join(base, 'repo')
  const outside = join(base, 'outside')
  mkdirSync(join(repo, 'projects/app/shots'), { recursive: true })
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(repo, 'projects/app/shots/after-wide.png'), 'png')
  writeFileSync(join(repo, 'projects/app/notes.txt'), 'text')
  writeFileSync(join(outside, 'secret.png'), 'png')
  symlinkSync(join(outside, 'secret.png'), join(repo, 'projects/app/shots/escape.png'))
  writeFileSync(join(repo, 'projects/app/report.md'), '![after](shots/after-wide.png)')
  const index = new PictureIndex([repo], [repo], join(base, 'thumbs'))
  return { repo, outside, index }
}

describe('picture index', () => {
  it('resolves a relative path, a bare name under a named folder, and a linked file’s images', () => {
    const { index } = fixture()
    expect(index.resolve('projects/app/shots/after-wide.png', [])).not.toBeNull()
    const found = index.collect([
      { from: 'comment', at: '2026-12-01', text: 'shots in projects/app/shots/ — after-wide.png looks right' },
    ])
    expect(found.pictures.map((p) => p.name)).toEqual(['after-wide.png'])
    const linked = index.collect([{ from: 'description', at: '2026-12-01', text: 'see projects/app/report.md' }])
    expect(linked.pictures[0]?.from).toBe('linked file report.md')
  })

  it('refuses traversal, files outside the roots, symlinks out, and non-images', () => {
    const { index, outside } = fixture()
    expect(index.resolve('../outside/secret.png', [])).toBeNull()
    expect(index.resolve(join(outside, 'secret.png'), [])).toBeNull()
    expect(index.resolve('projects/app/shots/escape.png', [])).toBeNull()
    expect(index.resolve('projects/app/notes.txt', [])).toBeNull()
    expect(index.pathOf('../../etc/passwd')).toBeNull()
    expect(index.pathOf('0123456789abcdef')).toBeNull()
  })
})
