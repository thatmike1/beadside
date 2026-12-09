import { describe, expect, it } from 'vitest'
import { beadLookup, chips, remarkCodeChips } from './code-chips'

const coded = (text: string, ids: string[] = []) =>
  chips(text, beadLookup(ids))
    .filter((chip) => chip.kind !== 'text')
    .map((chip) => (chip.kind === 'bead' ? `bead:${chip.id}` : chip.value))

describe('paths, hashes and bead ids in prose', () => {
  it('codes home, relative and absolute paths, keeping the punctuation around them as prose', () => {
    expect(coded('installed ~/Applications/t3-code.AppImage = release/T3-Code-x86_64.AppImage (cmp identical).')).toEqual([
      '~/Applications/t3-code.AppImage',
      'release/T3-Code-x86_64.AppImage',
    ])
    expect(coded('backup in ~/.t3/state-backups/pre-0.1.15-1209-1632/, done')).toEqual(['~/.t3/state-backups/pre-0.1.15-1209-1632/'])
    expect(coded('see /api/issues and /tmp/x.log; then ./run.sh')).toEqual(['/api/issues', '/tmp/x.log', './run.sh'])
    expect(coded('Fix in ChatComposer.tsx on ComposerBanner.Dock, not VoiceDock.tsx:')).toEqual(['ChatComposer.tsx', 'VoiceDock.tsx'])
  })

  it('keeps a brace group, a glob and a line number inside the path', () => {
    expect(coded('cp ~/.t3/b/{statev2.sqlite,client-settings.json,keybindings.json} ~/.t3/userdata/;')).toEqual([
      '~/.t3/b/{statev2.sqlite,client-settings.json,keybindings.json}',
      '~/.t3/userdata/',
    ])
    expect(coded('shots in ~/.cache/voice-dock-0115/*-v2.png (23)')).toEqual(['~/.cache/voice-dock-0115/*-v2.png'])
    expect(coded('at ui/src/components/reader.tsx:1097.')).toEqual(['ui/src/components/reader.tsx:1097'])
  })

  it('codes dotfiles and file names with a known ending', () => {
    expect(coded('read .beadside.json and .env, then package.json')).toEqual(['.beadside.json', '.env', 'package.json'])
  })

  it('codes a commit hash with letters and digits in it', () => {
    expect(coded('from 37c1cfbe84 (pushed), sha256 ec87cb70... identical')).toEqual(['37c1cfbe84', 'ec87cb70'])
  })

  it('leaves prose that only looks like a path or a hash', () => {
    for (const prose of [
      'light/dark and and/or, 9/12/2026, w/ it, 1/3 done',
      'version 0.1.15-fork.20261209.1529 on thatmike1.dev, e.g. this',
      'between 16:32-16:35, slider 0.70-1.50, 4.6 GB',
      'built with Node.js and Next.js',
      'run /hub in the morning',
      'build 20261209, decade, facade, 1234567',
      'https://example.com/a/b.md is a link',
      'the voice at 127.0.0.1:1357',
    ]) {
      expect(coded(prose)).toEqual([])
    }
  })

  it('keeps every character of the text, in order', () => {
    const text = 'Restore: quit T3; cp ~/a/b.bak ~/a/b; rm -f ~/x/y.sqlite-wal (then 2e2573a).\n  next'
    expect(
      chips(text)
        .map((chip) => chip.value)
        .join(''),
    ).toBe(text)
  })
})

describe('bead ids', () => {
  const ids = ['repo-k2b3', 'repo-k2b3.26', 'repo-k2b3.19', 'repo-abj', 'repo-co48', 'repo-1s6']

  it('opens a full id, and a short one with a digit or a dot in it', () => {
    expect(coded('the lead checks repo-k2b3.19 and k2b3.19, then co48 and 1s6.', ids)).toEqual([
      'bead:repo-k2b3.19',
      'bead:repo-k2b3.19',
      'bead:repo-co48',
      'bead:repo-1s6',
    ])
  })

  it('leaves a short id of bare letters, and an id no bead carries', () => {
    expect(coded('abj said so; k2b3.99 is gone; repo-zzz9 too', ids)).toEqual([])
  })
})

describe('the remark plugin', () => {
  type Node = { type: string; value?: string; children?: Node[]; data?: { hProperties?: Record<string, unknown> } }
  const run = (tree: Node, ids: string[] = []) => {
    remarkCodeChips({ bead: beadLookup(ids) })(tree as never)
    return tree
  }

  it('splits text into inline code and marks bead ids for the renderer', () => {
    const tree = run({ type: 'root', children: [{ type: 'paragraph', children: [{ type: 'text', value: 'see ~/a/b.md and k2b3.26' }] }] }, ['repo-k2b3.26'])
    expect(tree.children![0]!.children).toEqual([
      { type: 'text', value: 'see ' },
      { type: 'inlineCode', value: '~/a/b.md' },
      { type: 'text', value: ' and ' },
      { type: 'inlineCode', value: 'k2b3.26', data: { hProperties: { dataBead: 'repo-k2b3.26' } } },
    ])
  })

  it('leaves links and code alone, and marks a bead id the writer already put in backticks', () => {
    const tree = run(
      {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              { type: 'link', children: [{ type: 'text', value: '~/a/b.md' }] },
              { type: 'inlineCode', value: 'repo-co48' },
              { type: 'inlineCode', value: '~/c.md' },
            ],
          },
          { type: 'code', value: '~/d.md' },
        ],
      },
      ['repo-co48'],
    )
    expect(tree.children![0]!.children).toEqual([
      { type: 'link', children: [{ type: 'text', value: '~/a/b.md' }] },
      { type: 'inlineCode', value: 'repo-co48', data: { hProperties: { dataBead: 'repo-co48' } } },
      { type: 'inlineCode', value: '~/c.md' },
    ])
    expect(tree.children![1]).toEqual({ type: 'code', value: '~/d.md' })
  })
})
