// the prototype's whole http surface: three reads over one cached export, pictures from local
// files, and write routes that exist only so the page's buttons end in a real refusal.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { HumanIdentity } from './authors'
import { assertId, BdError, ReadOnlyError, type BeadsClient } from './bd'
import type { ResolvedBoardConfig } from './config'
import { IMAGE_EXTENSIONS, PictureFinder, Thumbnailer, type PictureRoots } from './pictures'
import { SCOPES, searchIssues, type SearchScope } from './search'
import { buildWall, detailOf, type Indexed } from './wall'

export interface ProtoConfig {
  client: BeadsClient
  repoName: string
  human: HumanIdentity
  config: ResolvedBoardConfig
  roots: PictureRoots
  uiDist?: string
  thumbs?: Thumbnailer | null
  log?: (message: string) => void
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
/** a cached wall is rebuilt at least this often, so a picture that appeared on disk shows up */
const MAX_AGE_MS = 5 * 60_000
/** without a local store to stamp, a read may reuse the export this long */
const UNSTAMPED_AGE_MS = 20_000

function hostname(host: string | undefined): string {
  const h = (host ?? '').trim().toLowerCase()
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1)
  const colon = h.lastIndexOf(':')
  return colon === -1 ? h : h.slice(0, colon)
}

export function createProto(options: ProtoConfig): Hono {
  const { client, human, config, roots } = options
  const finder = new PictureFinder(roots)
  const thumbs = options.thumbs === undefined ? new Thumbnailer() : options.thumbs
  const app = new Hono()

  let cached: { index: Indexed; stamp: string | null; at: number } | null = null
  let building: Promise<Indexed> | null = null

  const index = (): Promise<Indexed> => {
    const stamp = client.stamp()
    const age = cached ? Date.now() - cached.at : Infinity
    if (cached && age < MAX_AGE_MS && (stamp === null ? age < UNSTAMPED_AGE_MS : stamp === cached.stamp)) {
      return Promise.resolve(cached.index)
    }
    building ??= client
      .corpus()
      .then((corpus) => {
        const built = buildWall(corpus, config, human, finder, options.repoName)
        cached = { index: built, stamp, at: Date.now() }
        return built
      })
      .finally(() => {
        building = null
      })
    return building
  }

  // a page that resolved its own name to this machine must not read the ledger
  app.use('*', async (c, next) => {
    if (!LOOPBACK.has(hostname(c.req.header('host')))) return c.json({ error: 'forbidden host' }, 403)
    return next()
  })

  app.onError((error, c) => {
    if (error instanceof ReadOnlyError) {
      options.log?.(`refused a write: bd ${error.refused}`)
      return c.json({ error: error.message, refused: error.refused, saved: false }, 403)
    }
    if (error instanceof BdError) return c.json({ error: error.message }, error.status as ContentfulStatusCode)
    options.log?.(`error: ${error instanceof Error ? error.stack : String(error)}`)
    return c.json({ error: 'internal error' }, 500)
  })

  app.get('/api/wall', async (c) => c.json((await index()).wall))

  app.get('/api/bead/:id', async (c) => {
    const id = assertId(c.req.param('id'))
    const detail = detailOf(await index(), id, human, config.tryIt?.key ?? null)
    return detail ? c.json(detail) : c.json({ error: `no bead ${id}` }, 404)
  })

  app.get('/api/search', async (c) => {
    const query = (c.req.query('q') ?? '').slice(0, 200)
    const scopeRaw = c.req.query('scope') ?? 'all'
    const scope: SearchScope = (SCOPES as readonly string[]).includes(scopeRaw) ? (scopeRaw as SearchScope) : 'all'
    const built = await index()
    const result = searchIssues([...built.byId.values()], query, { scope, limit: 60, human })
    return c.json({
      query: result.query,
      scope: result.scope,
      terms: result.terms,
      total: result.total,
      hits: result.hits.flatMap((hit) => {
        const card = built.cards.get(hit.id)
        if (!card) return []
        const home = card.home ? (built.byId.get(card.home)?.issue.title ?? null) : null
        return [{ card, home, field: hit.field, excerpt: hit.excerpt, commentBy: hit.comment?.by.name ?? null, commentAt: hit.comment?.created_at ?? null }]
      }),
    })
  })

  // the only route that reads a file by a path from the request; `allowed` is the whole check
  app.get('/img', async (c) => {
    const real = roots.allowed(c.req.query('p') ?? '')
    if (!real) return c.json({ error: 'not a picture this board may show' }, 404)
    const width = Thumbnailer.width(c.req.query('w'))
    const small = width && thumbs ? await thumbs.thumb(real, width) : null
    const file = small ?? real
    const type = small ? 'image/webp' : IMAGE_EXTENSIONS[extname(real).toLowerCase()]!
    const size = statSync(file).size
    return new Response(Readable.toWeb(createReadStream(file)) as ReadableStream, {
      headers: {
        'content-type': type,
        'content-length': String(size),
        'cache-control': 'private, max-age=600',
        'x-content-type-options': 'nosniff',
      },
    })
  })

  // writes. each one calls the same client method the real board would; a read-only client
  // refuses inside that call, before bd is spawned, and onError turns it into the 403 above.
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const parsed: unknown = await c.req.json().catch(() => ({}))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  }
  app.post('/api/bead/:id/note', async (c) => {
    const id = assertId(c.req.param('id'))
    const { text } = await body(c)
    await client.comment(id, String(text ?? ''), { addLabel: config.note.addLabel, clearLabels: config.note.offerToClear })
    return c.json({ saved: true })
  })
  app.post('/api/bead/:id/close', async (c) => {
    await client.setStatus(assertId(c.req.param('id')), 'closed')
    return c.json({ saved: true })
  })
  app.post('/api/bead/:id/snooze', async (c) => {
    await client.setStatus(assertId(c.req.param('id')), 'deferred', undefined, '+4w')
    return c.json({ saved: true })
  })
  app.post('/api/bead/:id/verdict', async (c) => {
    const id = assertId(c.req.param('id'))
    const { result } = await body(c)
    if (result === 'works') await client.setStatus(id, 'closed', 'works, checked from beadside')
    else await client.amend(id, { remove: config.tryIt ? [config.tryIt.label] : [] })
    return c.json({ saved: true })
  })
  app.post('/api/bead/:id/answer', async (c) => {
    const id = assertId(c.req.param('id'))
    const { answer } = await body(c)
    await client.comment(id, `Answer: ${String(answer ?? '')}`, { addLabel: config.note.addLabel })
    return c.json({ saved: true })
  })
  app.post('/api/capture', async (c) => {
    const { title } = await body(c)
    await client.create(String(title ?? ''), config.capture.labels)
    return c.json({ saved: true })
  })

  /** what the guard has refused since the server started */
  app.get('/api/guard', (c) => c.json({ readOnly: client.readOnly, refusals: client.refusals }))

  app.all('/api/*', (c) => c.json({ error: 'not found' }, 404))

  const uiDist = options.uiDist
  if (uiDist && existsSync(uiDist)) {
    app.use('/*', serveStatic({ root: uiDist }))
    app.get('/*', serveStatic({ path: `${uiDist}/index.html` }))
  }
  return app
}
