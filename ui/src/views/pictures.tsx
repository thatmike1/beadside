// every picture the backlog points at, newest first: find a bead by what it looked like
import { useState } from 'react'
import { pictureUrl } from '../api'
import type { BeadSummary } from '../board-types'
import { useLightbox } from '../components/lightbox'
import { ago, plural } from '../format'
import { HomeIcon } from '../home-mark'
import type { Model } from '../model'

export function PicturesView({ model }: { model: Model }) {
  const [scope, setScope] = useState<'open' | 'all'>('all')
  const lightbox = useLightbox()
  const beads = model.board.beads
    .filter((b) => b.pictureTotal > 0 && (scope === 'all' || b.status !== 'closed'))
    .sort((a, b) => (b.pictures[0]?.at ?? '').localeCompare(a.pictures[0]?.at ?? ''))
  const total = beads.reduce((n, b) => n + b.pictureTotal, 0)
  return (
    <div className="pictures-view">
      <header className="section-head wide">
        <h1>Pictures</h1>
        <p className="takeaway">
          {plural(total, 'picture')} across {plural(beads.length, 'bead')}, newest first. Click one to look closer, then open its bead.
        </p>
        <div className="segmented">
          <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
            Every bead
          </button>
          <button type="button" className={scope === 'open' ? 'on' : ''} onClick={() => setScope('open')}>
            Open beads only
          </button>
        </div>
      </header>
      <div className="picture-wall">
        {beads.map((bead) => (
          <PictureGroup key={bead.id} bead={bead} model={model} onShow={(i) => lightbox.show(bead.pictures, i, bead.title, bead.id)} />
        ))}
      </div>
    </div>
  )
}

function PictureGroup({ bead, model, onShow }: { bead: BeadSummary; model: Model; onShow: (index: number) => void }) {
  const home = model.homeOf(bead.id)
  const first = bead.pictures[0]!
  return (
    <figure className={`picture-card ${bead.status === 'closed' ? 'is-closed' : ''}`}>
      <p className="picture-where">
        {home ? (
          <span className="picture-home" style={{ color: home.mark.color }}>
            <HomeIcon mark={home.mark} size="small" />
            <span className="picture-home-name">{home.title}</span>
          </span>
        ) : (
          <span className="picture-home" />
        )}
        <span className="picture-when">
          {ago(first.at)}
          {bead.status === 'closed' ? ', done' : ''}
        </span>
      </p>
      <button type="button" onClick={() => onShow(0)}>
        <img src={pictureUrl(first.key, 480)} alt={first.name} loading="lazy" />
        {bead.pictureTotal > 1 && <span className="row-picture-count">{bead.pictureTotal}</span>}
      </button>
      <figcaption>{bead.title}</figcaption>
    </figure>
  )
}
