import { describe, expect, it } from 'vitest'
import {
  getDeletedFilesMessage,
  isDeleteIncomplete,
  readDeletedFileIds,
} from '../../../app/utils/deleted-file-ids'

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

describe('isDeleteIncomplete', () => {
  it('is true only for an explicit incomplete flag', () => {
    expect(isDeleteIncomplete({ deleted: ['a'], incomplete: true }))
      .toBe(true)
    expect(isDeleteIncomplete({ deleted: ['a'] })).toBe(false)
    expect(isDeleteIncomplete({ incomplete: 'true' })).toBe(false)
    expect(isDeleteIncomplete(undefined)).toBe(false)
  })
})

describe('getDeletedFilesMessage', () => {
  it('names the older versions that went along', () => {
    expect(getDeletedFilesMessage(1, 1)).toBe('File deleted successfully')
    expect(getDeletedFilesMessage(3, 3)).toBe('3 files deleted successfully')
    expect(getDeletedFilesMessage(1, 2))
      .toBe('File deleted with 1 older document version')
    expect(getDeletedFilesMessage(2, 6))
      .toBe('2 files deleted with 4 older document versions')
  })
})
