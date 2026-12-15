import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { serve } from '@hono/node-server'
import { expect, it, vi } from 'vitest'
import { createBoard } from './app'
import { BeadsClient } from './bd'
import { clearState, writeState } from './daemon'
import { parseSearchOptions, searchBoard } from './main'
import { searchIssues } from './search'

it('uses only the matching board snapshot and falls back on a new write, different identity or stopped board', async () => {
  const repo = await mkdtemp(join(tmpdir(), 'beadside-search-'))
  const human = { id: 'human:reader', name: 'Reader' }
  const opts = parseSearchOptions(['--repo', repo, '"ceska posta"', '--scope', 'open', '--limit', '1'])
  let title = 'Česká  pošta'
  const runner = vi.fn(async () => ({
    code: 0,
    stderr: '',
    stdout: JSON.stringify({ _type: 'issue', id: 'repo-1', title, status: 'open', priority: 2, description: '' }),
  }))
  const client = new BeadsClient(repo, runner)
  const stamp = vi.spyOn(client, 'stamp').mockReturnValue('v1')
  const board = createBoard({ client, repo: { name: 'repo', path: repo }, human, agentsview: null })
  const server = serve({ fetch: board.app.fetch, hostname: '127.0.0.1', port: 0 })
  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('test server not listening')
    writeState({ pid: process.pid, port: address.port, url: 'http://localhost/', repo })
    const expected = searchIssues(await client.corpus(), opts.query, { ...opts, human })
    expect(expected.total).toBe(1)
    await board.app.request('/api/search?q=first')
    runner.mockClear()
    const read = () => searchBoard(opts, human, client)
    expect(await read()).toEqual(expected)
    expect(runner).not.toHaveBeenCalled()

    await searchBoard(opts, { ...human, id: 'human:other' }, client)
    expect(runner).toHaveBeenCalledTimes(1)
    title = 'updated outside the board'
    stamp.mockReturnValueOnce('v1').mockReturnValue('v2')
    expect((await read()).total).toBe(0)
    expect(runner).toHaveBeenCalledTimes(2)
    expect((await read()).total).toBe(0)
    expect(runner).toHaveBeenCalledTimes(3)
    stamp.mockReturnValue(null)
    expect((await read()).total).toBe(0)
    expect(runner).toHaveBeenCalledTimes(4)
    stamp.mockReturnValue('v1')
    await new Promise<void>((resolve) => server.close(() => resolve()))
    expect((await read()).total).toBe(0)
    expect(runner).toHaveBeenCalledTimes(5)
  } finally {
    if (server.listening) server.close()
    board.close()
    clearState(repo, process.pid)
    await rm(repo, { recursive: true, force: true })
  }
})
