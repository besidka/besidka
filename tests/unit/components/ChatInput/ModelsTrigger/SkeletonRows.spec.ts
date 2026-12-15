import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import SkeletonRows
  from '../../../../../app/components/ChatInput/ModelsTrigger/SkeletonRows.vue'

enableAutoUnmount(afterEach)

describe('ChatInput/ModelsTrigger/SkeletonRows', () => {
  it('renders fourteen hidden placeholder rows by default', async () => {
    const wrapper = await mountSuspended(SkeletonRows)

    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.findAll(':scope > div')).toHaveLength(14)
  })

  it('renders the requested number of rows', async () => {
    const wrapper = await mountSuspended(SkeletonRows, {
      props: { count: 3 },
    })

    expect(wrapper.findAll(':scope > div')).toHaveLength(3)
  })
})
