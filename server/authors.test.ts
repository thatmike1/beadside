import { describe, expect, it } from 'vitest'
import { agentReply, classifyAuthor, defaultHuman, humanNoteAt } from './authors'

const alice = { id: 'human:alice', name: 'Alice' }

describe('classifyAuthor', () => {
  it('marks the configured human as self', () => {
    expect(classifyAuthor('human:alice', alice)).toEqual({ kind: 'human', name: 'Alice', self: true })
  })

  it('names agents by provider, with Agent for an unknown provider', () => {
    expect(classifyAuthor('agent:claude', alice)).toEqual({ kind: 'agent', name: 'Claude', self: false })
    expect(classifyAuthor('agent:codex', alice).name).toBe('Codex')
    expect(classifyAuthor('agent:gemini', alice).name).toBe('Gemini')
    expect(classifyAuthor('agent', alice)).toEqual({ kind: 'agent', name: 'Agent', self: false })
    expect(classifyAuthor('agent:cursor', alice).name).toBe('Cursor')
  })

  it('reads a bare provider name as that agent', () => {
    expect(classifyAuthor('Codex', alice)).toEqual({ kind: 'agent', name: 'Codex', self: false })
  })

  it('keeps the shared git username unknown instead of guessing the human', () => {
    expect(classifyAuthor('pat.shared', alice)).toEqual({ kind: 'unknown', name: 'pat.shared', self: false })
  })

  it('reads another human: id as a human who is not self', () => {
    expect(classifyAuthor('human:bob', alice)).toEqual({ kind: 'human', name: 'Bob', self: false })
  })

  it('builds a default human from a user name', () => {
    expect(defaultHuman('alice')).toEqual({ id: 'human:alice', name: 'alice' })
  })
})

describe('agentReply', () => {
  const c = (author: string, created_at: string) => ({ author, created_at })

  it('is the newest agent comment after the human\'s latest note', () => {
    const comments = [
      c('human:alice', '2026-10-01T10:00:00Z'),
      c('agent:claude', '2026-10-02T10:00:00Z'),
      c('agent:codex', '2026-10-03T10:00:00Z'),
    ]
    expect(agentReply(comments, alice)).toEqual({ at: '2026-10-03T10:00:00Z', name: 'Codex' })
  })

  it('is null once the human wrote again, or never wrote at all', () => {
    expect(
      agentReply([c('agent:claude', '2026-10-02T10:00:00Z'), c('human:alice', '2026-10-03T10:00:00Z')], alice),
    ).toBeNull()
    expect(agentReply([c('agent:claude', '2026-10-02T10:00:00Z')], alice)).toBeNull()
  })

  it('reads a legacy unknown author as neither a note nor a reply', () => {
    const comments = [c('human:alice', '2026-10-01T10:00:00Z'), c('pat.shared', '2026-10-05T10:00:00Z')]
    expect(agentReply(comments, alice)).toBeNull()
  })
})

describe('humanNoteAt', () => {
  const c = (author: string, created_at: string) => ({ author, created_at })

  it('is the human\'s latest comment, null when they never wrote', () => {
    const comments = [
      c('human:alice', '2026-10-03T10:00:00Z'),
      c('human:alice', '2026-10-01T10:00:00Z'),
      c('agent:claude', '2026-10-04T10:00:00Z'),
    ]
    expect(humanNoteAt(comments, alice)).toBe('2026-10-03T10:00:00Z')
    expect(humanNoteAt([c('agent:claude', '2026-10-04T10:00:00Z')], alice)).toBeNull()
  })
})
