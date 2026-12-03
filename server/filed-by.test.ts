// who filed a bead: certain for agent authors and capture boxes, read from the text for the
// shared git names older beads carry
import { describe, expect, it } from 'vitest'
import { filedByOf } from './board'

const human = { id: 'human:sam', name: 'Sam' }

describe('filedByOf', () => {
  it('names the agent for agent authors, canonical or bare', () => {
    expect(filedByOf({ created_by: 'agent:claude', description: 'Sam, 3 Mar: an idea about kites' }, human)).toEqual({ kind: 'agent', name: 'Claude' })
    expect(filedByOf({ created_by: 'Codex', description: '' }, human)).toEqual({ kind: 'agent', name: 'Codex' })
  })

  it('counts a capture dictated through an assistant named in capture.via as the human’s own', () => {
    const via = { 'agent:pocket': 'Pocket' }
    expect(filedByOf({ created_by: 'agent:pocket', description: 'An idea captured on the phone' }, human, via)).toEqual({ kind: 'via', name: 'Pocket' })
    expect(filedByOf({ created_by: 'agent:pocket', description: 'An idea captured on the phone' }, human)).toEqual({ kind: 'agent', name: 'Pocket' })
  })

  it('counts a missing author or the configured human as typed by the human', () => {
    expect(filedByOf({ description: '' }, human)).toEqual({ kind: 'you', name: '' })
    expect(filedByOf({ created_by: 'human:sam', description: 'long text' }, human)).toEqual({ kind: 'you', name: '' })
  })

  it('reads a shared git name by the text: bare title is typed, a written description is unsure', () => {
    expect(filedByOf({ created_by: 'sam.example', description: '' }, human)).toEqual({ kind: 'you', name: '' })
    expect(filedByOf({ created_by: 'sam.example', description: 'Idea from 4 May: paint the fence' }, human)).toEqual({ kind: 'unsure', name: '' })
  })
})
