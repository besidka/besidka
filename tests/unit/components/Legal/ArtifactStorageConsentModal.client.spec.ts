import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARTIFACT_CONSENT_LEAD,
  artifactConsentTexts,
} from '#shared/utils/artifact-consent'
import ArtifactStorageConsentModal from '../../../../app/components/Legal/ArtifactStorageConsentModal.client.vue'

const mocks = vi.hoisted(() => ({
  isSaving: { value: false },
  giveArtifactConsent: vi.fn(),
}))

mockNuxtImport('useLegalConsent', () => () => ({
  isSaving: mocks.isSaving,
  giveArtifactConsent: mocks.giveArtifactConsent,
}))

enableAutoUnmount(afterEach)

function byTestId(name: string) {
  return `[data-testid="legal-artifact-storage-consent-${name}"]`
}

async function mountModal() {
  return await mountSuspended(ArtifactStorageConsentModal, {
    attachTo: document.body,
  })
}

describe('Legal artifact storage consent modal', () => {
  beforeEach(() => {
    mocks.isSaving = shallowRef(false)
    mocks.giveArtifactConsent.mockReset()
    mocks.giveArtifactConsent.mockResolvedValue(true)
  })

  it('shows the full consent text', async () => {
    const wrapper = await mountModal()
    const { label, explanation, statement } = artifactConsentTexts.storage

    expect(wrapper.text()).toContain(label)
    expect(wrapper.text()).toContain(explanation)
    expect(wrapper.text()).toContain(`${ARTIFACT_CONSENT_LEAD} ${statement}`)
  })

  it('starts unticked and saves nothing without the box', async () => {
    const wrapper = await mountModal()
    const checkbox = wrapper.get(byTestId('checkbox'))

    expect((checkbox.element as HTMLInputElement).checked).toBe(false)
    expect(wrapper.get(byTestId('continue')).attributes('disabled'))
      .toBeDefined()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.giveArtifactConsent).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('saves the consent for saved progress and closes', async () => {
    const wrapper = await mountModal()

    await wrapper.get(byTestId('checkbox')).setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(mocks.giveArtifactConsent)
      .toHaveBeenCalledExactlyOnceWith('storage')
    expect(wrapper.emitted('close')).toEqual([[true]])
  })

  it('stays open when the consent was not saved', async () => {
    mocks.giveArtifactConsent.mockResolvedValue(false)

    const wrapper = await mountModal()

    await wrapper.get(byTestId('checkbox')).setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.emitted('close')).toBeUndefined()
  })

  it('closes without a consent on Cancel', async () => {
    const wrapper = await mountModal()

    await wrapper.get(byTestId('cancel')).trigger('click')

    expect(mocks.giveArtifactConsent).not.toHaveBeenCalled()
    expect(wrapper.emitted('close')).toEqual([[false]])
  })
})
