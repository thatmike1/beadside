import { isValidElement } from 'react'
import { describe, expect, it } from 'vitest'
import { mark } from './views/search'

const marked = (nodes: ReturnType<typeof mark>) =>
  nodes.filter(isValidElement).map((node) => (node.props as { children: string }).children)

describe('marking the matched words', () => {
  it('marks them in a title as in an excerpt, without case or accents', () => {
    expect(marked(mark('Paint the Garden shed', ['garden']))).toEqual(['Garden'])
    expect(marked(mark('Zahrada a kůlna', ['kulna']))).toEqual(['kůlna'])
  })
  it('leaves a title with no match as it is', () => {
    expect(mark('Paint the shed', ['garden'])).toEqual(['Paint the shed'])
  })
})
