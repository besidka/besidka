import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import DeepResearchSetup from '../../../../app/components/Chat/DeepResearchSetup.vue'

const stubs = {
  ChatDeepResearchStart: {
    name: 'ChatDeepResearchStart',
    props: ['topic', 'answers', 'reasoning'],
    emits: ['start', 'cancel'],
    template: '<div data-testid="start-stub" />',
  },
  ChatDeepResearchClarify: {
    name: 'ChatDeepResearchClarify',
    props: ['clarification', 'loading', 'submitLabel'],
    emits: ['submit', 'skip'],
    template: '<div data-testid="clarify-stub" />',
  },
}

function mountSetup(props: Record<string, unknown>) {
  return mountSuspended(DeepResearchSetup, {
    props: {
      topic: 'Bees',
      clarification: null,
      answers: null,
      isClarifying: false,
      ...props,
    },
    global: { stubs },
  })
}

describe('Chat/DeepResearchSetup', () => {
  it('shows the topic and the questions first', async () => {
    const wrapper = await mountSetup({ isClarifying: true })
    const clarify = wrapper.getComponent({ name: 'ChatDeepResearchClarify' })

    expect(wrapper.get('[data-testid="research-topic"]').text())
      .toContain('Bees')
    expect(clarify.props('loading')).toBe(true)
    expect(wrapper.find('[data-testid="start-stub"]').exists()).toBe(false)

    clarify.vm.$emit('skip')

    expect(wrapper.emitted('answer')).toEqual([[[]]])
  })

  it('shows the start card once the questions are answered', async () => {
    const wrapper = await mountSetup({
      answers: [],
      itemClass: 'mt-3',
      reasoning: 'high',
    })
    const start = wrapper.getComponent({ name: 'ChatDeepResearchStart' })

    expect(wrapper.find('[data-testid="clarify-stub"]').exists()).toBe(false)
    expect(start.classes()).toContain('mt-3')
    expect(start.props('reasoning')).toBe('high')

    start.vm.$emit('cancel')

    expect(wrapper.emitted('cancel')).toHaveLength(1)
  })
})
