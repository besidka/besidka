export const GUIDE_ONLY_SUBJECT_IDS = ['google-oauth-client'] as const

export type GuideOnlySubjectId = typeof GUIDE_ONLY_SUBJECT_IDS[number]

export interface GuideOnlySubject {
  keysPath: string
  ctaHeading: string
  ctaDescription: string
  ctaLabel: string
}

const GUIDE_ONLY_SUBJECTS: Record<GuideOnlySubjectId, GuideOnlySubject> = {
  'google-oauth-client': {
    keysPath: '/profile/keys?tab=google',
    ctaHeading: 'Got your client? Connect it in Besidka',
    ctaDescription: 'Save the client ID and secret on the Google tab of API '
      + 'Keys, then connect your Google account. The client is your own, so '
      + 'you stay in control of it in Google Cloud.',
    ctaLabel: 'Open the Google tab',
  },
}

export function isGuideOnlySubjectId(
  value: unknown,
): value is GuideOnlySubjectId {
  return typeof value === 'string'
    && (GUIDE_ONLY_SUBJECT_IDS as readonly string[]).includes(value)
}

export function getGuideOnlySubject(value: unknown): GuideOnlySubject | null {
  if (!isGuideOnlySubjectId(value)) {
    return null
  }

  return GUIDE_ONLY_SUBJECTS[value]
}
