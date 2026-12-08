// writes ui/src/styles/squircle.css: every rounded surface gets squircle corners in both engines.
// run it after changing a radius or a surface below: `node scripts/squircles.mjs`
//
// chromium draws them with `corner-shape: squircle`. firefox has no corner-shape (159 does not
// support it), so there the same curve is drawn two ways:
// - a filled surface is clipped to the curve with `clip-path: shape(...)`, written with
//   percentages so one rule fits any size
// - a border is painted by a 9-slice svg `border-image` whose stroke follows the curve, and the
//   background stays a plain rounded rect inside it. a circle of radius r sits inside the squircle
//   of the same r, at most 0.134 r inside it at the diagonal, so a stroke at least that thick
//   covers the gap. no clip, so shadows, focus rings and the press shadow stay whole
// the curve is chromium's `squircle`, the superellipse |x|^4 + |y|^4 = 1, drawn as one cubic per
// corner: control points 0.085 r from the corner along each edge keep it within 0.6% of r
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const K = 0.085
const out = join(dirname(fileURLToPath(import.meta.url)), '../ui/src/styles/squircle.css')

const COLORS = {
  ink: '#1e2023',
  decide: '#c2255c',
  try: '#2b7a45',
  reply: '#5f3dc4',
  soft: 'rgba(30,32,35,0.07)',
  line: 'rgba(30,32,35,0.24)',
  white: 'rgba(255,255,255,0.3)',
  glow: '#e8e2fb',
}
// the same roles in dark mode (ui/src/styles/dark.css): an svg stroke cannot read a css
// variable, so firefox gets a second set of strokes under :root[data-theme='dark']
const DARK = {
  ink: '#e8e9e4',
  decide: '#f2709c',
  try: '#62c987',
  reply: '#a896ff',
  soft: 'rgba(232,233,228,0.085)',
  line: 'rgba(232,233,228,0.26)',
  white: 'rgba(255,255,255,0.3)',
  glow: '#29223f',
}

// the quiet volumes (ui/src/styles/quiet.css) mute the lane colours, and quieter dims the ink
// too; these are the same color-mix values resolved to hex, since an svg stroke cannot mix
const QUIET = { ...COLORS, decide: '#a45d6f', try: '#587c65', reply: '#6a63a6', glow: '#ebeaee' }
const QUIET_DARK = { ...DARK, decide: '#bc8491', try: '#7ea888', reply: '#9793be', glow: '#22212b' }
const QUIETER = { ...QUIET, ink: '#3b3e42', glow: '#e0e0e3' }
const QUIETER_DARK = {
  ...DARK,
  ink: '#a9aba6',
  line: 'rgba(232,233,228,0.17)',
  decide: '#a4737e',
  try: '#6e9277',
  reply: '#8380a5',
  glow: '#1d1b25',
}

const num = (n) => Number(n.toFixed(3))

/** an svg path of the squircle inside a w x h box, inset by `a`, corner radius `r` */
function svgPath(w, h, a, r) {
  const k = K * r
  const p = [
    `M${num(a)},${num(a + r)}`,
    `C${num(a)},${num(a + k)} ${num(a + k)},${num(a)} ${num(a + r)},${num(a)}`,
    `L${num(w - a - r)},${num(a)}`,
    `C${num(w - a - k)},${num(a)} ${num(w - a)},${num(a + k)} ${num(w - a)},${num(a + r)}`,
    `L${num(w - a)},${num(h - a - r)}`,
    `C${num(w - a)},${num(h - a - k)} ${num(w - a - k)},${num(h - a)} ${num(w - a - r)},${num(h - a)}`,
    `L${num(a + r)},${num(h - a)}`,
    `C${num(a + k)},${num(h - a)} ${num(a)},${num(h - a - k)} ${num(a)},${num(h - a - r)}`,
    'Z',
  ]
  return p.join('')
}

