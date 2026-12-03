// what a check hands you, shared by the reader's check card and the run-through: why it matters,
// what the agent already checked, the verdict you gave last time, when it shipped, and the kit
// itself (links, things to copy, paths, facts, qr codes, pictures). master's try card carried all
// of it; this keeps each surface's own look and adds the content
import qrcode from 'qrcode-generator'
import { useState } from 'react'
import type { KitItem, TryLastView, TryView } from '../board-types'
import { ago, fullDate } from '../format'

/** what the last verdict says, for a check that came back */
export function lastText(last: TryLastView): string {
  if (last.result === 'cant') return `you couldn’t check it${last.note ? `: ${last.note}` : ''}`
  if (last.result === 'broken') return `you found it still broken${last.note ? `: ${last.note}` : ''}`
  return 'you said it works'
}

/** "shipped 3 days ago in f6cf4df", or null when the kit gives nothing a date can be read from */
export function shippedText(kit: Pick<TryView, 'shipped' | 'commit'>, now = Date.now()): string | null {
  if (!kit.shipped) return null
  const when = ago(kit.shipped, now)
  if (!when) return null
  return `shipped ${when}${kit.commit ? ` in ${kit.commit}` : ''}`
}

/** the qr code's dark cells as one svg path, in cells; size is the side with the quiet zone */
export function qrPath(text: string, margin = 2): { size: number; d: string } {
  const qr = qrcode(0, 'M')
  // utf-8, so a link with diacritics scans as typed
  qr.addData(String.fromCharCode(...new TextEncoder().encode(text)), 'Byte')
  qr.make()
  const n = qr.getModuleCount()
  let d = ''
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) d += `M${col + margin} ${row + margin}h1v1h-1z`
    }
  }
  return { size: n + margin * 2, d }
}

/** why, what was checked, last time's verdict: the lines above the steps */
export function TryFacts({ kit }: { kit: TryView }) {
  return (
    <>
      {kit.why && <p className="try-why">{kit.why}</p>}
      {kit.last && (
        <p className={`try-last r-${kit.last.result}`} title={fullDate(kit.last.at)}>
          <b>Last time, {ago(kit.last.at)}:</b> {lastText(kit.last)}
        </p>
      )}
      {kit.verified && (
        <p className="try-verified">
          <b>Already checked:</b> {kit.verified}
        </p>
      )}
    </>
  )
}

function CopyButton({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="press mini kit-copy"
      title={`copy ${what}`}
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  )
}

function Qr({ text, label }: { text: string; label: string }) {
  let path: { size: number; d: string } | null = null
  try {
    path = qrPath(text)
  } catch {
    path = null
  }
  if (!path) return <code>{text}</code>
  return (
    <figure className="kit-qr">
      <svg viewBox={`0 0 ${path.size} ${path.size}`} role="img" aria-label={`qr code: ${label}`} shapeRendering="crispEdges">
        <rect width={path.size} height={path.size} fill="#fff" />
        <path d={path.d} fill="#000" />
      </svg>
      <figcaption>
        {label}
        <code>{text}</code>
      </figcaption>
    </figure>
  )
}

function Item({ item }: { item: KitItem }) {
  switch (item.type) {
    case 'link':
      return (
        <a href={item.href ?? item.value} target="_blank" rel="noreferrer">
          {item.value}
        </a>
      )
    case 'copy':
      return (
        <span className="kit-value">
          <code>{item.value}</code>
          <CopyButton text={item.value} what={item.label} />
        </span>
      )
    case 'path':
      return (
        <span className="kit-value">
          <code>{item.value}</code>
          <CopyButton text={item.value} what="the path" />
          {item.href && (
            <a href={item.href} target="_blank" rel="noreferrer">
              open
            </a>
          )}
        </span>
      )
    case 'qr':
      return <Qr text={item.value} label={item.label} />
    case 'image':
      return item.href ? (
        <a className="kit-image" href={item.href} target="_blank" rel="noreferrer">
          <img src={item.href} alt={item.label} loading="lazy" />
        </a>
      ) : (
        <span className="kit-value">
          <code>{item.value}</code>
          <CopyButton text={item.value} what="the picture’s path" />
        </span>
      )
    case 'spec':
      return <b className="kit-spec">{item.value}</b>
  }
}

/** the kit as a list: label, then what to open, copy, scan or look at */
export function KitList({ items }: { items: KitItem[] }) {
  if (items.length === 0) return null
  return (
    <ul className="kit">
      {items.map((item, i) => (
        <li key={i} className={`kit-${item.type}`}>
          <span className="kit-label">{item.type === 'qr' ? 'scan' : item.label || (item.type === 'image' ? 'picture' : '')}</span>
          <Item item={item} />
        </li>
      ))}
    </ul>
  )
}
