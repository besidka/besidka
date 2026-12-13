import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EditButton from '../../../../../app/components/Profile/Photo/EditButton.vue'
import UiCountdownButton from '../../../../../app/components/ui/CountdownButton.vue'

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  deletePhoto: vi.fn(async () => true),
}))

mockNuxtImport('useProfilePhotoModal', () => {
  return () => ({ open: mocks.open })
})

mockNuxtImport('useProfilePhotoDeletion', () => {
  return () => ({
    isDeleting: { value: false },
    deletePhoto: mocks.deletePhoto,
  })
})

describe('Profile/Photo/EditButton', () => {
  beforeEach(() => {
    mocks.open.mockReset()
    mocks.deletePhoto.mockClear()
  })

  it('opens the dialog straight away when there is no photo', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: false },
    })

    expect(wrapper.find('[data-testid="profile-avatar-menu"]').exists())
      .toBe(false)

    await wrapper.get('[data-testid="profile-avatar-edit"]').trigger('click')

    expect(mocks.open).toHaveBeenCalledTimes(1)
  })

  it('offers Change photo and Delete photo when there is one', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: true },
    })

    expect(wrapper.get('[data-testid="profile-avatar-menu-list"]').text())
      .toContain('Change photo')
    expect(wrapper.get('[data-testid="profile-avatar-delete"]').text())
      .toContain('Delete photo')
    expect(wrapper.text()).not.toContain('Remove')

    await wrapper.get('[data-testid="profile-avatar-change"]')
      .trigger('click')

    expect(mocks.open).toHaveBeenCalledTimes(1)
  })

  it('deletes only after the countdown confirms', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: true },
    })

    await wrapper.get('[data-testid="profile-avatar-delete"]')
      .trigger('click')

    expect(mocks.deletePhoto).not.toHaveBeenCalled()

    wrapper.findComponent(UiCountdownButton).vm.$emit('confirm')

    expect(mocks.deletePhoto).toHaveBeenCalledTimes(1)
  })
})
