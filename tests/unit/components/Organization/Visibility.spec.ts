import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import Visibility from '../../../../app/components/Organization/Visibility.vue'

async function readTelemetryText(telemetryHost?: string | null) {
  const wrapper = await mountSuspended(Visibility, { props: { telemetryHost } })

  return wrapper
    .get('[data-testid="organization-visibility-telemetry"]')
    .text()
    .replace(/\s+/g, ' ')
}

describe('what an organization sees', () => {
  it('names the service that gets the data of the members', async () => {
    const text = await readTelemetryText('api.axiom.co')

    expect(text).toContain('This organization sends')
    expect(text).toContain('a record of each of your requests')
    expect(text).toContain('your email address, the exact time')
    expect(text).toContain('api.axiom.co')
  })

  it.each([undefined, null])('says that it can happen (%s)', async (host) => {
    const text = await readTelemetryText(host)

    expect(text).toContain('The organization can also send')
    expect(text).toContain('a record of each of your requests')
    expect(text).toContain('your email address, the exact time')
    expect(text).toContain('What is in your chats never goes there.')
  })
})
