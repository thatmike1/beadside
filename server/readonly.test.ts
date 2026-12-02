// the prototype's write guard: in read-only mode no write reaches the runner, so no bd spawns
import { describe, expect, it } from 'vitest'
import { BeadsClient, ReadOnlyError, isReadOnlyArgs, type Runner } from './bd'
import { resolveConfig } from './config'
import { PictureIndex } from './pictures'
import { createProto } from './proto-app'

function recordingRunner() {
  const calls: string[][] = []
  const runner: Runner = async (args) => {
    calls.push(args)
    if (args[0] === 'export') return { stdout: '', stderr: '', code: 0 }
    if (args[0] === 'show') {
      const issue = { id: args[1], title: 't', status: 'open', priority: 2, issue_type: 'task', created_at: '', updated_at: '' }
      return { stdout: JSON.stringify([issue]), stderr: '', code: 0 }
    }
    return { stdout: '[]', stderr: '', code: 0 }
  }
  return { calls, runner }
}

describe('read-only guard', () => {
  it('allows the reads the prototype needs', () => {
    for (const args of [['export'], ['show', 'x-1', '--json'], ['comments', 'x-1', '--json'], ['kv', 'list', '--json'], ['history', 'x-1']]) {
      expect(isReadOnlyArgs(args)).toBe(true)
    }
  })

  it('refuses every write, and anything it does not know', () => {
    const writes = [
      ['create', 'a'],
      ['q', 'a thought'],
      ['update', 'x-1', '--status', 'closed'],
      ['close', 'x-1'],
      ['reopen', 'x-1'],
      ['delete', 'x-1', '--force'],
      ['comments', 'add', 'x-1', '--', 'hi'],
      ['label', 'add', 'x-1', 'y'],
      ['defer', 'x-1'],
      ['undefer', 'x-1'],
      ['dep', 'add', 'x-1', 'x-2'],
      ['kv', 'set', '--', 'beadside.seen.a', 'b'],
      ['kv', 'delete', 'beadside.seen.a'],
      ['sync'],
      ['dolt', 'pull'],
      ['events', 'tail', '--follow'],
      ['import'],
      ['some-new-verb'],
    ]
    for (const args of writes) expect(isReadOnlyArgs(args), args.join(' ')).toBe(false)
  })

  it('stops a client write before the runner is called', async () => {
    const { calls, runner } = recordingRunner()
    const client = new BeadsClient('/tmp/none', runner, { readOnly: true })
    await expect(client.comment('x-1', 'hello')).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(client.setStatus('x-1', 'closed')).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(client.kvSet('beadside.seen.a', 'b')).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(client.create('a thought', ['random-thought'])).rejects.toBeInstanceOf(ReadOnlyError)
    // a close reads the bead first; only reads ever reach the runner
    expect(calls.every((args) => isReadOnlyArgs(args))).toBe(true)
    expect(calls.map((args) => args[0])).toEqual(['show'])
  })

  it('answers every write route with "not saved" and spawns nothing', async () => {
    const { calls, runner } = recordingRunner()
    const client = new BeadsClient('/tmp/none', runner, { readOnly: true })
    const { app } = createProto({
      client,
      config: resolveConfig({}),
      human: { id: 'human:mike', name: 'Mike' },
      pictures: new PictureIndex([]),
    })
    const post = (path: string, body: unknown) =>
      app.request(path, {
        method: 'POST',
        headers: { host: '127.0.0.1:4443', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    for (const [path, body] of [
      ['/api/bead/x-1/note', { text: 'hello' }],
      ['/api/bead/x-1/close', {}],
      ['/api/bead/x-1/snooze', {}],
      ['/api/bead/x-1/verdict', { result: 'works' }],
      ['/api/capture', { title: 'a thought' }],
    ] as const) {
      const res = await post(path, body)
      expect(res.status, path).toBe(403)
      const json = (await res.json()) as { saved: boolean; error: string }
      expect(json.saved).toBe(false)
      expect(json.error).toMatch(/prototype: not saved/)
    }
    expect(calls.every((args) => isReadOnlyArgs(args))).toBe(true)
  })

  it('refuses a client that is not read-only', () => {
    const { runner } = recordingRunner()
    expect(() =>
      createProto({
        client: new BeadsClient('/tmp/none', runner),
        config: resolveConfig({}),
        human: { id: 'human:mike', name: 'Mike' },
        pictures: new PictureIndex([]),
      }),
    ).toThrow(/read-only/)
  })
})

describe('picture route', () => {
  it('serves nothing outside the roots or without an image extension', async () => {
    const { runner } = recordingRunner()
    const { app } = createProto({
      client: new BeadsClient('/tmp/none', runner, { readOnly: true }),
      config: resolveConfig({}),
      human: { id: 'human:mike', name: 'Mike' },
      pictures: new PictureIndex(['/usr/share']),
    })
    const get = (p: string, host = '127.0.0.1:4443') => app.request(`/api/img?p=${encodeURIComponent(p)}`, { headers: { host } })
    expect((await get('/etc/passwd')).status).toBe(404)
    expect((await get('/usr/share/../../etc/passwd')).status).toBe(404)
    expect((await get('relative.png')).status).toBe(404)
    expect((await get('/etc/passwd', 'evil.example')).status).toBe(403)
  })
})
