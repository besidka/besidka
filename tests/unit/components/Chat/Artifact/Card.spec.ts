import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ChatArtifactCard from '../../../../../app/components/Chat/Artifact/Card.vue'
import { useArtifactPanel } from '../../../../../app/composables/artifacts'
import { useSidePanel } from '../../../../../app/composables/side-panel'
import { ARTIFACT_VERSION_DELETED_CODE } from '../../../../../shared/utils/artifacts'

enableAutoUnmount(afterEach)

const { featureState, isLarge } = vi.hoisted(() => ({
  featureState: { enabled: true, active: true, variant: null },
  isLarge: { value: true },
}))

mockNuxtImport('useFeature', () => {
  return () => ref(featureState)
})

mockNuxtImport('useMediaQuery', () => {
  return () => isLarge
})

const READY_PART = {
  type: 'data-artifact',
  data: {
    artifactId: 'art_1',
    version: 2,
    kind: 'html',
    title: 'Landing page',
  },
}

function streamingPart(input?: Record<string, unknown>) {
  return {
    type: 'tool-create_artifact',
    toolCallId: 'call_1',
    state: 'input-streaming',
    ...(input ? { input } : {}),
  }
}

function resetState() {
  useSidePanel().close()
  useArtifactPanel().state.value = null
  useArtifactPanel().latestVersions.value = {}
  useArtifactPanel().stream.value = null
  useState('artifact-panel:deleted').value = {}
  useState('artifact-panel:deleted-versions').value = {}
  useState('artifact-panel:unavailable').value = {}
  window.sessionStorage.clear()
}

beforeEach(() => {
  resetState()
  isLarge.value = true
  featureState.active = true
})

afterEach(resetState)

