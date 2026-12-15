import { describe, expect, it } from 'vitest'
import {
  FETCH_EXIT_CURATED_IDS_MISSING,
  formatMissingModelsMarkdown,
  parsePreviousSnapshot,
  pickSnapshotEntry,
  withFirstReleaseDate,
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

describe('withFirstReleaseDate', () => {
  const previousEntry = {
    name: 'DeepSeek V4.1 Flash 1017',
    description: 'October update',
    releaseDate: '2026-10-17',
    toolCall: true,
  }

  it('keeps the previous date when a new checkpoint takes the id', () => {
    const entry = withFirstReleaseDate({
      entry: {
        ...previousEntry,
        name: 'DeepSeek V4.1 Flash 1214',
        releaseDate: '2026-12-14',
      },
      previousEntry,
    })

    expect(entry.firstReleaseDate).toBe('2026-10-17')
    expect(Object.keys(entry)).toEqual([
      'name',
      'description',
      'releaseDate',
      'firstReleaseDate',
      'toolCall',
    ])
  })

  it('carries an existing first date to the next checkpoint', () => {
    const entry = withFirstReleaseDate({
      entry: { ...previousEntry, name: 'Flash 0215', releaseDate: '2027-02-15' },
      previousEntry: {
        ...previousEntry,
        releaseDate: '2026-12-14',
        firstReleaseDate: '2026-09-10',
      },
    })

    expect(entry.firstReleaseDate).toBe('2026-09-10')
  })

  it('keeps the first date while the checkpoint stays the same', () => {
    const entry = withFirstReleaseDate({
      entry: { ...previousEntry, releaseDate: '2026-12-14' },
      previousEntry: {
        ...previousEntry,
        releaseDate: '2026-12-14',
        firstReleaseDate: '2026-09-10',
      },
    })

    expect(entry.firstReleaseDate).toBe('2026-09-10')
  })

  it('takes a later date under the same name as a correction', () => {
    const entry = withFirstReleaseDate({
      entry: { ...previousEntry, releaseDate: '2026-10-22' },
      previousEntry,
    })

    expect(entry).not.toHaveProperty('firstReleaseDate')
    expect(entry.releaseDate).toBe('2026-10-22')
  })

  it('drops the first date when the date is not newer', () => {
    const entry = withFirstReleaseDate({
      entry: { ...previousEntry, name: 'Renamed', releaseDate: '2026-09-01' },
      previousEntry: { ...previousEntry, firstReleaseDate: '2026-09-10' },
    })

    expect(entry).not.toHaveProperty('firstReleaseDate')
  })

  it('leaves an entry without a previous one untouched', () => {
    const entry = { ...previousEntry }

    expect(withFirstReleaseDate({ entry, previousEntry: undefined }))
      .toBe(entry)
  })

  it('keeps the first date when the new entry has no date', () => {
    const entry = { name: 'DeepSeek V4.1 Flash 1214' }
    const result = withFirstReleaseDate({
      entry,
      previousEntry: {
        name: 'DeepSeek V4.1 Flash 1214',
        releaseDate: '2026-12-14',
        firstReleaseDate: '2026-09-10',
      },
    })

    expect(result).toEqual({
      name: 'DeepSeek V4.1 Flash 1214',
      firstReleaseDate: '2026-09-10',
    })
  })
})
