import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref, toRef } from 'vue'
import ResearchExport from '../../../../app/components/Chat/ResearchExport.vue'

enableAutoUnmount(afterEach)

const SLUG = '01JABCDEFGHJKMNPQRSTVWXYZ0'

const mocks = vi.hoisted(() => ({
  features: new Set<string>(),
  openArtifact: vi.fn(),
  errorMessage: vi.fn(),
  context: null as { outputs: unknown[] } | null,
  respond: vi.fn(),
  fetch: vi.fn<(
    url: string,
    options?: { body: unknown },
  ) => Promise<unknown>>(),
}))

mockNuxtImport('$fetch', () => mocks.fetch)

mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => ({
    active: mocks.features.has(key),
  }))
})

mockNuxtImport('useChatRoute', () => {
  return () => ({ routeSlug: ref(SLUG) })
})

mockNuxtImport('useArtifactPanel', () => {
  return () => ({ open: mocks.openArtifact })
})

mockNuxtImport('useChatContext', () => {
  return () => ({ data: toRef(() => mocks.context) })
})

mockNuxtImport('useErrorMessage', () => mocks.errorMessage)

async function mountExport() {
  return await mountSuspended(ResearchExport, {
    attachTo: document.body,
    props: { message: { id: 'report-1' } },
    global: {
      stubs: {
        ChatArtifactCard: {
          props: ['part', 'source'],
          template: '<article data-testid="artifact">{{ source }} '
            + '{{ part.data.artifactId }} v{{ part.data.version }}</article>',
        },
        ChatDocument: {
          props: ['part'],
          template: '<article data-testid="document">'
            + '{{ part.data.format }} {{ part.data.documentId }}</article>',
        },
      },
    },
  })
}

type Wrapper = Awaited<ReturnType<typeof mountExport>>

async function choose(wrapper: Wrapper, target: string) {
  await wrapper.get(`[data-testid="research-export-${target}"]`)
    .trigger('click')
  await vi.waitFor(() => {
    expect(mocks.respond).toHaveBeenCalled()
  })
  await flushPromises()
  await vi.waitFor(() => {
    expect(wrapper.get('[data-testid="research-export-trigger"]').classes())
      .not.toContain('btn-disabled')
  })
}

describe('Chat/ResearchExport', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.respond.mockReset()
    mocks.context = null
    mocks.fetch.mockImplementation(async (url, options) => {
      return url === `/api/v1/chats/${SLUG}/research/export`
        ? mocks.respond(options?.body)
        : {}
    })
    mocks.features = new Set([
      'research.export',
      'documents.pdf',
      'documents.docx',
      'artifacts',
    ])
  })

  it('shows nothing without the export feature', async () => {
    mocks.features.delete('research.export')

    const wrapper = await mountExport()

    expect(wrapper.find('[data-testid="research-export"]').exists())
      .toBe(false)
  })

  it('offers only the formats that are on', async () => {
    mocks.features.delete('documents.pdf')

    const wrapper = await mountExport()

    expect(wrapper.findAll('li').map(item => item.text()))
      .toEqual(['Word document', 'Open as artifact'])
  })

  it('shows the card of the document it made', async () => {
    mocks.respond.mockImplementation(({ target }) => ({
      target,
      documentId: `${target}-1`,
      title: 'Plan',
    }))

    const wrapper = await mountExport()

    await choose(wrapper, 'docx')
    await choose(wrapper, 'pdf')
    await choose(wrapper, 'docx')

    expect(mocks.respond).toHaveBeenCalledWith({
      messageId: 'report-1',
      target: 'docx',
    })
    expect(
      wrapper.findAll('[data-testid="document"]').map(card => card.text()),
    ).toEqual(['docx docx-1', 'pdf pdf-1'])
  })

  it('opens the artifact it made', async () => {
    mocks.respond.mockReturnValue({
      target: 'artifact',
      artifactId: 'artifact-1',
      kind: 'markdown',
      title: 'Plan',
      version: 2,
    })

    const wrapper = await mountExport()

    await choose(wrapper, 'artifact')

    expect(mocks.openArtifact).toHaveBeenCalledWith({
      artifactId: 'artifact-1',
      version: 2,
      kind: 'markdown',
      title: 'Plan',
      source: 'owner',
    })
    expect(wrapper.get('[data-testid="artifact"]').text())
      .toBe('owner artifact-1 v2')
  })

  it('shows the version of the chat context over the one it made', async () => {
    mocks.respond.mockImplementation(() => {
      mocks.context = {
        outputs: [{
          title: 'Plan',
          messageId: 'report-1',
          meta: {
            artifactId: 'artifact-1',
            artifactKind: 'markdown',
            version: 3,
          },
        }],
      }

      return {
        target: 'artifact',
        artifactId: 'artifact-1',
        kind: 'markdown',
        title: 'Plan',
        version: 2,
      }
    })

    const wrapper = await mountExport()

    await choose(wrapper, 'artifact')

    expect(wrapper.findAll('[data-testid="artifact"]').map(card => card.text()))
      .toEqual(['owner artifact-1 v3'])
  })

  it('shows the copies that were made before', async () => {
    mocks.context = {
      outputs: [
        {
          title: 'Plan',
          messageId: 'report-1',
          meta: {
            artifactId: 'artifact-1',
            artifactKind: 'markdown',
            version: 3,
          },
        },
        {
          title: 'Plan',
          messageId: 'report-1',
          meta: { documentId: 'docx-1', documentFormat: 'docx' },
        },
      ],
    }

    const wrapper = await mountExport()

    expect(wrapper.get('[data-testid="artifact"]').text())
      .toBe('owner artifact-1 v3')
    expect(wrapper.get('[data-testid="document"]').text()).toBe('docx docx-1')
    expect(mocks.openArtifact).not.toHaveBeenCalled()

    mocks.features.delete('artifacts')

    const withoutArtifacts = await mountExport()

    expect(withoutArtifacts.find('[data-testid="artifact"]').exists())
      .toBe(false)
  })

  it('says why an export failed', async () => {
    mocks.respond.mockImplementation(() => {
      throw Object.assign(new Error('Storage is full'), {
        data: { message: 'Storage is full', data: { why: 'No space' } },
      })
    })

    const wrapper = await mountExport()

    await choose(wrapper, 'pdf')

    expect(mocks.errorMessage)
      .toHaveBeenCalledWith('Storage is full', 'No space')
    expect(wrapper.find('[data-testid="document"]').exists()).toBe(false)
  })
})
