// writes ui/src/styles/squircle.css: every rounded surface gets squircle corners in both engines.
// run it after changing a radius or a surface below: `node scripts/squircles.mjs`
//
// chromium draws them with `corner-shape: squircle`. firefox has it only behind a pref that paints
// nothing yet (158 to 159, `layout.css.corner-shape.enabled`), so there each surface stays one
// ordinary box: its own background, border, shadow and outline, in the page's css colours, under
// a plain round radius of half the squircle's. a circle of half the radius is the nearest circle
// to a squircle's tip and sits just outside it, so the box's own paint always covers the curve.
// `clip-path` then removes the four corner tips outside the curve, and nothing else.
//
// why the clip takes only the tips: firefox snaps a box's edges to whole device pixels and does
// not snap a clip-path or an image. two drawings of one corner (a stroke over a fill, a fill
// under a clip that also runs along the straight edges) therefore sit up to half a pixel apart,
// which showed as a second corner under the border and as thin or soft edges. here the straight
// edges are the box's own and the corner curve is the clip's, so each part of the outline is
// drawn once. what makes the handover safe:
// - the curve starts OUT px outside the box, on a radius grown so its tip stays where the
//   squircle's is, and crosses the box's edge at a shallow angle. an edge snapped either way
//   moves that crossing a little along the edge and cannot leave a step
// - each cut reaches REACH px past the box around its tip, so a snapped edge cannot leak a
//   sliver, and is chamfered at the very corner so a ring close around the corner survives
// - the clip is "everything, minus four tips", so shadows, outlines and the press shadow stay
//   whole. only paint within REACH px of the box near a corner is cut, so a ring that touches
//   its surface is drawn inside it (the list at the foot), and a contact shadow goes on the
//   parent as a drop-shadow
// the curve is chromium's `squircle`, the superellipse |x|^4 + |y|^4 = 1, drawn as one cubic per
// corner: control points 0.085 r from the corner along each edge keep it within 0.6% of r
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const out = join(dirname(fileURLToPath(import.meta.url)), '../ui/src/styles/squircle.css')

const K = 0.085
/** the round radius under the clip, as a share of the squircle's */
const ROUND = 0.5
/** px outside the box where a corner curve starts */
const OUT = 0.5
/** px past the box that a corner cut removes */
const REACH = 1
/** a cubic squircle's tip sits 0.157 r in from the corner on each axis; growing the radius by
 *  this much puts a curve that starts OUT px outside back on the same tip */
const GROW = OUT / 0.157

const num = (n) => Number(n.toFixed(3))
const px = (n) => (num(n) === 0 ? '0' : `${num(n)}px`)

/** lengths along one corner cut for radius r (a number of px, or a css length such as 0.34em) */
function lengths(r) {
  if (typeof r === 'number') {
    const R = r + GROW
    return { end: px(R - OUT), ctrl: px(R * K - OUT), chamfer: px(Math.max(0, r * ROUND * 0.586 - 0.41 * REACH)) }
  }
  return {
    end: `calc(${r} + ${num(GROW - OUT)}px)`,
    ctrl: `calc(${r} * ${K} + ${num(GROW * K - OUT)}px)`,
    chamfer: `max(0px, calc(${r} * ${num(ROUND * 0.586)} - ${num(0.41 * REACH)}px))`,
  }
}

/** clip-path: the whole plane minus the four corner tips outside the squircle of radius r */
function cut(r) {
  const { end, ctrl, chamfer } = lengths(r)
  const FAR = '4000px'
  const near = (len) => len
  const far = (len) => (len === '0' ? '100%' : len.startsWith('-') ? `calc(100% + ${len.slice(1)})` : `calc(100% - ${len})`)
  const past = `-${px(REACH)}`
  const outside = `-${px(OUT)}`
  // one tip, walked from the end of the curve on the first edge round the outside to the other
  // edge and back along the curve. X and Y place a length from this corner's own edges
  const tip = (X, Y) =>
    [
      `move to ${X(end)} ${Y(past)}`,
      `line to ${X(chamfer)} ${Y(past)}`,
      `line to ${X(past)} ${Y(chamfer)}`,
      `line to ${X(past)} ${Y(end)}`,
      `line to ${X(outside)} ${Y(end)}`,
      `curve to ${X(end)} ${Y(outside)} with ${X(outside)} ${Y(ctrl)} / ${X(ctrl)} ${Y(outside)}`,
      'close',
    ].join(', ')
  return [
    `shape(evenodd from -${FAR} -${FAR}`,
    `hline to calc(100% + ${FAR})`,
    `vline to calc(100% + ${FAR})`,
    `hline to -${FAR}`,
    'close',
    tip(near, near),
    tip(far, near),
    tip(far, far),
    tip(near, far) + ')',
  ].join(', ')
}

