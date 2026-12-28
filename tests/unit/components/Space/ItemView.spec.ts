import type { SpaceItemContent } from '#shared/types/space-sharing.d'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import ItemView from '../../../../app/components/Space/ItemView.vue'

const panel = vi.hoisted(() => ({ open: vi.fn(), close: vi.fn() }))
const panelState = shallowRef<{ artifactId: string } | null>(null)

mockNuxtImport('useArtifactPanel', () => {
  return () => ({ ...panel, state: panelState })
})

enableAutoUnmount(afterEach)

const artifact: SpaceItemContent = {
  kind: 'artifact', artifactId: 'art-1', artifactKind: 'html', version: 3,
}
const document: SpaceItemContent = {
  kind: 'document',
  format: 'docx',
  version: 1,
  file: { storageKey: 'offer.docx', name: 'Offer.docx', size: 10 },
  spec: null,
}

async function mountView(content: SpaceItemContent, canCopy = true) {
  return await mountSuspended(ItemView, {
    props: {
      title: 'Offer',
      content,
      artifactSource: 'space-share',
      shareSlug: 'share-1',
      canCopy,
      isCopying: false,
    },
    slots: { about: () => 'Shared by Alice' },
  })
}

function byId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Space/ItemView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    panelState.value = null
  })

  it('runs an artifact in the panel and closes it on leave', async () => {
    const wrapper = await mountView(artifact)

    panel.open.mockClear()
    await wrapper.get(byId('space-item-open')).trigger('click')

    expect(panel.open).toHaveBeenCalledWith({
      artifactId: 'art-1',
      version: 3,
      kind: 'html',
      title: 'Offer',
      source: 'space-share',
      shareSlug: 'share-1',
    })
    expect(wrapper.find(byId('space-item-download')).exists()).toBe(false)

    panelState.value = { artifactId: 'art-1' }
    wrapper.unmount()

    expect(panel.close).toHaveBeenCalledOnce()
  })

  it('offers the file of a document', async () => {
    const wrapper = await mountView(document)

    expect(wrapper.get(byId('space-item-download')).attributes('href'))
      .toContain('/files/offer.docx')
    expect(wrapper.find(byId('space-item-no-preview')).exists()).toBe(true)
    expect(wrapper.get(byId('space-item-about')).text())
      .toBe('Shared by Alice')
    expect(panel.open).not.toHaveBeenCalled()
  })

  it('offers a copy to a reader and not to the author', async () => {
    const reader = await mountView(document)

    await reader.get(byId('space-item-copy')).trigger('click')

    expect(reader.emitted('copy')).toHaveLength(1)
    expect((await mountView(document, false)).find(byId('space-item-copy'))
      .exists()).toBe(false)
  })
})
