// the prototype's http surface: one board payload, one detail read, search, pictures, and writes
// that run through the read-only client so they end in "prototype: not saved"
import { createReadStream, existsSync, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { hostAllowed } from '../app'
import type { HumanIdentity } from '../authors'
import { BdError, ReadOnlyError, type BeadsClient, type IssueWithComments } from '../bd'
import type { ResolvedBoardConfig } from '../config'
import { searchIssues } from '../search'
import type { BoardPayload, NotSaved, SearchPayload } from '../../ui/src/board-types'
import { buildBoard, detailOf, seenFromKv, type BoardModel } from './board'
import type { PictureIndex } from './pictures'

export interface ProtoOptions {
  client: BeadsClient
  config: ResolvedBoardConfig
  human: HumanIdentity
  repoName: string
  pictures: PictureIndex
  uiDist: string | null
}

const THUMB_SIZES = new Set([240, 480, 960])

export function createProto(options: ProtoOptions): Hono {
  const { client, config, human, pictures, uiDist } = options
  if (!client.readOnly) throw new Error('the prototype runs only over a read-only client')

  let corpus: IssueWithComments[] = []
  let model: BoardModel | null = null
  let payload: BoardPayload | null = null
  let stamp: string | null | undefined
  let building: Promise<void> | null = null

  /** re-exports when the store changed on disk since the last build, else keeps the cache */
  async function fresh(): Promise<void> {
    const now = client.stamp()
    if (payload && now !== null && now === stamp) return
    if (building) return building
    building = (async () => {
      try {
        corpus = await client.corpus()
        const kv = await client.kvList('beadside.seen.').catch(() => ({}))
        model = buildBoard(corpus, config, human, pictures, seenFromKv(kv))
        payload = {
          generated: new Date().toISOString(),
          repo: options.repoName,
          human: human.name,
          lanes: config.lanes.map((lane) => ({ label: lane.label, note: lane.note ?? '', glyph: lane.glyph, color: lane.color })),
          beads: model.beads,
        }
        stamp = now
      } finally {
        building = null
      }
    })()
    return building
  }

  const app = new Hono()

  // loopback only: the server binds 127.0.0.1 and refuses any other Host (dns rebinding)
  app.use('*', async (c, next) => {
    if (!hostAllowed(c.req.header('host'), [])) return c.text('forbidden host', 403)
    await next()
  })

  app.onError((error, c) => {
    if (error instanceof ReadOnlyError) {
      const body: NotSaved = { error: 'prototype: not saved', prototype: true }
      return c.json(body, 403)
    }
    if (error instanceof BdError) return c.json({ error: error.message }, error.status as 400)
    console.error(error)
    return c.json({ error: 'internal error' }, 500)
  })

  app.get('/api/board', async (c) => {
    await fresh()
    return c.json(payload)
  })

  app.get('/api/beads/:id', async (c) => {
    await fresh()
    const detail = model ? detailOf(model, c.req.param('id'), config, human) : null
    if (!detail) return c.json({ error: 'no such bead' }, 404)
    return c.json(detail)
  })

  app.get('/api/search', async (c) => {
    await fresh()
    const query = (c.req.query('q') ?? '').slice(0, 200)
    const result = searchIssues(corpus, query, { scope: 'all', limit: 120, human })
    const body: SearchPayload = {
      query,
      terms: result.terms,
      total: result.total,
      hits: result.hits.map((hit) => ({
        id: hit.id,
        field: hit.field,
        excerpt: hit.excerpt,
        comment: hit.comment ? { name: hit.comment.by.self ? 'you' : hit.comment.by.name, at: hit.comment.created_at } : null,
        score: hit.score,
      })),
    }
    return c.json(body)
  })

  app.get('/api/pictures/:key', async (c) => {
    const key = c.req.param('key')
    const size = Number(c.req.query('w') ?? 0)
    const path = THUMB_SIZES.has(size) ? await pictures.thumbnail(key, size) : pictures.pathOf(key)
    if (!path || !existsSync(path)) return c.json({ error: 'no such picture' }, 404)
    const stat = statSync(path)
    const type = path.endsWith('.webp') ? 'image/webp' : pictures.mimeOf(path)
    return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
      headers: {
        'content-type': type,
        'content-length': String(stat.size),
        'cache-control': 'private, max-age=3600',
        'x-content-type-options': 'nosniff',
      },
    })
  })

  // writes: each one calls the real client method, and the read-only guard refuses it before bd
  // spawns. the ui keeps them clickable so the flow can be felt; nothing is stored
  app.post('/api/beads/:id/note', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown }
    await client.comment(c.req.param('id'), String(body.text ?? ''), { addLabel: config.note.addLabel })
    return c.json({ ok: true })
  })

  app.post('/api/beads/:id/close', async (c) => {
    await client.setStatus(c.req.param('id'), 'closed')
    return c.json({ ok: true })
  })

  app.post('/api/beads/:id/snooze', async (c) => {
    await client.setStatus(c.req.param('id'), 'deferred', undefined, '+4w')
    return c.json({ ok: true })
  })

  app.post('/api/beads/:id/verdict', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { verdict?: unknown }
    const verdict = String(body.verdict ?? '')
    await client.comment(c.req.param('id'), `Try-it verdict from the board: ${verdict}`, {
      clearLabels: verdict === 'works' ? [config.tryIt?.label ?? 'try-it'] : [],
    })
    return c.json({ ok: true })
  })

  app.post('/api/capture', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: unknown }
    await client.create(String(body.title ?? ''), config.capture.labels)
    return c.json({ ok: true })
  })

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404))

  if (uiDist && existsSync(uiDist)) {
    app.use('/*', serveStatic({ root: uiDist }))
    app.get('/*', serveStatic({ path: `${uiDist}/index.html` }))
  }
  return app
}
