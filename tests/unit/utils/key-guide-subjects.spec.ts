import { describe, expect, it } from 'vitest'
import { providerMeta } from '#shared/utils/provider-meta'
import {
  GUIDE_ONLY_SUBJECT_IDS,
  getGuideOnlySubject,
  isGuideOnlySubjectId,
} from '#shared/utils/key-guide-subjects'
import { resolveSafeNextPath } from '#shared/utils/auth-redirect'

describe('GUIDE_ONLY_SUBJECT_IDS', () => {
  it('lists the own Google client guide', () => {
    expect(GUIDE_ONLY_SUBJECT_IDS).toContain('google-oauth-client')
  })

  it('never collides with a provider id', () => {
    for (const subjectId of GUIDE_ONLY_SUBJECT_IDS) {
      expect(Object.hasOwn(providerMeta, subjectId)).toBe(false)
    }
  })
})

describe('isGuideOnlySubjectId', () => {
  it('accepts a guide-only subject id', () => {
    expect(isGuideOnlySubjectId('google-oauth-client')).toBe(true)
  })

  it.each([
    'google',
    'openrouter',
    'not-a-subject',
    'constructor',
    '__proto__',
    '',
    undefined,
    null,
    42,
  ])('rejects %j', (value) => {
    expect(isGuideOnlySubjectId(value)).toBe(false)
  })
})

describe('getGuideOnlySubject', () => {
  it('returns the call to action of the own Google client guide', () => {
    expect(getGuideOnlySubject('google-oauth-client')).toMatchObject({
      keysPath: '/profile/keys?tab=google',
      ctaLabel: 'Open the Google tab',
    })
  })

  it.each(['google', 'constructor', undefined])(
    'returns null for %j',
    (value) => {
      expect(getGuideOnlySubject(value)).toBeNull()
    },
  )

  it('points every subject at a keys path the sign-up redirect accepts', () => {
    for (const subjectId of GUIDE_ONLY_SUBJECT_IDS) {
      const subject = getGuideOnlySubject(subjectId)

      expect(subject).not.toBeNull()
      expect(resolveSafeNextPath(subject!.keysPath)).toBe(subject!.keysPath)
    }
  })
})