describe('ChatArtifactCard', () => {
  it('renders a ready artifact as one button with badges', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner' },
    })
    const card = wrapper.get('[data-testid="artifact-card"]')

    expect(card.element.tagName).toBe('BUTTON')
    expect(card.attributes('aria-label')).toBe('Open Landing page')
    expect(card.attributes('data-state')).toBe('ready')
    expect(wrapper.get('[data-testid="artifact-card-kind"]').classes())
      .toEqual(expect.arrayContaining(['badge', 'badge-soft', 'badge-sm']))
    expect(wrapper.get('[data-testid="artifact-card-kind"]').text())
      .toBe('HTML')
    expect(wrapper.get('[data-testid="artifact-card-version"]').text())
      .toBe('v2')
    expect(wrapper.get('.badge-ghost').text()).toBe('AI-generated')
    expect(card.findAll('button')).toHaveLength(0)
  })

  it('reports the version of an owner card so an open panel can refresh',
    async () => {
      await mountSuspended(ChatArtifactCard, {
        props: { part: READY_PART, source: 'owner' },
      })

      expect(useArtifactPanel().getLatestVersion('art_1')).toBe(2)
    })

  it('does not report the version of a shared card', async () => {
    await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'shared', shareSlug: 'share_1' },
    })

    expect(useArtifactPanel().getLatestVersion('art_1')).toBeNull()
  })

  it('opens the detail panel on click', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'shared', shareSlug: 'share_1' },
    })

    await wrapper.get('[data-testid="artifact-card"]').trigger('click')

    expect(useSidePanel().viewKey.value).toBe('artifact:art_1')
    expect(useArtifactPanel().state.value).toMatchObject({
      artifactId: 'art_1',
      version: 2,
      source: 'shared',
      shareSlug: 'share_1',
    })
  })

  it('switches the open view to the clicked card version', async () => {
    const versionOne = {
      ...READY_PART,
      data: { ...READY_PART.data, version: 1 },
    }
    const first = await mountSuspended(ChatArtifactCard, {
      props: { part: versionOne, source: 'owner' },
    })
    const second = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner' },
    })

    await second.get('[data-testid="artifact-card"]').trigger('click')

    expect(useArtifactPanel().state.value?.version).toBe(2)
    expect(second.get('[data-testid="artifact-card"]')
      .attributes('aria-current')).toBe('true')
    expect(first.get('[data-testid="artifact-card"]')
      .attributes('aria-current')).toBeUndefined()

    await first.get('[data-testid="artifact-card"]').trigger('click')

    expect(useSidePanel().viewKey.value).toBe('artifact:art_1')
    expect(useArtifactPanel().state.value?.version).toBe(1)
    expect(first.get('[data-testid="artifact-card"]')
      .attributes('aria-current')).toBe('true')
    expect(second.get('[data-testid="artifact-card"]')
      .attributes('aria-current')).toBeUndefined()
  })

  it('keeps the panel state when an identical part is set again',
    async () => {
      const readyPart = {
        type: 'tool-create_artifact',
        toolCallId: 'call_1',
        state: 'output-available',
        input: { kind: 'html', title: 'Page', content: '<p>x</p>' },
        output: { artifactId: 'art_9', version: 1, kind: 'html', title: 'Page' },
      }
      const wrapper = await mountSuspended(ChatArtifactCard, {
        props: { part: readyPart, source: 'owner' },
      })

      await wrapper.get('[data-testid="artifact-card"]').trigger('click')

      const stateBefore = useArtifactPanel().state.value

      await wrapper.setProps({ part: structuredClone(readyPart) })

      expect(useArtifactPanel().state.value).toBe(stateBefore)
    })

  it('shows an honest streaming state before any input arrives', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: streamingPart(), source: 'shared' },
    })
    const card = wrapper.get('[data-testid="artifact-card"]')

    expect(card.attributes('data-state')).toBe('streaming')
    expect(card.attributes('aria-label')).toBe('Open Writing artifact…')
    expect(wrapper.find('[data-testid="artifact-card-progress"]').exists())
      .toBe(true)
    expect(wrapper.text()).not.toMatch(/%/)
  })

  it('counts the streamed lines', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: {
        part: streamingPart({
          kind: 'svg',
          title: 'Logo',
          content: '<svg>\n<g/>\n</svg>',
        }),
        source: 'shared',
      },
    })

    expect(wrapper.get('[data-testid="artifact-card-title"]').text())
      .toBe('Logo')
    expect(wrapper.get('[data-testid="artifact-card-lines"]').text())
      .toBe('3 lines')
  })

  it('renders a failed call as an error alert', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: {
        part: {
          type: 'tool-create_artifact',
          toolCallId: 'call_2',
          state: 'output-error',
          input: { kind: 'html', title: 'Broken' },
          errorText: 'The artifact is too large.',
        },
        source: 'owner',
      },
    })
    const alert = wrapper.get('[data-testid="artifact-card-failed"]')

    expect(alert.classes()).toEqual(
      expect.arrayContaining(['alert', 'alert-error', 'alert-soft']),
    )
    expect(alert.text()).toContain('The artifact is too large.')
    expect(wrapper.find('[data-testid="artifact-card"]').exists()).toBe(false)
  })

  it('renders a serialized chat error as a title and a reason', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: {
        part: {
          type: 'tool-update_artifact',
          toolCallId: 'call_5',
          state: 'output-error',
          input: { artifactId: 'art_1' },
          errorText: JSON.stringify({
            code: 'invalid-provider-output',
            message: 'The model sent an invalid tool call.',
            why: 'The model called update_artifact with input that does '
              + 'not match its schema.',
            fix: 'Retry the message, or pick another model.',
            status: 422,
            requestId: 'a57e4bba8acae3a',
            providerId: 'google',
            kind: 'invalid-tool-input',
          }),
        },
        source: 'owner',
      },
    })
    const alert = wrapper.get('[data-testid="artifact-card-failed"]')

    expect(wrapper.get('[data-testid="artifact-card-failed-title"]').text())
      .toBe('The model sent an invalid tool call.')
    expect(wrapper.get('[data-testid="artifact-card-failed-reason"]').text())
      .toBe(
        'The model called update_artifact with input that does not match '
        + 'its schema.',
      )
    expect(alert.text()).not.toContain('{')
    expect(alert.text()).not.toContain('requestId')
    expect(alert.text()).not.toContain('a57e4bba8acae3a')
  })

  it('keeps a plain error sentence under the artifact title', async () => {
    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: {
        part: {
          type: 'tool-create_artifact',
          toolCallId: 'call_6',
          state: 'output-error',
          input: { kind: 'html', title: 'Broken' },
          errorText: 'The artifact is too large.',
        },
        source: 'owner',
      },
    })

    expect(wrapper.get('[data-testid="artifact-card-failed-title"]').text())
      .toBe('Couldn\'t save "Broken"')
  })

  it('shows unavailable artifacts as muted text', async () => {
    useArtifactPanel().markUnavailable('art_1')

    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner' },
    })

    expect(wrapper.get('[data-testid="artifact-card-unavailable"]').text())
      .toContain('Artifact unavailable')
    expect(wrapper.find('[data-testid="artifact-card"]').exists()).toBe(false)
  })

  it('shows a deleted artifact as a deleted placeholder', async () => {
    useArtifactPanel().markDeleted(['art_1'])

    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner' },
    })

    expect(wrapper.get('[data-testid="artifact-card-deleted"]').text())
      .toContain('Artifact deleted')
    expect(wrapper.find('[data-testid="artifact-card-unavailable"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="artifact-card"]').exists()).toBe(false)
  })

  it('says when only this version was deleted', async () => {
    useArtifactPanel().markVersionsDeleted(
      READY_PART.data.artifactId,
      [READY_PART.data.version],
    )

    const wrapper = await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner' },
    })

    expect(wrapper.get('[data-testid="artifact-card-version-deleted"]').text())
      .toContain('This version was deleted')
    expect(wrapper.find('[data-testid="artifact-card"]').exists()).toBe(false)
  })

  it('auto-opens the first streaming artifact on the owner page', async () => {
    await mountSuspended(ChatArtifactCard, {
      props: {
        part: streamingPart({ kind: 'html', title: 'Page' }),
        source: 'owner',
        chatId: 'chat_1',
      },
    })

    expect(useSidePanel().viewKey.value).toBe('artifact:call:call_1')
    expect(window.sessionStorage.getItem('artifacts:auto-opened:chat_1'))
      .toBe('1')
    expect(useArtifactPanel().stream.value).toMatchObject({
      toolCallId: 'call_1',
      status: 'streaming',
    })
  })

  it('does not auto-open below lg or on persisted parts', async () => {
    isLarge.value = false

    await mountSuspended(ChatArtifactCard, {
      props: {
        part: streamingPart({ kind: 'html', title: 'Page' }),
        source: 'owner',
        chatId: 'chat_1',
      },
    })

    isLarge.value = true

    await mountSuspended(ChatArtifactCard, {
      props: { part: READY_PART, source: 'owner', chatId: 'chat_2' },
    })

    expect(useSidePanel().isOpen.value).toBe(false)
    expect(Object.keys(window.sessionStorage)).toEqual([])
  })

  it('moves the open view from the stream to the stored version',
    async () => {
      const wrapper = await mountSuspended(ChatArtifactCard, {
        props: {
          part: streamingPart({ kind: 'html', title: 'Page', content: '<p>' }),
          source: 'owner',
          chatId: 'chat_1',
        },
      })

      await wrapper.setProps({
        part: {
          type: 'tool-create_artifact',
          toolCallId: 'call_1',
          state: 'output-available',
          input: { kind: 'html', title: 'Page', content: '<p>x</p>' },
          output: {
            artifactId: 'art_9',
            version: 1,
            kind: 'html',
            title: 'Page',
          },
        },
      })

      expect(useSidePanel().viewKey.value).toBe('artifact:call:call_1')
      expect(useArtifactPanel().state.value).toMatchObject({
        artifactId: 'art_9',
        version: 1,
      })
      expect(useArtifactPanel().stream.value?.status).toBe('done')
    })

  describe('SVG preview', () => {
    const SVG_PART = {
      type: 'data-artifact',
      data: { ...READY_PART.data, kind: 'svg', title: 'Sun' },
    }

    it('shows the image above the row, without the icon', async () => {
      const wrapper = await mountSuspended(ChatArtifactCard, {
        props: { part: SVG_PART, source: 'owner' },
      })
      const card = wrapper.get('[data-testid="artifact-card"]')

      expect(card.find('[data-testid="artifact-card-preview"]').exists())
        .toBe(true)
      expect(card.get('[data-testid="artifact-card-preview-ai-badge"]').text())
        .toBe('AI-generated')
      expect(card.find('.badge-ghost').exists()).toBe(false)
      expect(card.find('.size-10').exists()).toBe(false)
      expect(card.get('[data-testid="artifact-card-kind"]').text()).toBe('SVG')

      await wrapper.get('[data-testid="artifact-card-preview"]')
        .trigger('click')

      expect(useArtifactPanel().state.value).toMatchObject({
        artifactId: 'art_1',
        version: 2,
      })
    })

    it('returns to the plain card when the preview fails', async () => {
      const wrapper = await mountSuspended(ChatArtifactCard, {
        props: { part: SVG_PART, source: 'owner' },
      })

      wrapper.getComponent({ name: 'ChatArtifactSvgPreview' }).vm.$emit('fail')
      await wrapper.vm.$nextTick()

      expect(wrapper.find('[data-testid="artifact-card-preview"]').exists())
        .toBe(false)
      expect(wrapper.find('.size-10').exists()).toBe(true)
      expect(wrapper.get('.badge-ghost').text()).toBe('AI-generated')
    })

    it.each([
      {
        failure: { status: 410, code: ARTIFACT_VERSION_DELETED_CODE },
        testId: 'artifact-card-version-deleted',
      },
      {
        failure: { status: 404 },
        testId: 'artifact-card-unavailable',
      },
    ])('tells what is gone when the preview learns it', async ({
      failure,
      testId,
    }) => {
      const wrapper = await mountSuspended(ChatArtifactCard, {
        props: { part: SVG_PART, source: 'owner' },
      })

      wrapper.getComponent({ name: 'ChatArtifactSvgPreview' })
        .vm.$emit('fail', { ok: false, message: 'Gone', ...failure })
      await wrapper.vm.$nextTick()

      expect(wrapper.find(`[data-testid="${testId}"]`).exists()).toBe(true)
      expect(wrapper.find('[data-testid="artifact-card"]').exists())
        .toBe(false)
    })

    it('has no preview while the SVG streams or for other kinds', async () => {
      const streaming = await mountSuspended(ChatArtifactCard, {
        props: {
          part: streamingPart({ kind: 'svg', title: 'Sun', content: '<svg>' }),
          source: 'owner',
        },
      })
      const page = await mountSuspended(ChatArtifactCard, {
        props: { part: READY_PART, source: 'owner' },
      })

      expect(streaming.find('[data-testid="artifact-card-preview"]').exists())
        .toBe(false)
      expect(page.find('[data-testid="artifact-card-preview"]').exists())
        .toBe(false)
    })

    it('hands over the streamed SVG of a new artifact only', async () => {
      const output = { ...SVG_PART.data, version: 1 }
      const part = {
        type: 'tool-create_artifact',
        toolCallId: 'call_1',
        state: 'output-available',
        input: { kind: 'svg', title: 'Sun', content: '<svg></svg>' },
        output,
      }
      const created = await mountSuspended(ChatArtifactCard, {
        props: { part, source: 'owner' },
      })
      const updated = await mountSuspended(ChatArtifactCard, {
        props: {
          part: { ...part, type: 'tool-update_artifact' },
          source: 'owner',
        },
      })

      expect(created.getComponent({ name: 'ChatArtifactSvgPreview' })
        .props('streamedContent')).toBe('<svg></svg>')
      expect(updated.getComponent({ name: 'ChatArtifactSvgPreview' })
        .props('streamedContent')).toBe('')
    })
  })
})
