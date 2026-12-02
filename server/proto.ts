// entry point for prototype c: `tsx server/proto.ts --repo <beads repo> [--port 4443]`.
// binds 127.0.0.1 only and runs bd read-only: no write subcommand can spawn.
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { BeadsClient } from './bd'
import { loadConfig } from './config'
import { resolveHuman } from './main'
import { PictureIndex, defaultRoots } from './pictures'
import { createProto } from './proto-app'

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { repo: { type: 'string' }, port: { type: 'string' } },
})

const repo = resolve(values.repo ?? process.cwd())
const port = Number(values.port ?? 4443)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('--port must be 1-65535')
if (port >= 1337 && port <= 1370) throw new Error('ports 1337-1370 belong to running services')

const config = loadConfig(repo)
const human = resolveHuman(config, repo)
const client = new BeadsClient(repo, undefined, { actor: human.id, readOnly: true })
const pictures = new PictureIndex(defaultRoots(repo))
const uiDist = resolve(dirname(fileURLToPath(import.meta.url)), '../ui/dist')
const { app, warm } = createProto({ client, config, human, pictures, uiDist })

const started = Date.now()
await warm()
console.log(`beadside prototype c: read ${repo} in ${Date.now() - started} ms`)

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`beadside prototype c (read-only) on http://127.0.0.1:${port}/`)
})

const stop = () => {
  server.close()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
