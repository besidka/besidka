import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import LimitedUse from '../../../../../app/components/Profile/Google/LimitedUse.vue'

enableAutoUnmount(afterEach)

describe('Profile/Google/LimitedUse', () => {
  it('shows Google\'s Limited Use sentence word for word', async () => {
    const wrapper = await mountSuspended(LimitedUse)

    expect(wrapper.get('[data-testid="google-limited-use"]').text()
      .replace(/\s+/g, ' ')).toContain(
      'The use of information received from Google Workspace scopes will '
      + 'adhere to the Google User Data Policy, including the Limited Use '
      + 'requirements.',
    )
  })

  it('links Google\'s policy and our Privacy Policy section', async () => {
    const wrapper = await mountSuspended(LimitedUse)
    const policyLink = wrapper.get(
      '[data-testid="google-limited-use-policy-link"]',
    )
    const privacyLink = wrapper.get(
      '[data-testid="google-limited-use-privacy-link"]',
    )

    expect(policyLink.attributes('href')).toBe(
      'https://developers.google.com/terms/api-services-user-data-policy',
    )
    expect(policyLink.attributes('rel')).toBe('noopener noreferrer')
    expect(privacyLink.attributes('href') ?? privacyLink.attributes('to'))
      .toBe('/privacy-policy#limited-use')
    expect(privacyLink.text()).toBe('More in our Privacy Policy')
  })
})
