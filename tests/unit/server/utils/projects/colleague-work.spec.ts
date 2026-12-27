import { describe, expect, it } from 'vitest'
import {
  holdsWorkOfColleagues,
} from '~~/server/utils/projects/colleague-work'

describe('holdsWorkOfColleagues', () => {
  it.each([
    ['no project', null, false],
    ['a private project', { audience: null, instructionsUpdatedBy: null },
      false],
    ['own last words', { audience: null, instructionsUpdatedBy: 1 }, false],
    ['a shared project', { audience: 'people', instructionsUpdatedBy: 1 },
      true],
    ['words of a colleague that stayed after sharing stopped',
      { audience: null, instructionsUpdatedBy: 2 }, true],
    ['words of a deleted person', { audience: null, instructionsUpdatedBy: 0 },
      true],
  ])('answers for %s', (_name, project, expected) => {
    expect(holdsWorkOfColleagues(project, 1)).toBe(expected)
  })
})
