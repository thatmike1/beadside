// bare paths, commit hashes and bead ids in stored text show as code, the way the writer would
// have marked them with backticks. the stored text never changes; only what the reader draws.
// a bead id that names a bead in the backlog becomes a chip that opens it

export type Chip =
  | { kind: 'text'; value: string }
  | { kind: 'code'; value: string }
  | { kind: 'bead'; value: string; id: string }

/** the bead a word names, or undefined when it names none */
export type BeadLookup = (word: string) => string | undefined

// extensions a file named in prose carries. a name with any other ending (a version, a domain,
// `e.g.`) stays prose
const EXT =
  /\.(?:tsx?|jsx?|mjs|cjs|jsonl?|mdx?|s?css|html?|py|sh|bash|sqlite3?|db|ya?ml|toml|txt|log|lock|png|jpe?g|gif|svg|webp|mp4|webm|csv|service|timer|conf|ini|env|appimage|go|rs|sql|patch|diff|bak|zip|gz|tar)$/i

// framework names read as files (Node.js, Next.js); prose names them, nobody means a file
const FRAMEWORK = /^(?:[A-Z][a-z]+|node|next|vue|nuxt|three|d3|chart|express)\.js$/

// what a path is made of: word characters, the usual punctuation in file names, globs, and
// brace groups as a shell expands them (`{a.json,b.json}`)
const PATHLIKE = /^(?:[\w.@%+=*~/-]|\{[^}\s/]*\})+$/

const LEADING = /^[(["'“‘<]+/
const TRAILING = /[)\]"'”’>.,;:!?]+$/

function isPath(core: string): boolean {
  const word = core.replace(/:\d+(?::\d+)?$/, '')
  if (!PATHLIKE.test(word) || word.includes('//')) return false
  const parts = word.split('/')
  const last = parts.at(-1) || parts.at(-2) || ''
  if (/^(?:~|\.\.?)\//.test(word)) return word.length > word.indexOf('/') + 1
  if (word.startsWith('/')) {
    const segments = parts.filter(Boolean)
    return segments.length >= 2 || EXT.test(last)
  }
  if (word.includes('/')) {
    if (parts.some((part, i) => !part && i < parts.length - 1)) return false
    if (EXT.test(last)) return true
    return word.endsWith('/') && parts.length >= 3
  }
  if (FRAMEWORK.test(word)) return false
  // a bare file name, or a dotfile such as `.env` or `.beads`
  return (/^[\w@+-][\w.@+-]*$/.test(word) && EXT.test(word)) || /^\.[A-Za-z][\w-]+(?:\.[\w-]+)*$/.test(word)
}

function isHash(core: string): boolean {
  return /^[0-9a-f]{7,40}$/.test(core) && /\d/.test(core) && /[a-f]/.test(core)
}

/** splits one run of prose into text and the paths, hashes and bead ids inside it */
export function chips(text: string, bead?: BeadLookup): Chip[] {
  const out: Chip[] = []
  const push = (chip: Chip) => {
    if (!chip.value) return
    const last = out.at(-1)
    if (chip.kind === 'text' && last?.kind === 'text') last.value += chip.value
    else out.push(chip)
  }
  for (const piece of text.split(/(\s+)/)) {
    if (!piece || /^\s+$/.test(piece)) {
      push({ kind: 'text', value: piece })
      continue
    }
    const lead = LEADING.exec(piece)?.[0] ?? ''
    let core = piece.slice(lead.length)
    const trail = TRAILING.exec(core)?.[0] ?? ''
    core = core.slice(0, core.length - trail.length)
    const id = core ? bead?.(core) : undefined
    if (id) {
      push({ kind: 'text', value: lead })
      push({ kind: 'bead', value: core, id })
      push({ kind: 'text', value: trail })
    } else if (core && (isPath(core) || isHash(core))) {
      push({ kind: 'text', value: lead })
      push({ kind: 'code', value: core })
      push({ kind: 'text', value: trail })
    } else {
      push({ kind: 'text', value: piece })
    }
  }
  return out
}

/**
 * a lookup over the backlog's ids: a full id, or the short form after the repo prefix
 * (`k2b3.26` for `repo-k2b3.26`). a short form counts only with a digit or a dot in it, since
 * three or four bare letters (`abj`) are as likely a word as an id
 */
export function beadLookup(ids: Iterable<string>): BeadLookup {
  const all = new Set(ids)
  const prefixes = new Map<string, number>()
  for (const id of all) {
    const base = id.replace(/(?:\.\d+)+$/, '')
    const cut = base.lastIndexOf('-')
    if (cut > 0) prefixes.set(base.slice(0, cut), (prefixes.get(base.slice(0, cut)) ?? 0) + 1)
  }
  const prefix = [...prefixes].sort((a, b) => b[1] - a[1])[0]?.[0]
  return (word) => {
    if (all.has(word)) return word
    if (!prefix || !/^[a-z0-9]{3,8}(?:\.\d+)*$/.test(word) || !/[\d.]/.test(word)) return undefined
    const full = `${prefix}-${word}`
    return all.has(full) ? full : undefined
  }
}

interface MdNode {
  type: string
  value?: string
  children?: MdNode[]
  data?: { hProperties?: Record<string, unknown> }
}

// prose inside these is already what its writer meant: a link's text, code, raw html shown as text
const LEAVE = new Set(['inlineCode', 'code', 'link', 'linkReference', 'definition', 'image', 'imageReference', 'html'])

const beadCode = (value: string, id: string): MdNode => ({ type: 'inlineCode', value, data: { hProperties: { dataBead: id } } })

/** the remark side: text nodes split into text and inline code, bead ids marked for the renderer */
export function remarkCodeChips(options: { bead?: BeadLookup } = {}) {
  const walk = (node: MdNode) => {
    if (!node.children) return
    node.children = node.children.flatMap((child): MdNode[] => {
      if (child.type === 'inlineCode') {
        const id = child.value ? options.bead?.(child.value.trim()) : undefined
        return [id ? beadCode(child.value!, id) : child]
      }
      if (LEAVE.has(child.type)) return [child]
      if (child.type !== 'text' || !child.value) {
        walk(child)
        return [child]
      }
      return chips(child.value, options.bead).map((chip) =>
        chip.kind === 'text'
          ? { type: 'text', value: chip.value }
          : chip.kind === 'bead'
            ? beadCode(chip.value, chip.id)
            : { type: 'inlineCode', value: chip.value },
      )
    })
  }
  return (tree: MdNode) => walk(tree)
}
