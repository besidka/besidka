import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Notice from '~/components/ChatInput/ReadAloud/Notice.vue'
import type { ReadAloudNotice } from '~/types/read-aloud'

enableAutoUnmount(afterEach)

function mountNotice(notice: ReadAloudNotice) {
  return mountSuspended(Notice, { props: { notice } })
}

beforeEach(() => {
  vi.stubGlobal('speechSynthesis', {})
  vi.stubGlobal('SpeechSynthesisUtterance', vi.fn())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ChatInput ReadAloud Notice', () => {
  it('says who gets the text and what it costs before the first use',
    async () => {
      const wrapper = await mountNotice({
        kind: 'first-use',
        recipients: 'OpenRouter and on to Google',
        price: 'about $0.01 a minute',
        dataNote: 'Kept for 30 days.',
      })

      expect(wrapper.text())
        .toContain('goes to OpenRouter and on to Google with your own key')
      expect(wrapper.text()).toContain('about $0.01 a minute')
      expect(wrapper.text()).toContain('made by AI')
      expect(wrapper.text()).toContain('Kept for 30 days.')
      expect(wrapper.get('a').attributes('to'))
        .toBe('/privacy-policy#read-aloud')

      await wrapper.get('[data-testid="read-aloud-notice-start"]')
        .trigger('click')
      await wrapper.get('[data-testid="read-aloud-notice-device"]')
        .trigger('click')
      await wrapper.get('[data-testid="read-aloud-notice-dismiss"]')
        .trigger('click')

      expect(wrapper.emitted('start')).toHaveLength(1)
      expect(wrapper.emitted('use-device')).toHaveLength(1)
      expect(wrapper.emitted('dismiss')).toHaveLength(1)
    })

  it('leads to the key that is missing or refused', async () => {
    const missing = await mountNotice({
      kind: 'no-key', providerName: 'xAI', route: 'xai',
    })

    expect(missing.get('[data-testid="read-aloud-notice-keys"]')
      .attributes('to')).toBe('/profile/keys?provider=xai')

    const failed = await mountNotice({
      kind: 'failed',
      message: 'xAI refused your key',
      fix: 'Check your key.',
      keyRoute: 'xai',
    })

    expect(failed.text()).toContain('xAI refused your key. Check your key.')
    expect(failed.find('[data-testid="read-aloud-notice-keys"]').exists())
      .toBe(true)
  })

  it('leads to Preferences when the device has no voice', async () => {
    const wrapper = await mountNotice({ kind: 'no-device-voice' })

    expect(wrapper.get('[data-testid="read-aloud-notice-preferences"]')
      .attributes('to')).toBe('/profile/preferences#voice-input')
    expect(wrapper.find('[data-testid="read-aloud-notice-device"]').exists())
      .toBe(false)
  })
})
