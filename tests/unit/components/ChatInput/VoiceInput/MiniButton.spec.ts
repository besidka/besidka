import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import MiniButton from '~/components/ChatInput/VoiceInput/MiniButton.vue'

enableAutoUnmount(afterEach)

describe('ChatInput VoiceInput MiniButton', () => {
  it('starts dictation without taking focus from the textarea', async () => {
    const wrapper = await mountSuspended(MiniButton, {
      props: { label: 'Dictate with GPT Transcribe' },
    })
    const button = wrapper.get('[data-testid="voice-input-mini-button"]')
    const pointerdown = new Event('pointerdown', { cancelable: true })

    button.element.dispatchEvent(pointerdown)
    await button.trigger('click')

    expect(pointerdown.defaultPrevented).toBe(true)
    expect(button.attributes('aria-label')).toBe('Dictate with GPT Transcribe')
    expect(button.attributes('title')).toBeUndefined()
    expect(button.classes()).toContain('hitslop')
    expect(wrapper.emitted('start')).toHaveLength(1)
  })
})
