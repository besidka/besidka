export const ARTIFACT_CONSENT_ERROR_CODE = 'ARTIFACT_CONSENT_REQUIRED'

/**
 * Version of the consent texts below. A consent counts only for the version
 * it was given for, so a new version asks each person again the next time
 * they use the feature. The spec
 * `tests/unit/utils/artifact-consent.spec.ts` fails when the wording changes
 * without a decision on this version.
 */
export const ARTIFACT_CONSENT_VERSION = '2026-12-a'

/**
 * What an artifact consent covers. `storage` is saved progress and `ai` is
 * the model requests of an artifact. They are separate consents: neither one
 * covers the other, and the account consent covers neither.
 */
export const artifactConsentPurposes = ['storage', 'ai'] as const

export type ArtifactConsentPurpose = typeof artifactConsentPurposes[number]

export interface ArtifactConsentText {
  label: string
  explanation: string
  /** The rest of the sentence that starts with "I explicitly consent". */
  statement: string
}

export const ARTIFACT_CONSENT_LEAD = 'I explicitly consent'

export const artifactConsentTexts: Record<
  ArtifactConsentPurpose,
  ArtifactConsentText
> = {
  storage: {
    label: 'Saved progress in artifacts',
    explanation: 'An artifact decides itself what it saves, such as your '
      + 'answers, scores and entries, starting with what you have entered so '
      + 'far. This can include sensitive information, '
      + 'such as details about your health, beliefs or politics. Besidka '
      + 'keeps it in your account until you reset the progress, delete the '
      + 'artifact or your account, or withdraw this consent. This consent is '
      + 'for all your artifacts.',
    statement: 'to Besidka storing what my artifacts save for me, including '
      + 'any sensitive information in it.',
  },
  ai: {
    label: 'AI requests from artifacts',
    explanation: 'A request can include what you entered in the artifact, '
      + 'also sensitive information, such as details about your health, '
      + 'beliefs or politics. Besidka sends it to the AI provider or gateway '
      + 'that you choose for the request and does not keep the request or the '
      + 'answer. This consent is for all your artifacts.',
    statement: 'to Besidka sending the requests of my artifacts, including '
      + 'any sensitive information in them, to the AI provider or gateway '
      + 'that I choose.',
  },
}

export function isArtifactConsentPurpose(
  value: unknown,
): value is ArtifactConsentPurpose {
  return typeof value === 'string'
    && (artifactConsentPurposes as readonly string[]).includes(value)
}
