import { describe, expect, it } from 'vitest'
import { readDeletedFileIds } from '../../../app/utils/deleted-file-ids'

describe('readDeletedFileIds', () => {
  it('adds the ids the server deleted to the ids sent', () => {
    expect(readDeletedFileIds({ deleted: ['a', 'b', 'c'] }, 'a'))
      .toEqual(['a', 'b', 'c'])
    expect(readDeletedFileIds({ deleted: ['c'] }, ['a', 'b']))
      .toEqual(['a', 'b', 'c'])
  })

  it('falls back to the ids sent for an empty or odd response', () => {
    expect(readDeletedFileIds(undefined, 'a')).toEqual(['a'])
    expect(readDeletedFileIds('', ['a'])).toEqual(['a'])
    expect(readDeletedFileIds({ deleted: 'a' }, ['a', 'b']))
      .toEqual(['a', 'b'])
    expect(readDeletedFileIds({ deleted: [1, '', 'x'] }, 'a'))
      .toEqual(['a', 'x'])
  })
})
