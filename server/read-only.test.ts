// prototype mode: the client refuses every bd write before anything is spawned
import { describe, expect, it } from 'vitest'
import { BdError, BeadsClient, READ_ONLY_REFUSAL, readOnlyAllows, type RunResult } from './bd'

function recorder() {
  const calls: string[][] = []
  const runner = async (args: string[]): Promise<RunResult> => {
    calls.push(args)
    if (args[0] === 'kv') return { stdout: '{}', stderr: '', code: 0 }
    if (args[0] === 'show') return { stdout: JSON.stringify([{ id: 'demo-1', title: 't', status: 'open', assignee: 'agent:x' }]), stderr: '', code: 0 }
    return { stdout: '', stderr: '', code: 0 }
  }
  return { calls, runner }
}

describe('read-only client', () => {
  it('lets the reads through', async () => {
    const { calls, runner } = recorder()
    const client = new BeadsClient('/repo', runner, { readOnly: true })
    await client.corpus()
    await client.issueWithComments('demo-1')
    await client.comments('demo-1')
    await client.auditEvents('demo-1')
    await client.kvList('beadside.')
    expect(calls.map((args) => args[0])).toEqual(['export', 'show', 'comments', 'history', 'kv'])
  })

  it('refuses every write method and spawns nothing for it', async () => {
    const { calls, runner } = recorder()
    const client = new BeadsClient('/repo', runner, { readOnly: true, actor: 'human:mike' })
    const writes: [string, () => Promise<unknown>][] = [
      ['comment', () => client.comment('demo-1', 'a note', { addLabel: 'from-mike', clearLabels: ['needs-mike'] })],
      ['close', () => client.setStatus('demo-1', 'closed')],
      ['defer', () => client.setStatus('demo-1', 'deferred', undefined, '+4w')],
      ['pin', () => client.setStatus('demo-1', 'pinned')],
      ['priority', () => client.setPriority('demo-1', 1)],
      ['labels', () => client.setLabels('demo-1', ['x'], ['y'])],
      ['keep', () => client.keep('demo-1')],
      ['amend', () => client.amend('demo-1', { add: ['x'] })],
      ['metadata', () => client.setMetadata('demo-1', 'try', { a: 1 })],
      ['due', () => client.setDue('demo-1', '+1w')],
      ['kv set', () => client.kvSet('beadside.seen.box.demo-1', '2026-12-02T10:00:00Z')],
      ['create', () => client.create('a thought', ['fun'])],
      ['delete', () => client.remove('demo-1')],
    ]
    for (const [name, write] of writes) {
      const error = await write().then(
        () => null,
        (caught: unknown) => caught,
      )
      expect(error, name).toBeInstanceOf(BdError)
      expect((error as BdError).message, name).toContain(READ_ONLY_REFUSAL)
      expect((error as BdError).status, name).toBe(403)
    }
    // the only things that ran are the reads some writes do first
    expect(calls.every((args) => args[0] === 'show')).toBe(true)
  })

  it('refuses raw write invocations, whatever their shape', async () => {
    const { calls, runner } = recorder()
    const client = new BeadsClient('/repo', runner, { readOnly: true })
    const refused = [
      ['create', 'x'],
      ['q', '--', 'x'],
      ['update', 'demo-1', '--status', 'closed'],
      ['close', 'demo-1'],
      ['reopen', 'demo-1'],
      ['delete', 'demo-1', '--force'],
      ['comments', 'add', 'demo-1', '--', 'text'],
      ['comments', 'demo-1', 'add'],
      ['label', 'add', 'demo-1', 'x'],
      ['defer', 'demo-1'],
      ['undefer', 'demo-1'],
      ['dep', 'add', 'a', 'b'],
      ['kv', 'set', '--', 'k', 'v'],
      ['kv', 'clear', 'k'],
      ['sync'],
      ['import', 'file.jsonl'],
      ['dolt', 'push'],
      ['events', 'reset'],
      [],
    ]
    for (const args of refused) {
      expect(readOnlyAllows(args), args.join(' ')).toBe(false)
      await expect(client.run(args), args.join(' ')).rejects.toThrow(READ_ONLY_REFUSAL)
    }
    expect(calls).toEqual([])
  })

  it('leaves a normal client alone', async () => {
    const { calls, runner } = recorder()
    const client = new BeadsClient('/repo', runner)
    await client.kvSet('beadside.seen.box.demo-1', '2026-12-02T10:00:00Z')
    expect(calls).toEqual([['kv', 'set', '--', 'beadside.seen.box.demo-1', '2026-12-02T10:00:00Z']])
  })
})
