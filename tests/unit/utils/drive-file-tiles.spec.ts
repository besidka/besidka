import { describe, expect, it } from 'vitest'
import { HIDDEN_FILE_MEDIA_TYPE } from '#shared/utils/files'
import {
  getDriveReferenceLink,
  matchDriveFileTiles,
} from '../../../app/utils/drive-file-tiles'

const FILE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz'
const LINK = `https://drive.google.com/open?id=${FILE_ID}`

function filePart(storageKey: string) {
  return {
    type: 'file',
    url: `/files/${storageKey}`,
    filename: `${storageKey}.xlsx`,
    mediaType: 'text/csv',
  }
}

function drivePart(link: string = LINK) {
  return {
    type: 'data-drive-file',
    data: { driveFileId: FILE_ID, name: 'Plan', mimeType: 'text/csv', link },
  }
}

function userMessage(parts: unknown[]) {
  return { role: 'user', parts } as never
}

describe('utils/drive-file-tiles', () => {
  it('matches a reference to the file part right before it', () => {
    const result = matchDriveFileTiles(userMessage([
      { type: 'text', text: 'Hi' },
      filePart('k-one'),
      drivePart(),
    ]))

    expect(result.linksByFilePartIndex.get(1)).toBe(LINK)
    expect([...result.matchedReferenceIndexes]).toEqual([2])
  })

  it('leaves a reference without a file part before it unmatched', () => {
    const result = matchDriveFileTiles(userMessage([
      { type: 'text', text: 'Hi' },
      drivePart(),
    ]))

    expect(result.linksByFilePartIndex.size).toBe(0)
    expect(result.matchedReferenceIndexes.size).toBe(0)
  })

  it('does not match a hidden file, a name-only reference or a foreign link',
    () => {
      const hidden = {
        type: 'file',
        url: '/files/k-hidden',
        mediaType: HIDDEN_FILE_MEDIA_TYPE,
      }

      expect(matchDriveFileTiles(userMessage([hidden, drivePart()]))
        .matchedReferenceIndexes.size).toBe(0)
      expect(matchDriveFileTiles(userMessage([filePart('k'), drivePart('')]))
        .matchedReferenceIndexes.size).toBe(0)
      expect(matchDriveFileTiles(userMessage([
        filePart('k'),
        drivePart('https://evil.example/x'),
      ])).matchedReferenceIndexes.size).toBe(0)
    })

  it('matches nothing for an assistant message', () => {
    const result = matchDriveFileTiles({
      role: 'assistant',
      parts: [filePart('k-one'), drivePart()],
    } as never)

    expect(result.matchedReferenceIndexes.size).toBe(0)
  })

  it('accepts only links on the Drive host', () => {
    expect(getDriveReferenceLink(LINK)).toBe(LINK)
    expect(getDriveReferenceLink('https://evil.example/')).toBeNull()
    expect(getDriveReferenceLink('')).toBeNull()
  })
})