/** the round radius a firefox box carries under its cut */
const round = (r) => (typeof r === 'number' ? px(r * ROUND) : `calc(${r} * ${ROUND})`)

// ---------- the surfaces ----------

// pressables: the shadow (::before) and the face with its edge (::after) are their own layers,
// and the button itself paints nothing, so the layers carry the corners
const PRESS = ['.press', '.chip', '.primary', '.quiet-button', '.reader-tools .close', '.segmented button']
const pressRadius = [
  [PRESS.join(',\n'), 12],
  ['.press.mini', 9],
]

// every other rounded surface: [selector, radius]. fill, border, selected ring and focus ring
// all come from the page's own rules; nothing here names a colour
const SURFACES = [
  ['.lane', 22],
  ['.max-panel', 28],
  ['.home-group.g-wants', 22],
  ['.lane-card', 22],
  ['.max-group', 22],
  ['.max-line', 12],
  ['.card-ask', 14],
  ['.card-picture', 14],
  ['.ask,\n.try', 22],
  ['.run-check', 22],
  ['.row-picture', 10],
  ['.entry-picture', 10],
  ['.picture-grid button', 10],
  ['.picture-card button', 14],
  ['.picture-hero button', 16],
  ['.picture-strip button', 10],
  ['.run-pictures button', 16],
  ['.md-picture', 14],
  ['.md pre', 12],
  ['.home-icon', 10],
  ['.home-icon.hi-small', 7],
  ['.home-icon.hi-big', '0.34em'],
  ['.earlier-head', 12],
  ['.run-item', 10],
  ['.loose-open', 10],
  ['.strand-latest', 10],
  ['.strand-name', 10],
  ['.search-clear', 9],
  ['.toast-dismiss', 9],
  ['.toast-card', 16],
  ['.note-sent', 22],
  ['.now[data-fresh]::before', 18],
  ['.settings-close', 9],
  ['.reader-tools .id', 9],
  ['.manage-shut', 9],
  // bordered
  ['.search input', 12],
  ['.settings-panel', 18],
  ['.manage-panel', 18],
  // the chips in settings. a swatched choice is a bare tile around its swatch, not a surface
  ['.choice:not(.swatched) .choice-option', 10],
  ['.swatch', 10],
  ['.lightbox-actions button,\n.lightbox-actions a', 12],
  ['.capture input,\n.note-box textarea,\n.ask-box,\n.verdict-note textarea', 12],
  [':is(.date-pick, .label-add) input,\n.manage-sub input:not([type="date"])', 9],
  ['.done-stamp', 14],
  ['.sent-stamp', 14],
  // surfaces that show a selected ring. search rows lose their radius between neighbours (a rule
  // joins them), so the row the arrows are on and the selected one there get theirs back at the
  // higher specificity
  ['.row.selected,\n.lane-rows .row.selected,\n.search-column .row.selected', 12],
  ['.search-column .row.active', 12],
  ['.now', 18],
]

// surfaces that are only cards inside a container query, and plain rows outside it:
// [selector, radius, container condition]
const CONTAINED = [['.loose-row', 18, '(min-width: 1100px)']]

// shaped in chromium only: a swatched tile shows nothing but a faint hover fill, and a firefox
// clip on it would cut the ring round its swatch, so firefox keeps the plain round radius
const UNCLIPPED = [['.choice.swatched .choice-option', 10]]

