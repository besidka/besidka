import { describe, expect, it } from 'vitest'
import { SHARED_MEMORY_LIMITS } from '#shared/utils/project-shared-memory'
import { toSharedMemoryDraft } from '~/utils/shared-memory'

describe('toSharedMemoryDraft', () => {
  it('takes the first line as the title and keeps the whole text', () => {
    expect(toSharedMemoryDraft('\n## **Release** day\n\nOn Thursdays.\n'))
      .toEqual({
        title: 'Release day',
        body: '## **Release** day\n\nOn Thursdays.',
      })
  })

  it('shortens a long first line', () => {
    const { title } = toSharedMemoryDraft('word '.repeat(60))

    expect(title.length).toBeLessThanOrEqual(SHARED_MEMORY_LIMITS.maxTitleChars)
    expect(title.endsWith('…')).toBe(true)
  })

  it('has no title for an empty text', () => {
    expect(toSharedMemoryDraft('  ')).toEqual({ title: '', body: '' })
  })
})
