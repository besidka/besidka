import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it } from 'vitest'
import { computed, nextTick, shallowRef } from 'vue'
import ScopePicker from '../../../../app/components/OAuth/ScopePicker.vue'

const ALL_SCOPES = [
  'openid',
  'profile',
  'email',
  'offline_access',
  'chats:read',
  'projects:read',
  'memory:read',
  'files:read',
  'settings:read',
  'artifacts:read',
  'connectors:read',
  'skills:read',
  'projects:write',
  'memory:write',
  'chats:write',
  'files:write',
  'settings:write',
  'artifacts:write',
  'artifacts:share',
  'connectors:write',
  'skills:write',
  'data:delete',
]

const isAdmin = shallowRef<boolean>(false)

mockNuxtImport('useIsAdmin', () => {
  return () => computed(() => isAdmin.value)
})

function lastSelection(wrapper: any): string[] {
  const events = wrapper.emitted('update:modelValue') as string[][][]

  return events.at(-1)![0]!
}

describe('OAuth scope picker', () => {
  beforeEach(() => {
    isAdmin.value = false
  })

  it('hides admin:features from non-admins', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: [...ALL_SCOPES, 'admin:features'], modelValue: [] },
    })

    expect(wrapper.find('[data-testid="oauth-scope-admin:features"]').exists())
      .toBe(false)
  })

  it('keeps the selection when the admin state arrives late', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: [...ALL_SCOPES, 'admin:features'], modelValue: [] },
    })

    await wrapper.setProps({ modelValue: ['chats:read', 'memory:write'] })
    isAdmin.value = true
    await nextTick()

    expect(lastSelection(wrapper)).toEqual(['chats:read', 'memory:write'])
    expect(wrapper.find('[data-testid="oauth-scope-admin:features"]').exists())
      .toBe(true)
  })

  it('shows admin:features to admins, unticked', async () => {
    isAdmin.value = true

    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: [...ALL_SCOPES, 'admin:features'], modelValue: [] },
    })
    const checkbox = wrapper.get('[data-testid="oauth-scope-admin:features"]')

    expect((checkbox.element as HTMLInputElement).checked).toBe(false)
    expect(lastSelection(wrapper)).not.toContain('admin:features')
    expect(wrapper.text()).toContain('Manage feature access (admin)')
  })

  describe('after an earlier connection', () => {
    const scopes = [
      'openid',
      'chats:read',
      'files:read',
      'chats:write',
      'data:delete',
    ]
    const choice = '[data-testid="oauth-previous-choice"]'
    const restore = '[data-testid="oauth-restore-previous"]'

    function mountRepeat(isSameClient: boolean, allowed: string[]) {
      return mountSuspended(ScopePicker, {
        props: {
          scopes,
          modelValue: [],
          previous: { isSameClient, scopes: allowed },
        },
      })
    }

    function noteOf(
      wrapper: Awaited<ReturnType<typeof mountRepeat>>,
      scope: string,
    ): string | null {
      const note = wrapper.find(`[data-testid="oauth-scope-note-${scope}"]`)

      return note.exists() ? note.text() : null
    }

    it('starts the same client from its stored choice and marks the rest',
      async () => {
        const wrapper = await mountRepeat(
          true,
          ['openid', 'chats:read', 'chats:write'],
        )

        expect(lastSelection(wrapper)).toEqual(['chats:read', 'chats:write'])
        expect(noteOf(wrapper, 'chats:write')).toBeNull()
        expect(noteOf(wrapper, 'files:read')).toBe('Not allowed last time')
        expect(noteOf(wrapper, 'data:delete')).toBe('Not allowed last time')
        expect(wrapper.get(choice).text()).toContain('What you allowed last')
        expect(wrapper.find(restore).exists()).toBe(false)
        expect(wrapper.get('[data-testid="oauth-write-warning"]').text())
          .not.toContain('off unless you turn it on')
      })

    it('never ticks a write scope for another client by itself', async () => {
      const wrapper = await mountRepeat(
        false,
        ['chats:read', 'chats:write', 'data:delete'],
      )

      expect(lastSelection(wrapper)).toEqual(['chats:read'])
      expect(noteOf(wrapper, 'chats:write')).toBe('Allowed last time')
      expect(noteOf(wrapper, 'data:delete')).toBe('Allowed last time')
      expect(noteOf(wrapper, 'files:read')).toBe('Not allowed last time')

      await wrapper.setProps({ modelValue: ['chats:read'] })
      await wrapper.get(restore).trigger('click')

      expect(lastSelection(wrapper))
        .toEqual(['chats:read', 'chats:write', 'data:delete'])
    })

    it('offers nothing to restore when only read scopes were allowed',
      async () => {
        const wrapper = await mountRepeat(false, ['chats:read'])

        expect(wrapper.find(choice).exists()).toBe(true)
        expect(wrapper.find(restore).exists()).toBe(false)
      })

    it('offers and restores nothing the app did not ask for or the user may '
      + 'not give', async () => {
      const wrapper = await mountSuspended(ScopePicker, {
        props: {
          scopes: ['chats:read', 'admin:features'],
          modelValue: [],
          previous: {
            isSameClient: false,
            scopes: ['chats:read', 'memory:write', 'admin:features'],
          },
        },
      })

      expect(lastSelection(wrapper)).toEqual(['chats:read'])
      expect(wrapper.find(restore).exists()).toBe(false)
    })

    it('says nothing on a first connection', async () => {
      const wrapper = await mountSuspended(ScopePicker, {
        props: { scopes, modelValue: [], previous: null },
      })

      expect(wrapper.find(choice).exists()).toBe(false)
      expect(noteOf(wrapper, 'data:delete')).toBeNull()
    })
  })

  it('selects read scopes and leaves write scopes off by default', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    expect(lastSelection(wrapper)).toEqual([
      'chats:read',
      'projects:read',
      'memory:read',
      'files:read',
      'settings:read',
      'artifacts:read',
      'connectors:read',
      'skills:read',
    ])
  })

  it('leaves the artifact write scopes unticked with the warning style',
    async () => {
      const wrapper = await mountSuspended(ScopePicker, {
        props: { scopes: ALL_SCOPES, modelValue: [] },
      })

      await wrapper.setProps({ modelValue: lastSelection(wrapper) })

      for (const scope of ['artifacts:write', 'artifacts:share']) {
        const checkbox = wrapper.get(`[data-testid="oauth-scope-${scope}"]`)

        expect((checkbox.element as HTMLInputElement).checked, scope)
          .toBe(false)
        expect(checkbox.classes(), scope).toContain('checkbox-warning')
      }

      const readCheckbox = wrapper.get(
        '[data-testid="oauth-scope-artifacts:read"]',
      )

      expect((readCheckbox.element as HTMLInputElement).checked).toBe(true)
      expect(wrapper.text())
        .toContain('Read your artifacts and their share links')
      expect(wrapper.text()).toContain('Create and edit your artifacts')
      expect(wrapper.text())
        .toContain('Publish artifacts as public links (up to 30 days)')
      expect(wrapper.get('[data-testid="oauth-write-warning"]').text())
        .toContain('public link')
    })

  it('ticks connectors:read and leaves connectors:write off with the '
    + 'warning style', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })

    const readCheckbox = wrapper.get(
      '[data-testid="oauth-scope-connectors:read"]',
    )
    const writeCheckbox = wrapper.get(
      '[data-testid="oauth-scope-connectors:write"]',
    )

    expect((readCheckbox.element as HTMLInputElement).checked).toBe(true)
    expect((writeCheckbox.element as HTMLInputElement).checked).toBe(false)
    expect(writeCheckbox.classes()).toContain('checkbox-warning')
    expect(lastSelection(wrapper)).not.toContain('connectors:write')
    expect(wrapper.text()).toContain(
      'See your connectors: names and addresses, never their keys',
    )
    expect(wrapper.text()).toContain(
      'Add, change and delete connectors, and disconnect Google. New ones '
      + 'start switched off; you switch them on in Besidka',
    )
    expect(wrapper.get('[data-testid="oauth-write-warning"]').text())
      .toContain('cannot switch one on')
  })

  it('ticks skills:read and leaves skills:write off with the warning style',
    async () => {
      const wrapper = await mountSuspended(ScopePicker, {
        props: { scopes: ALL_SCOPES, modelValue: [] },
      })

      await wrapper.setProps({ modelValue: lastSelection(wrapper) })

      const readCheckbox = wrapper.get(
        '[data-testid="oauth-scope-skills:read"]',
      )
      const writeCheckbox = wrapper.get(
        '[data-testid="oauth-scope-skills:write"]',
      )

      expect((readCheckbox.element as HTMLInputElement).checked).toBe(true)
      expect((writeCheckbox.element as HTMLInputElement).checked).toBe(false)
      expect(writeCheckbox.classes()).toContain('checkbox-warning')
      expect(lastSelection(wrapper)).not.toContain('skills:write')
      expect(wrapper.text()).toContain('See your skills and their full text')
      expect(wrapper.text()).toContain(
        'Add, change and delete skills. New skills are saved switched off, '
        + 'and changes wait for your confirmation',
      )
      expect(wrapper.get('[data-testid="oauth-write-warning"]').text())
        .toContain('new ones stay switched off')
    })

  it('adds artifacts:share only when the user ticks it', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })
    await wrapper.find('[data-testid="oauth-scope-artifacts:share"]')
      .trigger('change')

    expect(lastSelection(wrapper)).toContain('artifacts:share')
  })

  it('renders write scope checkboxes unchecked', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })

    const read = wrapper.find('[data-testid="oauth-scope-chats:read"]')
    const projectsWrite = wrapper.find(
      '[data-testid="oauth-scope-projects:write"]',
    )
    const memoryWrite = wrapper.find('[data-testid="oauth-scope-memory:write"]')

    expect((read.element as HTMLInputElement).checked).toBe(true)
    expect((projectsWrite.element as HTMLInputElement).checked).toBe(false)
    expect((memoryWrite.element as HTMLInputElement).checked).toBe(false)
  })

  it('shows the write warning only when write scopes are requested',
    async () => {
      const withWrite = await mountSuspended(ScopePicker, {
        props: { scopes: ALL_SCOPES, modelValue: [] },
      })
      const readOnly = await mountSuspended(ScopePicker, {
        props: { scopes: ['openid', 'chats:read'], modelValue: [] },
      })

      expect(withWrite.find('[data-testid="oauth-write-warning"]').exists())
        .toBe(true)
      expect(readOnly.find('[data-testid="oauth-write-warning"]').exists())
        .toBe(false)
    })

  it('renders the delete scope unchecked with the warning style', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })

    const dataDelete = wrapper.find('[data-testid="oauth-scope-data:delete"]')

    expect((dataDelete.element as HTMLInputElement).checked).toBe(false)
    expect(dataDelete.classes()).toContain('checkbox-warning')
    expect(lastSelection(wrapper)).not.toContain('data:delete')
    expect(wrapper.find('[data-testid="oauth-write-warning"]').text())
      .toContain('permanently delete')
  })

  it('adds the delete scope only when the user ticks it', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })
    await wrapper.find('[data-testid="oauth-scope-data:delete"]')
      .trigger('change')

    expect(lastSelection(wrapper)).toContain('data:delete')
  })

  it('lists identity scopes as implicit, without checkboxes', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    expect(wrapper.find('[data-testid="oauth-scope-openid"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="oauth-identity-scopes"]').text())
      .toContain('Stay connected')
  })

  it('adds a write scope when the user ticks it', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: { scopes: ALL_SCOPES, modelValue: [] },
    })

    await wrapper.setProps({ modelValue: lastSelection(wrapper) })
    await wrapper.find('[data-testid="oauth-scope-memory:write"]')
      .trigger('change')

    expect(lastSelection(wrapper)).toContain('memory:write')
  })
})

describe('OAuth scope picker in edit mode', () => {
  it('selects every granted scope, writes included', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: {
        scopes: ['chats:read', 'chats:write', 'data:delete'],
        modelValue: [],
        mode: 'edit',
      },
    })

    expect(lastSelection(wrapper)).toEqual([
      'chats:read',
      'chats:write',
      'data:delete',
    ])
  })

  it('does not show the grant-time write warning', async () => {
    const wrapper = await mountSuspended(ScopePicker, {
      props: {
        scopes: ['chats:read', 'chats:write'],
        modelValue: [],
        mode: 'edit',
      },
    })

    expect(wrapper.find('[data-testid="oauth-write-warning"]').exists())
      .toBe(false)
  })
})
