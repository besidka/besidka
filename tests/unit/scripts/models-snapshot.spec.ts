import { describe, expect, it } from 'vitest'
import {
  FETCH_EXIT_CURATED_IDS_MISSING,
  formatMissingModelsMarkdown,
  parsePreviousSnapshot,
  pickSnapshotEntry,
} from '../../../scripts/models-snapshot.mjs'

const freshEntry = { name: 'Fresh' }
const previousEntry = { name: 'Previous' }

describe('FETCH_EXIT_CURATED_IDS_MISSING', () => {
  it('is distinct from the generic failure code 1', () => {
    expect(FETCH_EXIT_CURATED_IDS_MISSING).toBe(3)
  })
})

describe('parsePreviousSnapshot', () => {
  it('parses a snapshot object', () => {
    expect(parsePreviousSnapshot('{"gpt-5.6":{"name":"GPT"}}')).toEqual({
      'gpt-5.6': { name: 'GPT' },
    })
  })

  it.each([
    undefined,
    '',
    '   ',
    '{broken',
    'null',
    '[]',
    '"text"',
  ])('falls back to an empty object for %j', (text) => {
    expect(parsePreviousSnapshot(text)).toEqual({})
  })
})

describe('pickSnapshotEntry', () => {
  it('prefers the freshly fetched entry', () => {
    expect(pickSnapshotEntry({ fetchedEntry: freshEntry, previousEntry }))
      .toEqual({ entry: freshEntry, carried: false })
  })

  it('carries the previous entry when nothing was fetched', () => {
    expect(pickSnapshotEntry({ fetchedEntry: null, previousEntry }))
      .toEqual({ entry: previousEntry, carried: true })
  })

  it('leaves the id out when there is no entry at all', () => {
    expect(pickSnapshotEntry({ fetchedEntry: null, previousEntry: undefined }))
      .toEqual({ entry: null, carried: false })
  })
})

describe('formatMissingModelsMarkdown', () => {
  it('returns an empty string when nothing is missing', () => {
    expect(formatMissingModelsMarkdown({})).toBe('')
    expect(formatMissingModelsMarkdown({ carriedIds: ['a/b'] })).toBe('')
  })

  it('lists missing and incomplete ids with their carry state', () => {
    const markdown = formatMissingModelsMarkdown({
      missingIds: ['openai/gpt-5.5', 'google/gemini-x'],
      incompleteIds: ['xai/grok-9'],
      carriedIds: ['openai/gpt-5.5', 'xai/grok-9'],
    })

    expect(markdown).toContain('### No longer listed on models.dev')
    expect(markdown).toContain(
      '- `openai/gpt-5.5` (previous snapshot entry kept)',
    )
    expect(markdown).toContain(
      '- `google/gemini-x` (no previous entry, absent from the snapshot)',
    )
    expect(markdown).toContain(
      '### Listed without required fields on models.dev',
    )
    expect(markdown).toContain(
      '- `xai/grok-9` (previous snapshot entry kept)',
    )
  })
})
