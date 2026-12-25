import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  ARTIFACT_CONSENT_LEAD,
  ARTIFACT_CONSENT_VERSION,
  artifactConsentPurposes,
  artifactConsentTexts,
  isArtifactConsentPurpose,
} from '#shared/utils/artifact-consent'

const TEXT_HASHES: Record<string, string> = {
  '2026-12-a': 'a1f439924991d33b55c6967d1712c4658ea202958e82e63b84c6b82c435a61a4',
}

describe('artifact consent texts (BES-740)', () => {
  /**
   * When this fails, the wording changed. If the meaning changed too, set a
   * new version, so everyone is asked again, and add its hash. Correct the
   * hash of the current version only for a change without a new meaning.
   */
  it('keeps the wording that the current version stands for', () => {
    const text = JSON.stringify([ARTIFACT_CONSENT_LEAD, artifactConsentTexts])

    expect(createHash('sha256').update(text).digest('hex'))
      .toBe(TEXT_HASHES[ARTIFACT_CONSENT_VERSION])
  })

  it('has a text for every purpose that names sensitive information', () => {
    for (const purpose of artifactConsentPurposes) {
      const text = artifactConsentTexts[purpose]

      expect(text.explanation).toContain('sensitive information')
      expect(text.statement).toContain('sensitive information')
    }
  })

  it('accepts only known purposes', () => {
    expect(isArtifactConsentPurpose('storage')).toBe(true)
    expect(isArtifactConsentPurpose('ai')).toBe(true)
    expect(isArtifactConsentPurpose('other')).toBe(false)
    expect(isArtifactConsentPurpose(null)).toBe(false)
  })
})
