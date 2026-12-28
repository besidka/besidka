import { describe, expect, it } from 'vitest'
import {
  holdsWorkOfColleagues,
} from '~~/server/utils/projects/colleague-work'

describe('holdsWorkOfColleagues', () => {
  const own = {
    audience: null,
    filesGivenAt: null,
    instructionsUpdatedBy: null,
  }

  it.each([
    ['no project', null, false],
    ['a private project', own, false],
    ['own last words', { ...own, instructionsUpdatedBy: 1 }, false],
    ['a shared project',
      { ...own, audience: 'people', instructionsUpdatedBy: 1 }, true],
    ['files that colleagues could add before sharing stopped',
      { ...own, filesGivenAt: new Date() }, true],
    ['words of a colleague that stayed after sharing stopped',
      { ...own, instructionsUpdatedBy: 2 }, true],
    ['words of a deleted person', { ...own, instructionsUpdatedBy: 0 }, true],
  ])('answers for %s', (_name, project, expected) => {
    expect(holdsWorkOfColleagues(project, 1)).toBe(expected)
  })
})
