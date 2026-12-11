import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import SkillInvocation from '../../../../app/components/Chat/SkillInvocation.vue'

enableAutoUnmount(afterEach)

function testId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Chat/SkillInvocation', () => {
  it('shows a built-in command as a chip that opens nothing', async () => {
    const wrapper = await mountSuspended(SkillInvocation, {
      props: {
        message: {
          parts: [
            { type: 'text', text: '7d' },
            { type: 'data-command-invocation', data: { command: 'stats' } },
          ],
        },
      },
    })
    const chip = wrapper.get(testId('builtin-command-chip'))

    expect(chip.text()).toContain('Built-in')
    expect(chip.text()).toContain('/stats')
    expect(chip.element.tagName).toBe('SPAN')
    expect(chip.attributes('data-tooltip'))
      .toBe('Your models, tokens, cost and active days')
    expect(wrapper.find(testId('skill-invocation-chip')).exists()).toBe(false)
  })

  it('shows the attached skill above the text of a sent message', async () => {
    const wrapper = await mountSuspended(SkillInvocation, {
      props: {
        message: {
          parts: [
            { type: 'text', text: 'summarize this' },
            {
              type: 'data-skill-invocation',
              data: { skillId: 'skl1', name: 'writing-style', version: 2 },
            },
          ],
        },
      },
    })

    expect(wrapper.get(testId('skill-invocation-chip')).text())
      .toContain('writing-style')
    expect(wrapper.get(testId('skill-invocation-chip')).attributes('aria-label'))
      .toBe('Skill writing-style. Open to read it.')
    expect(wrapper.html()).toContain('lucide:sparkles')
  })

  it('opens the preview when the chip is clicked', async () => {
    const preview = useSkillPreview()

    preview.close()

    const wrapper = await mountSuspended(SkillInvocation, {
      props: {
        message: {
          parts: [{
            type: 'data-skill-invocation',
            data: { skillId: 'skl1', name: 'writing-style', version: 2 },
          }],
        },
      },
    })

    await wrapper.get(testId('skill-invocation-chip')).trigger('click')

    expect(preview.skillId.value).toBe('skl1')
    preview.close()
  })

  it('renders nothing for a message without an invocation', async () => {
    const wrapper = await mountSuspended(SkillInvocation, {
      props: { message: { parts: [{ type: 'text', text: 'hi' }] } },
    })

    expect(wrapper.find(testId('skill-invocation')).exists()).toBe(false)
  })
})
