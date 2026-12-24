import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import DetailHeader from '../../../../../app/components/Profile/Skills/DetailHeader.vue'
import { createSkillDetail } from '../../../../setup/helpers/skills-ui'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  confirm: vi.fn(),
  refreshNuxtData: vi.fn(),
}))

const detail = ref<unknown>(null)

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useConfirm', () => mocks.confirm)
mockNuxtImport('refreshNuxtData', () => mocks.refreshNuxtData)
mockNuxtImport('useLazyFetch', () => {
  return () => ({
    data: detail,
    status: ref('success'),
    error: ref(null),
    refresh: vi.fn(),
  })
})

enableAutoUnmount(afterEach)

function testId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Profile/Skills/DetailHeader', () => {
  beforeEach(() => {
    mocks.fetch.mockReset()
    mocks.fetch.mockResolvedValue({})
    mocks.confirm.mockReset()
    mocks.refreshNuxtData.mockReset()
    detail.value = createSkillDetail({ id: 'S1', enabled: false })
  })

  it('opens the editor from the Edit button', async () => {
    useSkillEditSession().close()
    detail.value = createSkillDetail({ id: 'S1', name: 'review-pr' })

    const wrapper = await mountSuspended(DetailHeader, {
      props: { skillId: 'S1' },
    })
    const edit = wrapper.get(testId('skill-detail-edit'))

    expect(edit.text()).toBe('Edit')
    expect(edit.attributes('aria-label')).toBe('Edit review-pr')

    await edit.trigger('click')

    expect(useSkillEditSession().skillId.value).toBe('S1')
    useSkillEditSession().close()
  })
})
