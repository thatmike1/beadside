// a board started with --read-only runs over a real backlog: every write must be refused before bd spawns
import { describe, expect, it } from 'vitest'
import { BeadsClient, ReadOnlyError, readOnlyRefusal, type Runner } from './bd'

function recordingRunner() {
  const calls: string[][] = []
  const runner: Runner = async (args) => {
    calls.push(args)
    if (args[0] === 'show') return { stdout: JSON.stringify([{ id: 'x-1', title: 't', status: 'open' }]), stderr: '', code: 0 }
    return { stdout: '', stderr: '', code: 0 }
  }
  return { calls, runner }
}

describe('read-only guard', () => {
  it('lets reads through', () => {
    for (const args of [
      ['export'],
      ['show', 'x-1', '--json', '--include-comments'],
      ['comments', 'x-1', '--json'],
      ['history', 'x-1', '--events', '--json'],
      ['kv', 'list', '--json'],
      ['events', 'tail', '--since', '3'],
    ]) {
      expect(readOnlyRefusal(args)).toBeNull()
    }
  })

  it('refuses every write shape', () => {
    for (const args of [
      ['create', 'a title'],
      ['q', '--labels=fun', '--', 'thought'],
      ['update', 'x-1', '--add-label=human-note'],
      ['close', 'x-1', '--reason', 'r'],
      ['reopen', 'x-1'],
      ['delete', 'x-1', '--force'],
      ['comments', 'add', 'x-1', '--', 'hi'],
      ['label', 'add', 'x-1', 'fun'],
      ['defer', 'x-1', '--until', '+4w'],
      ['undefer', 'x-1'],
      ['dep', 'add', 'x-1', 'x-2'],
      ['kv', 'set', '--', 'beadside.seen.a.x-1', 'now'],
      ['sync'],
      ['import', 'file.jsonl'],
      ['export', '-o', 'out.jsonl'],
      ['dolt', 'push'],
      [],
    ]) {
      expect(readOnlyRefusal(args), args.join(' ')).not.toBeNull()
    }
  })

  it('a read-only client never spawns a write and answers "not saved: this board is read-only"', async () => {
    const { calls, runner } = recordingRunner()
    const client = new BeadsClient('/repo', runner, { readOnly: true, actor: 'human:alice' })

    await expect(client.comment('x-1', 'a note', { addLabel: 'human-note' })).rejects.toBeInstanceOf(ReadOnlyError)
    await expect(client.kvSet('beadside.seen.dev.x-1', '2026-12-02T00:00:00Z')).rejects.toThrow(/not saved: this board is read-only/)
    await expect(client.create('a thought', ['random-thought'])).rejects.toThrow(/not saved: this board is read-only/)
    await expect(client.setStatus('x-1', 'closed')).rejects.toThrow(/not saved: this board is read-only/)
    await expect(client.remove('x-1')).rejects.toThrow(/not saved: this board is read-only/)

    // only the read setStatus does first got through; no write reached the runner
    expect(calls.every((args) => readOnlyRefusal(args) === null)).toBe(true)
    expect(calls.map((args) => args[0])).toEqual(['show'])
  })

  it('a normal client still writes', async () => {
    const { calls, runner } = recordingRunner()
    const client = new BeadsClient('/repo', runner)
    await client.kvSet('beadside.seen.dev.x-1', 'now')
    expect(calls).toEqual([['kv', 'set', '--', 'beadside.seen.dev.x-1', 'now']])
  })
})