// firefox only: a ring that touches its surface from outside would lose its corners to the cut,
// so it is drawn inside the surface instead. [selector, box-shadow]
const RINGS_INSIDE = [
  ['.row.selected,\n.lane-rows .row.selected,\n.search-column .row.selected', 'inset 0 0 0 1.5px var(--ink)'],
  ['.now', 'inset 0 0 0 1px var(--rule-soft)'],
  ['.search input:focus', 'inset 0 0 0 3px var(--reply-fill)'],
  ['.lightbox-actions button,\n.lightbox-actions a', 'inset 0 0 0 1px rgba(255, 255, 255, 0.3)'],
  ['.max-panel', 'inset 0 0 0 1px var(--rule-soft), 0 40px 80px -48px rgb(var(--shade) / 0.45)'],
]

// ---------- the css ----------

const lines = []
const rule = (sel, body) => lines.push(`${sel} {\n${body.map((l) => `  ${l};`).join('\n')}\n}`)
const radius = (r) => (typeof r === 'number' ? `${r}px` : r)

lines.push(`/* generated by scripts/squircles.mjs: edit the lists there, then \`node scripts/squircles.mjs\`.
   every rounded surface: chromium draws squircle corners with corner-shape. firefox keeps each
   surface one ordinary box under a round radius of half the size, and a clip-path removes only
   the four corner tips outside the curve, so fill, border, shadow and focus ring are the box's
   own and follow the theme by themselves (see the script for why). a squircle at a given radius
   looks tighter than a circle, so the radii here are larger than round ones would be.
   radii under 6px (tags, keys, the progress bar), circles and pills keep their plain shape */`)

lines.push('\n/* ---------- the radii, in both engines ---------- */\n')
for (const [sel, r] of pressRadius) rule(sel, [`border-radius: ${r}px`])
for (const [sel, r] of SURFACES) rule(sel, [`border-radius: ${radius(r)}`])
for (const [sel, r] of UNCLIPPED) rule(sel, [`border-radius: ${radius(r)}`])
// text boxes: one quiet line at rest instead of a ring outside a transparent border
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
  ...SURFACES.map(([s]) => s),
  ...CONTAINED.map(([s]) => s),
  ...UNCLIPPED.map(([s]) => s),
  '.lane-row[data-leaving] .row::after',
]
lines.push('\n/* ---------- chromium ---------- */\n')
lines.push(`@supports (corner-shape: squircle) {\n${shaped.flatMap((s) => s.split(',\n')).join(',\n')} {\n    corner-shape: squircle;\n  }\n}`)

lines.push('\n/* ---------- firefox ---------- */\n')
const ff = []
const ffRule = (sel, body) => ff.push(`  ${sel.replaceAll('\n', '\n  ')} {\n${body.map((l) => `    ${l};`).join('\n')}\n  }`)
const each = (sel, suffix) => sel.split(',\n').map((s) => `${s}${suffix}`).join(',\n')

ff.push('  /* pressables: both layers inherit the round radius from the button and lose their corner tips */')
for (const [sel, r] of pressRadius) {
  ffRule(sel, [`border-radius: ${round(r)}`])
  ffRule(`${each(sel, '::before')},\n${each(sel, '::after')}`, [`clip-path: ${cut(r)}`])
}
ff.push('  /* every other surface */')
for (const [sel, r] of SURFACES) ffRule(sel, [`border-radius: ${round(r)}`, `clip-path: ${cut(r)}`])
ff.push('  /* cards that are cards only inside a container query */')
for (const [sel, r, cond] of CONTAINED) {
  ff.push(`  @container ${cond} {\n    ${sel} {\n      border-radius: ${round(r)};\n      clip-path: ${cut(r)};\n    }\n  }`)
}
ff.push('  /* rings that would touch their surface from outside, drawn inside it */')
for (const [sel, shadow] of RINGS_INSIDE) ffRule(sel, [`box-shadow: ${shadow}`])
ff.push('  /* the toast has a contact shadow right at its edge, so its shadows go on the parent and read the cut shape */')
ffRule('.toast-card', ['box-shadow: none'])
ffRule('.toast-host', ['filter: drop-shadow(0 8px 14px rgb(var(--shade) / 0.34)) drop-shadow(0 1px 1.5px rgb(var(--shade) / 0.22))'])

lines.push(`@supports (not (corner-shape: squircle)) and (clip-path: shape(from 0 0, line to 1px 1px)) {\n${ff.join('\n')}\n}`)

writeFileSync(out, lines.join('\n') + '\n')
console.log(`wrote ${out}`)
