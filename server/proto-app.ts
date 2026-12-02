// prototype c: the wall of latest words. a read-only http app over one beads repo. every read
// comes from one cached `bd export`; every write route goes through BeadsClient, whose
// read-only guard refuses it before anything spawns, and answers "prototype: not saved".
import { existsSync, readFileSync, statSync } from 'node:fs'
import sharp from 'sharp'
import { extname } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import type { HumanIdentity } from './authors'
import { BdError, ReadOnlyError, assertId, type BeadsClient, type IssueWithComments } from './bd'
import type { ResolvedBoardConfig } from './config'
import { MIME, type PictureIndex } from './pictures'
import { searchIssues, type SearchScope } from './search'
import { Wall } from './wall'

export interface ProtoOptions {
  client: BeadsClient
  config: ResolvedBoardConfig
  human: HumanIdentity
  pictures: PictureIndex
  uiDist?: string
  /** how long one export serves reads before the next request refreshes it */
  ttlMs?: number
}

const THUMB_WIDTHS = [240, 480, 960]

const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i

export function createProto(options: ProtoOptions) {
  const { client, config, human, pictures } = options
  if (!client.readOnly) throw new Error('the prototype runs only over a read-only client')
  const ttl = options.ttlMs ?? 20_000
  let cache: { at: number; wall: Wall } | null = null
  let loading: Promise<Wall> | null = null

  async function load(): Promise<Wall> {
    loading ??= client
      .corpus()
      .then((corpus: IssueWithComments[]) => {
        const wall = new Wall(corpus, config, human, pictures)
        cache = { at: Date.now(), wall }
        return wall
      })
      .finally(() => {
        loading = null
      })
    return loading
  }

  /** the cached wall; a stale one answers at once while a fresh export runs behind it */
  async function wall(): Promise<Wall> {
    if (!cache) return load()
    if (Date.now() - cache.at > ttl) void load().catch(() => {})
    return cache.wall
  }

  const app = new Hono()

  // loopback names only: the image route reads files, so no rebinding through another host
  app.use('*', async (c, next) => {
    const host = c.req.header('host') ?? ''
    if (!LOOPBACK_HOST.test(host)) return c.text('forbidden host', 403)
    await next()
  })

  app.onError((error, c) => {
    if (error instanceof ReadOnlyError) {
      return c.json({ saved: false, error: error.message, refused: error.args.slice(0, 2).join(' ') }, 403)
    }
    if (error instanceof BdError) return c.json({ error: error.message }, error.status as 400)
    console.error(error)
    return c.json({ error: 'server error' }, 500)
  })

  app.get('/api/wall', async (c) => {
    const w = await wall()
    const homes = w.corpus
      .filter((e) => e.issue.issue_type === 'epic' && e.issue.status !== 'closed')
      .map((e) => ({ id: e.issue.id, title: e.issue.title, lane: w.laneOf(e.issue) }))
    return c.json({
      generated: new Date(cache?.at ?? Date.now()).toISOString(),
      human,
      readOnly: true,
      total: { all: w.corpus.length, open: w.corpus.filter((e) => e.issue.status !== 'closed').length },
      lanes: config.lanes.map((l) => ({ label: l.label, glyph: l.glyph ?? '', color: l.color, note: l.note ?? '' })),
      homes,
      beads: w.wall(),
    })
  })

  app.get('/api/bead/:id', async (c) => {
    const id = assertId(c.req.param('id'))
    const detail = (await wall()).detail(id)
    if (!detail) return c.json({ error: `no bead ${id}` }, 404)
    return c.json(detail)
  })

  app.get('/api/search', async (c) => {
    const q = (c.req.query('q') ?? '').slice(0, 200)
    const scopeParam = c.req.query('scope')
    const scope: SearchScope = scopeParam === 'open' || scopeParam === 'closed' ? scopeParam : 'all'
    const w = await wall()
    const result = searchIssues(w.corpus, q, { scope, limit: 60, human })
    const hits = result.hits.flatMap((hit) => {
      const entry = w.byId.get(hit.id)
      return entry ? [{ dispatch: w.dispatch(entry), field: hit.field, excerpt: hit.excerpt }] : []
    })
    return c.json({ query: result.query, terms: result.terms, total: result.total, hits })
  })

  app.get('/api/pictures', async (c) => c.json({ pictures: (await wall()).allPictures() }))

  // `w` asks for a thumbnail of that width: phone photos are 6-8 MB, a wall tile needs 60 KB
  const thumbs = new Map<string, Buffer>()
  app.get('/api/img', async (c) => {
    const path = pictures.safePath(c.req.query('p') ?? '')
    if (!path) return c.text('not an allowed picture', 404)
    const width = Number(c.req.query('w'))
    if (THUMB_WIDTHS.includes(width)) {
      const key = `${path}@${statSync(path).mtimeMs}@${width}`
      let thumb = thumbs.get(key)
      if (!thumb) {
        thumb = await sharp(path).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
        if (thumbs.size > 600) thumbs.delete(thumbs.keys().next().value!)
        thumbs.set(key, thumb)
      }
      return c.body(new Uint8Array(thumb), 200, { 'content-type': 'image/webp', 'cache-control': 'private, max-age=3600' })
    }
    const type = MIME[extname(path).slice(1).toLowerCase()] ?? 'application/octet-stream'
    return c.body(new Uint8Array(readFileSync(path)), 200, { 'content-type': type, 'cache-control': 'private, max-age=3600' })
  })

  // writes: each one calls the real client method, so the guard in BeadsClient.run is what
  // refuses it. none of these can succeed while the client is read-only.
  const body = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>

  app.post('/api/bead/:id/note', async (c) => {
    const id = assertId(c.req.param('id'))
    const text = String((await body(c))['text'] ?? '')
    await client.comment(id, text, { addLabel: config.note.addLabel ?? null, clearLabels: [] })
    return c.json({ saved: true })
  })

  app.post('/api/bead/:id/close', async (c) => {
    const id = assertId(c.req.param('id'))
    await client.setStatus(id, 'closed', 'closed from beadside')
    return c.json({ saved: true })
  })

  app.post('/api/bead/:id/snooze', async (c) => {
    const id = assertId(c.req.param('id'))
    await client.setStatus(id, 'deferred', undefined, '+4w')
    return c.json({ saved: true })
  })

  app.post('/api/bead/:id/verdict', async (c) => {
    const id = assertId(c.req.param('id'))
    const result = String((await body(c))['result'] ?? '')
    if (result === 'works') await client.setStatus(id, 'closed', 'works, checked from beadside')
    else await client.setLabels(id, [], [config.tryIt?.label ?? 'try-it'])
    return c.json({ saved: true })
  })

  app.post('/api/capture', async (c) => {
    const title = String((await body(c))['title'] ?? '')
    await client.create(title, config.capture.labels)
    return c.json({ saved: true })
  })

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404))

  if (options.uiDist && existsSync(options.uiDist)) {
    // the shell names hashed assets, so it must never be served from cache after a rebuild
    app.use('/*', async (c, next) => {
      await next()
      if (!c.req.path.startsWith('/assets/')) c.header('cache-control', 'no-cache')
    })
    app.use('/*', serveStatic({ root: options.uiDist }))
    app.get('/*', serveStatic({ path: `${options.uiDist}/index.html` }))
  }

  return { app, warm: () => load() }
}
