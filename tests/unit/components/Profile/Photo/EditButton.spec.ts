import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, shallowRef } from 'vue'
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
    isDeleting: shallowRef(false),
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

  it('keeps the menu and the countdown on a synthetic click', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: true },
      attachTo: document.body,
    })
    const menu = wrapper.get('[data-testid="profile-avatar-menu"]')
      .element as HTMLDetailsElement

    menu.open = true

    await wrapper.get('[data-testid="profile-avatar-delete"]')
      .trigger('click')

    await new Promise((resolve) => {
      setTimeout(resolve, 5)
    })

    const label = document.createElement('label')

    document.body.appendChild(label)
    label.click()
    label.remove()
    await nextTick()

    expect(menu.open).toBe(true)
    expect(
      wrapper.get('[data-countdown-state]').attributes('data-countdown-state'),
    ).toBe('counting')
    expect(mocks.deletePhoto).not.toHaveBeenCalled()

    wrapper.unmount()
  })

  it('makes the pencil a small button with a 48x48 tap area', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: true },
    })

    expect(wrapper.get('[data-testid="profile-avatar-edit"]').classes())
      .toEqual(expect.arrayContaining(['btn-xs', 'hitslop']))
  })

  it('gives both menu rows the same button size', async () => {
    const wrapper = await mountSuspended(EditButton, {
      props: { hasPhoto: true },
    })
    const change = wrapper.get('[data-testid="profile-avatar-change"]')
    const remove = wrapper.get('[data-testid="profile-avatar-delete"]')

    for (const row of [change, remove]) {
      expect(row.classes()).toEqual(
        expect.arrayContaining([
          'btn',
          'btn-sm',
          'btn-block',
          'btn-ghost',
          'pointer-coarse:min-h-12',
        ]),
      )
    }
  })
})
