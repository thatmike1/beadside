// prototype entry (round 2): a read-only board over a real backlog on 127.0.0.1:4445.
// `pnpm run proto` builds the ui and runs this; nothing it does can write to the backlog
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { serve } from '@hono/node-server'
import { BeadsClient } from '../bd'
import { loadConfig } from '../config'
import { resolveHuman } from '../main'
import { createProto } from './app'
import { PictureIndex } from './pictures'

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { repo: { type: 'string' }, port: { type: 'string' } },
})
const home = homedir()
const repo = resolve(values.repo ?? join(home, 'git/ccChat-general'))
const port = Number(values.port ?? 4445)
if (port >= 1337 && port <= 1370) throw new Error('ports 1337-1370 are taken by the real services')

// bd should not refresh a tracked jsonl export on our account; reads never write it anyway
process.env['BD_EXPORT_AUTO'] = 'false'

const config = loadConfig(repo)
const human = resolveHuman(config, repo)
const client = new BeadsClient(repo, undefined, { actor: human.id, readOnly: true })

const started = Date.now()
const attic = join(home, 'git/ccChat-attic')
const pictures = new PictureIndex(
  [repo, attic, join(home, 'Pictures'), join(home, '.t3/userdata/attachments')],
  [repo, attic],
  join(home, '.cache/beadside-proto/thumbs'),
)
console.log(`picture index ready in ${Date.now() - started} ms`)

const uiDist = resolve(dirname(fileURLToPath(import.meta.url)), '../../ui/dist')
const app = createProto({ client, config, human, repoName: 'ccChat-general', pictures, uiDist })

serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`beadside prototype (read-only) over ${repo} at http://127.0.0.1:${port}/`)
})
