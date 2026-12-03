// the built css is what runs, and the build's minifier (lightningcss, vite's default) drops a
// `translate`, `rotate` or `scale` from any rule that also sets `transform`, even when the two sit
// in separate rules for the same selector or in a keyframe. the dev server serves the source as
// written, so nothing shows until the build: the toast hung right by half its width. this minifies
// the stylesheets in the order main.tsx loads them and checks every one of those properties made
// it through
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'lightningcss'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const INDIVIDUAL = ['translate', 'rotate', 'scale'] as const

function sheets(): { name: string; css: string }[] {
  const main = readFileSync(join(here, 'main.tsx'), 'utf8')
  return [...main.matchAll(/^import '\.\/(.+\.css)'/gm)].map((m) => ({ name: m[1]!, css: readFileSync(join(here, m[1]!), 'utf8') }))
}

const normalSelector = (selector: string) =>
  selector
    .replace(/['"]/g, '')
    .replace(/\s+/g, '')
    .replace(/^from$/, '0%')
    .replace(/^to$/, '100%')
    .toLowerCase()

/** every (selector, property) a stylesheet declares, at any depth, with the property's values */
function declarations(css: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const stack: string[] = []
  let buffer = ''
  for (const ch of text) {
    if (ch === '{') {
      stack.push(buffer.trim())
      buffer = ''
    } else if (ch === '}') {
      const selector = stack.pop() ?? ''
      if (!selector.startsWith('@')) {
        for (const decl of buffer.split(';')) {
          const colon = decl.indexOf(':')
          if (colon < 0) continue
          const property = decl.slice(0, colon).trim()
          if (!(INDIVIDUAL as readonly string[]).includes(property)) continue
          for (const one of selector.split(',')) {
            const key = `${normalSelector(one)} ${property}`
            if (!out.has(key)) out.set(key, new Set())
            out.get(key)!.add(decl.slice(colon + 1).trim())
          }
        }
      }
      buffer = ''
    } else if (ch === ';' && stack.length === 0) {
      buffer = ''
    } else {
      buffer += ch
    }
  }
  return out
}

describe('the built css keeps translate, rotate and scale', () => {
  it('drops none of them in the minified bundle', () => {
    const all = sheets()
    expect(all.length).toBeGreaterThan(5)
    const source = all.map((s) => s.css).join('\n')
    const built = transform({ filename: 'bundle.css', code: Buffer.from(source), minify: true }).code.toString()
    const before = declarations(source)
    const after = declarations(built)
    const lost = [...before.keys()].filter((key) => !after.has(key))
    expect(lost, `the minifier dropped: ${lost.join('; ')}`).toEqual([])
  })

  it('catches the case it guards against', () => {
    const built = transform({ filename: 'x.css', code: Buffer.from('.a{translate:-50% 0;transform:translateY(4px)}'), minify: true }).code.toString()
    expect(declarations(built).has('.a translate')).toBe(false)
  })
})
