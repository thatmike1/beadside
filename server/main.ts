// prototype entry: one read-only board over one beads repo, on loopback only.
import { statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { defaultHuman } from './authors'
import { BdError, BeadsClient } from './bd'
import { loadConfig } from './config'
import { PictureRoots } from './pictures'
import { createProto } from './proto'

const DEFAULT_REPO = '/home/thatmike1/git/ccChat-general'
const DEFAULT_PORT = 4441

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { repo: { type: 'string' }, port: { type: 'string' } },
  })
  const repo = resolve(values.repo ?? process.env['BEADSIDE_REPO'] ?? DEFAULT_REPO)
  const port = Number(values.port ?? DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    console.error(`beadside proto: bad port ${String(values.port)}`)
    process.exit(2)
  }
  try {
    if (!statSync(repo).isDirectory()) throw new Error('not a directory')
  } catch {
    console.error(`beadside proto: repo is not a directory: ${repo}`)
    process.exit(2)
  }

  const config = loadConfig(repo)
  const human = config.human ?? defaultHuman(process.env['USER'] ?? 'you')
  // read-only is not an option here: this entry has no other mode
  const client = new BeadsClient(repo, undefined, { actor: human.id, readOnly: true })

  let repoName = 'backlog'
  try {
    const first = (await client.issues())[0]?.id ?? ''
    const cut = first.replace(/(\.\d+)+$/, '').lastIndexOf('-')
    if (cut > 0) repoName = first.slice(0, cut)
  } catch (error) {
    console.error(`beadside proto: could not read the backlog (${error instanceof BdError ? error.message : String(error)})`)
    process.exit(1)
  }

  const app = createProto({
    client,
    repoName,
    human,
    config,
    roots: new PictureRoots(repo),
    uiDist: resolve(dirname(fileURLToPath(import.meta.url)), '../ui/dist'),
    log: (message) => console.error(`beadside proto: ${message}`),
  })

  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info) => {
    console.log(`beadside proto A: ${repoName} (${repo}), read-only`)
    console.log(`open: http://127.0.0.1:${info.port}/`)
  })
  const stop = () => {
    server.close(() => process.exit(0))
    if ('closeAllConnections' in server) server.closeAllConnections()
    setTimeout(() => process.exit(0), 1500).unref()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  process.on('SIGHUP', stop)
}

void main()
