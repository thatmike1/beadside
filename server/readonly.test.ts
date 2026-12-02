// the prototype's promise: a read-only client never spawns bd for anything that changes the ledger
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BeadsClient, isReadCommand, nodeRunner, ReadOnlyError, READ_ONLY_MESSAGE, type Runner } from './bd'
import { resolveConfig } from './config'
import { PictureRoots } from './pictures'
import { createProto } from './proto'

/** a runner that records what would have been spawned and answers like bd */
function spy() {
  const calls: string[][] = []
  const runner: Runner = async (args) => {
    calls.push(args)
    return { stdout: args[0] === 'export' ? '' : '[]', stderr: '', code: 0 }
  }
  return { calls, runner }
}

const ID = 'demo-abc1'

describe('read-only guard', () => {
  it('refuses every write method before anything is spawned', async () => {
    const { calls, runner } = spy()
    const client = new BeadsClient('/nowhere', runner, { readOnly: true, actor: 'human:test' })
    const writes: [string, () => Promise<unknown>][] = [
      ['comment', () => client.comment(ID, 'a note', { addLabel: 'from-mike', clearLabels: ['needs-mike'] })],
      ['close', () => client.setStatus(ID, 'closed')],
      ['reopen', () => client.setStatus(ID, 'open')],
      ['defer', () => client.setStatus(ID, 'deferred', undefined, '+4w')],
      ['priority', () => client.setPriority(ID, 1)],
      ['labels', () => client.setLabels(ID, ['x'], ['y'])],
      ['keep', () => client.keep(ID)],
      ['amend', () => client.amend(ID, { add: ['x'] })],
      ['metadata', () => client.setMetadata(ID, 'try', { a: 1 })],
      ['due', () => client.setDue(ID, '+1w')],
      ['kv set', () => client.kvSet('beadside.seen.host.demo-abc1', '2026-12-02')],
      ['create', () => client.create('a thought', ['random-thought'])],
      ['delete', () => client.remove(ID)],
    ]
    for (const [name, write] of writes) {
      await expect(write(), name).rejects.toBeInstanceOf(ReadOnlyError)
      await expect(write(), name).rejects.toMatchObject({ status: 403, message: READ_ONLY_MESSAGE })
    }
    expect(calls).toEqual([])
    expect(client.refusals.length).toBe(writes.length * 2)
  })

  it('refuses raw write commands at run(), whatever method built them', async () => {
    const { calls, runner } = spy()
    const client = new BeadsClient('/nowhere', runner, { readOnly: true })
    const commands = [
      ['create', 'x'], ['q', '--', 'x'], ['update', ID, '--status', 'open'], ['close', ID], ['reopen', ID], ['delete', ID, '--force'],
      ['comments', 'add', ID, '--', 'x'], ['label', 'add', ID, 'x'], ['defer', ID], ['undefer', ID], ['dep', 'add', ID, 'demo-abc2'],
      ['kv', 'set', '--', 'k', 'v'], ['kv', 'clear', 'k'], ['sync'], ['import', 'x.jsonl'], ['dolt', 'push'], ['export', '-o', 'issues.jsonl'],
      ['show', ID, '--json', '--force'], ['comments', ID], [],
    ]
    for (const args of commands) {
      expect(isReadCommand(args), args.join(' ')).toBe(false)
      await expect(client.run(args), args.join(' ')).rejects.toBeInstanceOf(ReadOnlyError)
    }
    expect(calls).toEqual([])
  })

  it('lets the reads through', async () => {
    const { calls, runner } = spy()
    const client = new BeadsClient('/nowhere', runner, { readOnly: true })
    await client.corpus()
    await client.comments(ID)
    await client.auditEvents(ID)
    await client.kvList('beadside.')
    expect(calls).toEqual([['export'], ['comments', ID, '--json'], ['history', ID, '--events', '--json'], ['kv', 'list', '--json']])
    expect(isReadCommand(['show', ID, '--json', '--include-comments'])).toBe(true)
    expect(isReadCommand(['events', 'tail', '--since', '12'])).toBe(true)
  })

  it('the real runner refuses a write without starting a process', async () => {
    // bd is pointed at a binary that does not exist: a spawn would fail with "not found", a refusal does not
    const runner = nodeRunner('/nowhere', undefined, { file: '/nonexistent/bd', prefix: [] }, true)
    await expect(runner(['update', ID, '--status', 'closed'])).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(runner(['export'])).rejects.toThrow(/not found/)
  })

  it('a writable client still writes', async () => {
    const { calls, runner } = spy()
    const client = new BeadsClient('/nowhere', runner)
    await client.kvSet('beadside.seen.host.demo-abc1', 'v')
    expect(calls).toEqual([['kv', 'set', '--', 'beadside.seen.host.demo-abc1', 'v']])
  })
})

describe('prototype routes', () => {
  const root = mkdtempSync(join(tmpdir(), 'beadside-proto-'))
  const repo = join(root, 'repo')
  mkdirSync(join(repo, 'shots'), { recursive: true })
  mkdirSync(join(root, 'outside'))
  writeFileSync(join(repo, 'shots', 'one.png'), 'png')
  writeFileSync(join(repo, 'notes.md'), 'text')
  writeFileSync(join(root, 'outside', 'secret.png'), 'png')
  symlinkSync(join(root, 'outside', 'secret.png'), join(repo, 'shots', 'link.png'))
  const { calls, runner } = spy()
  const client = new BeadsClient(repo, runner, { readOnly: true })
  const app = createProto({
    client,
    repoName: 'demo',
    human: { id: 'human:test', name: 'Test' },
    config: resolveConfig({}),
    roots: new PictureRoots(repo, root, [repo]),
    thumbs: null,
  })
  const call = (path: string, init?: RequestInit) => app.request(path, { ...init, headers: { host: '127.0.0.1:4441', ...init?.headers } })

  it('answers every write route with "prototype: not saved" and spawns nothing', async () => {
    for (const path of ['/api/bead/demo-abc1/note', '/api/bead/demo-abc1/close', '/api/bead/demo-abc1/snooze', '/api/bead/demo-abc1/verdict', '/api/bead/demo-abc1/answer', '/api/capture']) {
      const response = await call(path, { method: 'POST', body: JSON.stringify({ text: 'hello', title: 'a thought', result: 'works', answer: 'go' }) })
      expect(response.status, path).toBe(403)
      expect(await response.json(), path).toMatchObject({ error: READ_ONLY_MESSAGE, saved: false })
    }
    expect(calls).toEqual([])
  })

  it('serves an image under a root and nothing else', async () => {
    const ok = await call(`/img?p=${encodeURIComponent(join(repo, 'shots', 'one.png'))}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/png')
    const refused = [
      join(root, 'outside', 'secret.png'), // outside every root
      join(repo, 'shots', '..', '..', 'outside', 'secret.png'), // traversal
      join(repo, 'shots', 'link.png'), // a symlink that leaves the root
      join(repo, 'notes.md'), // not an image
      'shots/one.png', // not absolute
      '/etc/passwd',
      join(repo, 'shots', 'missing.png'),
    ]
    for (const path of refused) {
      const response = await call(`/img?p=${encodeURIComponent(path)}`)
      expect(response.status, path).toBe(404)
    }
  })

  it('refuses a request that names another host', async () => {
    const response = await app.request('/api/wall', { headers: { host: 'evil.example:4441' } })
    expect(response.status).toBe(403)
  })
})