/** the stroke a border-image slices: radius r, width bw, and an optional band inside it (a focus glow) */
function strokeSvg(r, bw, color, inner = null) {
  const s = 3 * r
  let body = `<path d='${svgPath(s, s, bw / 2, r - bw / 2)}' fill='none' stroke='${color}' stroke-width='${bw}'/>`
  if (inner) {
    const a = bw + inner.width / 2
    body = `<path d='${svgPath(s, s, a, Math.max(1, r - a))}' fill='none' stroke='${inner.color}' stroke-width='${inner.width}'/>` + body
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${s}' height='${s}' viewBox='0 0 ${s} ${s}'>${body}</svg>`
  return `url("data:image/svg+xml,${svg.replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E')}")`
}

/** a css border-image drawing the squircle stroke, in the light colours or the dark ones */
function border(r, bw, color, inner, palette = COLORS) {
  const glow = inner ? { ...inner, color: palette[inner.color] ?? inner.color } : inner
  return `${strokeSvg(r, bw, palette[color] ?? color, glow)} ${r} / ${r}px / 0 stretch`
}

/** clip-path: shape() of the squircle over the element's own box, radius r (a css length) */
function clip(r) {
  const R = typeof r === 'number' ? `${r}px` : r
  const k = typeof r === 'number' ? `${num(r * K)}px` : `calc(${r} * ${K})`
  const far = (len) => `calc(100% - ${len})`
  return [
    `shape(from 0 ${R}`,
    `curve to ${R} 0 with 0 ${k} / ${k} 0`,
    `hline to ${far(R)}`,
    `curve to 100% ${R} with ${far(k)} 0 / 100% ${k}`,
    `vline to ${far(R)}`,
    `curve to ${far(R)} 100% with 100% ${far(k)} / ${far(k)} 100%`,
    `hline to ${R}`,
    `curve to 0 ${far(R)} with ${k} 100% / 0 ${far(k)}`,
    'close)',
  ].join(', ')
}

// ---------- the surfaces ----------

// pressables: the shadow (::before) and the face with its edge (::after) are their own layers
const PRESS = ['.press', '.chip', '.primary', '.quiet-button', '.reader-tools .close', '.segmented button']
const pressRadius = [
  [PRESS.join(',\n'), 12],
  ['.press.mini', 9],
]
// pressables whose edge is not ink
const pressEdges = [
  ['.chip.lean', 'decide'],
  ['.try-mark', 'try'],
]

// filled surfaces with no border: clipped to the curve in firefox. `focus` ones are controls
// whose focus ring sits outside them, so the clip comes off while they have focus
const FILLS = [
  ['.lane', 22],
  ['.max-panel', 28],
  ['.home-group.g-wants', 22],
  ['.lane-card', 22, 'focus'],
  ['.max-group', 22],
  ['.max-line', 12, 'focus'],
  ['.card-ask', 14],
  ['.card-picture', 14],
  ['.ask,\n.try', 22],
  ['.run-check', 22],
  ['.row-picture', 10],
  ['.entry-picture', 10],
  ['.picture-grid button', 10, 'focus'],
  ['.picture-card button', 14, 'focus'],
  ['.picture-hero button', 16, 'focus'],
  ['.picture-strip button', 10, 'focus'],
  ['.run-pictures button', 16, 'focus'],
  ['.md-picture', 14],
  ['.md pre', 12],
  ['.home-icon', 10],
  ['.home-icon.hi-small', 7],
  ['.home-icon.hi-big', '0.34em'],
  ['.earlier-head', 12, 'focus'],
  ['.run-item', 10, 'focus'],
  ['.loose-open', 10, 'focus'],
  ['.strand-latest', 10, 'focus'],
  ['.strand-name', 10, 'focus'],
  ['.search-clear', 9, 'focus'],
  ['.toast-dismiss', 9, 'focus'],
  ['.toast-card', 16],
  ['.note-sent', 22],
  ['.now[data-fresh]::before', 18],
  ['.settings-close', 9, 'focus'],
  ['.reader-tools .id', 9, 'focus'],
  ['.manage-shut', 9, 'focus'],
]

// bordered surfaces: [selector, radius, stroke width, colour, focus glow, clip]. a clipped one's
// background fills the curve right up to the stroke; the settings panel and the swatches carry a
// shadow or ring outside themselves, which a clip would cut, so they keep the round background
const BORDERS = [
  ['.search input', 12, 2, 'ink', null, true],
  ['.search input:focus', 12, 2, 'ink', { width: 3, color: 'glow' }],
  ['.settings-panel', 18, 2, 'ink'],
  ['.manage-panel', 18, 2, 'ink'],
  ['.choice-option', 10, 2, 'ink', null, true],
  ['.swatch', 10, 2, 'line'],
  ['.choice-option:has(input:checked) .swatch', 10, 2, 'ink'],
  ['.lightbox-actions button,\n.lightbox-actions a', 12, 1, 'white', null, true],
  // text boxes: a quiet line at rest, ink while you type
  ['.capture input,\n.note-box textarea,\n.ask-box,\n.verdict-note textarea', 12, 1.5, 'line', null, true],
  ['.capture input:focus,\n.note-box textarea:focus,\n.ask-box:focus,\n.verdict-note textarea:focus', 12, 1.5, 'ink'],
  [':is(.date-pick, .label-add) input,\n.manage-sub input:not([type="date"])', 9, 1.5, 'line', null, true],
  [':is(.date-pick, .label-add, .manage-sub) input:focus', 9, 1.5, 'ink'],
  // the stamps a write leaves (done, sent): a thick ring in the stamp's colour
  ['.done-stamp', 14, 2.5, 'try', null, true],
  ['.sent-stamp', 14, 2.5, 'reply', null, true],
]

// selected rows and cards: a ring drawn inside a clipped surface. [selector, radius, width, colour]
// search rows lose their radius between neighbours (a rule joins them), so the row the arrows
// are on and the selected one there get theirs back at the higher specificity
const RINGS = [
  ['.lane-card.selected', 22, 2],
  ['.max-line.selected', 12, 1.5],
  ['.row.selected,\n.lane-rows .row.selected,\n.search-column .row.selected', 12, 1.5],
  ['.search-column .row.active', 12, 2, 'reply'],
  // the reader's latest update: a passage inside a hairline ring
  ['.now', 18, 1, 'soft'],
]

// surfaces that are only cards inside a container query, and plain rows outside it:
// [selector, radius, container condition]. a control inside them may show a focus ring at the
// edge, so the firefox clip comes off while focus is inside
const CONTAINED = [['.loose-row', 18, '(min-width: 1100px)']]

// ---------- the css ----------

const lines = []
const rule = (sel, body) => lines.push(`${sel} {\n${body.map((l) => `  ${l};`).join('\n')}\n}`)
const radius = (r) => (typeof r === 'number' ? `${r}px` : r)

lines.push(`/* generated by scripts/squircles.mjs: edit the lists there, then \`node scripts/squircles.mjs\`.
   every rounded surface: chromium draws squircle corners with corner-shape; firefox, which has
   no corner-shape yet, clips filled surfaces to the same curve and paints borders as a squircle
   stroke (see the script for why that keeps shadows and focus rings whole). a squircle at a
   given radius looks tighter than a circle, so the radii here are larger than round ones would be.
   radii under 6px (tags, keys, the progress bar), circles and pills keep their plain shape */`)

lines.push('\n/* ---------- the radii, in both engines ---------- */\n')
for (const [sel, r] of pressRadius) rule(sel, [`border-radius: ${r}px`])
for (const [sel, r] of FILLS) rule(sel, [`border-radius: ${radius(r)}`])
for (const [sel, r, bw] of [...BORDERS.filter(([s]) => !s.includes(':focus') && !s.includes(':has')), ...RINGS]) rule(sel, [`border-radius: ${r}px`])
// text boxes: one quiet line at rest instead of a ring outside a transparent border, so the
// stroke can follow the curve
rule('.capture input,\n.note-box textarea,\n.ask-box,\n.verdict-note textarea,\n:is(.date-pick, .label-add) input,\n.manage-sub input:not([type="date"])', [
  'border: 1.5px solid var(--line)',
  'box-shadow: none',
])
rule('.capture input:focus,\n.note-box textarea:focus,\n.ask-box:focus,\n.verdict-note textarea:focus,\n:is(.date-pick, .label-add, .manage-sub) input:focus', [
  'border-color: var(--ink)',
])

const shaped = [
  ...PRESS,
  ...PRESS.map((s) => `${s}::before`),
  ...PRESS.map((s) => `${s}::after`),
  ...FILLS.map(([s]) => s),
  ...BORDERS.map(([s]) => s).filter((s) => !s.includes(':focus') && !s.includes(':has')),
  ...RINGS.map(([s]) => s),
  ...CONTAINED.map(([s]) => s),
  '.lane-row[data-leaving] .row::after',
]
lines.push('\n/* ---------- chromium ---------- */\n')
lines.push(`@supports (corner-shape: squircle) {\n${shaped.flatMap((s) => s.split(',\n')).join(',\n')} {\n    corner-shape: squircle;\n  }\n}`)

lines.push('\n/* ---------- firefox ---------- */\n')
const ff = []
const ffRule = (sel, body) => ff.push(`  ${sel.replaceAll('\n', '\n  ')} {\n${body.map((l) => `    ${l};`).join('\n')}\n  }`)

ff.push('  /* pressables: the shadow layer is clipped to the curve, the face keeps a rounded background\n     under a squircle stroke in its edge colour */')
const pressSel = (suffix) => PRESS.map((s) => `${s}${suffix}`).join(',\n')
ffRule(pressSel('::before'), [`clip-path: ${clip(12)}`])
ffRule('.press.mini::before', [`clip-path: ${clip(9)}`])
// the face is clipped too: a round background under the stroke would leave a sliver at each
// corner where the shadow layer shows through
ffRule(pressSel('::after'), [`border-image: var(--sq-edge, ${border(12, 2, 'ink')})`, `clip-path: ${clip(12)}`])
ffRule('.press.mini::after', [`border-image: var(--sq-edge, ${border(9, 2, 'ink')})`, `clip-path: ${clip(9)}`])
for (const [sel, color] of pressEdges) ffRule(sel, [`--sq-edge: ${border(12, 2, color)}`])

ff.push('  /* filled surfaces */')
for (const [sel, r, focus] of FILLS) {
  ffRule(sel, [`clip-path: ${clip(r)}`])
  if (focus) ffRule(sel.split(',\n').map((s) => `${s}:focus-visible`).join(',\n'), ['clip-path: none'])
}

ff.push('  /* borders */')
for (const [sel, r, bw, color, inner, clipped] of BORDERS) {
  ffRule(sel, [
    `border-image: ${border(r, bw, color, inner)}`,
    ...(sel.includes(':focus') || sel === '.search input' ? ['box-shadow: none'] : []),
    ...(clipped ? [`clip-path: ${clip(r)}`] : []),
  ])
}
ff.push('  /* selected rows and cards: their ring follows the curve */')
for (const [sel, r, bw, color = 'ink'] of RINGS) {
  ffRule(sel, ['box-shadow: none', 'border: 0 solid transparent', `border-image: ${border(r, bw, color)}`, `clip-path: ${clip(r)}`])
}
ff.push('  /* cards that are cards only inside a container query */')
for (const [sel, r, cond] of CONTAINED) {
  ff.push(`  @container ${cond} {\n    ${sel} {\n      clip-path: ${clip(r)};\n    }\n  }`)
  ffRule(`${sel}:focus-within`, ['clip-path: none'])
}
ff.push('  /* the toast lifted on its soft shadow and the ones under the settings and manage panels follow the curve\n     as a drop-shadow, which reads the shape the clip or the stroke draws */')
ffRule('.toast-card', ['box-shadow: none'])
ffRule('.toast-host', ['filter: drop-shadow(0 8px 14px rgb(var(--shade) / 0.34)) drop-shadow(0 1px 1.5px rgb(var(--shade) / 0.22))'])
ffRule('.settings-panel,\n.manage-panel', ['box-shadow: none', 'filter: drop-shadow(0 18px 22px rgb(var(--shade) / 0.28))'])
ffRule('.max-panel', ['box-shadow: none'])

/** every stroke again under a root selector, in another palette */
function strokeSet(root, palette) {
  const under = (sel) => sel.split(',\n').map((s) => `${root} ${s}`).join(',\n')
  ffRule(under(pressSel('::after')), [`border-image: var(--sq-edge, ${border(12, 2, 'ink', null, palette)})`])
  ffRule(under('.press.mini::after'), [`border-image: var(--sq-edge, ${border(9, 2, 'ink', null, palette)})`])
  for (const [sel, color] of pressEdges) ffRule(under(sel), [`--sq-edge: ${border(12, 2, color, null, palette)}`])
  for (const [sel, r, bw, color, inner] of BORDERS) ffRule(under(sel), [`border-image: ${border(r, bw, color, inner, palette)}`])
  for (const [sel, r, bw, color = 'ink'] of RINGS) ffRule(under(sel), [`border-image: ${border(r, bw, color, null, palette)}`])
}
ff.push('  /* dark mode: the same strokes in the dark colours */')
strokeSet(":root[data-theme='dark']", DARK)
// quiet matches quieter too (^=), and quieter comes after it at the same specificity, so it wins.
// the light sets say not-dark, or they would outrank the dark set above
ff.push('  /* the quiet volumes: muted lane colours, and for quieter a dimmed ink */')
strokeSet(":root:not([data-theme='dark'])[data-volume^='quiet']", QUIET)
strokeSet(":root[data-theme='dark'][data-volume^='quiet']", QUIET_DARK)
strokeSet(":root:not([data-theme='dark'])[data-volume='quieter']", QUIETER)
strokeSet(":root[data-theme='dark'][data-volume='quieter']", QUIETER_DARK)

lines.push(`@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, line to 1px 1px)) {\n${ff.join('\n')}\n}`)

writeFileSync(out, lines.join('\n') + '\n')
console.log(`wrote ${out}`)
