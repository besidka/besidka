import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import Player from '~/components/ChatInput/ReadAloud/Player.vue'

enableAutoUnmount(afterEach)

const PROPS = {
  status: 'playing' as const,
  piece: 1,
  pieceCount: 4,
  cost: 0.02,
  voiceName: 'Eve',
}

describe('ChatInput ReadAloud Player', () => {
  it('shows the voice, the progress and the cost', async () => {
    const wrapper = await mountSuspended(Player, { props: PROPS })

    expect(wrapper.text()).toContain('Reading aloud')
    expect(wrapper.get('[data-testid="read-aloud-details"]').text())
      .toBe('Eve · part 2 of 4 · ~$0.02')
  })

  it('shows no price for a free voice', async () => {
    const wrapper = await mountSuspended(Player, {
      props: { ...PROPS, cost: 0, pieceCount: 1, piece: 0 },
    })

    expect(wrapper.get('[data-testid="read-aloud-details"]').text())
      .toBe('Eve')
  })

  it('pauses, continues and stops', async () => {
    const wrapper = await mountSuspended(Player, { props: PROPS })
    const toggle = wrapper.get('[data-testid="read-aloud-toggle"]')

    await toggle.trigger('click')
    await wrapper.setProps({ status: 'paused' })

    expect(toggle.attributes('aria-label')).toBe('Continue reading')

    await toggle.trigger('click')
    await wrapper.get('[data-testid="read-aloud-stop"]').trigger('click')

    expect(wrapper.emitted('pause')).toHaveLength(1)
    expect(wrapper.emitted('resume')).toHaveLength(1)
    expect(wrapper.emitted('stop')).toHaveLength(1)
  })
})
