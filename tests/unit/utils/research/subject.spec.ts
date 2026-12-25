import { describe, expect, it } from 'vitest'
import { parseResearchSubject } from '~~/server/utils/research/subject'

describe('parseResearchSubject', () => {
  it('reads one line out of the text of the model', () => {
    expect(parseResearchSubject(
      'Here:\n```json\n{"subject":" Home\\nbatteries "}\n```',
    )).toBe('Home batteries')
  })

  it('keeps it short', () => {
    expect(parseResearchSubject(JSON.stringify({ subject: 'x'.repeat(900) })))
      .toHaveLength(300)
  })

  it.each([
    '', 'Batteries', '{broken}', '{"subject":["x"]}', '{"subject":" "}',
  ])('finds none in %j', (text) => {
    expect(parseResearchSubject(text)).toBeNull()
  })
})
