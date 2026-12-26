import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SvgPreview from '../../../../../app/components/Chat/Artifact/SvgPreview.vue'

enableAutoUnmount(afterEach)

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3">'
  + '<circle r="1"/></svg>'
const ARTIFACT_ID = 'a'.repeat(20)

const { observers, fetchMock, createObjectURL } = vi.hoisted(() => ({
  observers: [] as ((entries: { isIntersecting: boolean }[]) => void)[],
  fetchMock: vi.fn(),
  createObjectURL: vi.fn(),
}))

mockNuxtImport('useIntersectionObserver', () => {
  return (
    _target: unknown,
    callback: (entries: { isIntersecting: boolean }[]) => void,
  ) => {
    observers.push(callback)

    return { stop: vi.fn() }
  }
})

mockNuxtImport('$fetch', () => fetchMock)

async function mountPreview(props: Record<string, unknown> = {}) {
  return mountSuspended(SvgPreview, {
    props: { artifactId: ARTIFACT_ID, version: 2, source: 'owner', ...props },
  })
}

async function scrollIntoView() {
  observers.at(-1)?.([{ isIntersecting: true }])
  await flushPromises()
}

beforeEach(() => {
  observers.length = 0
  fetchMock.mockReset().mockResolvedValue({ content: SVG })
  createObjectURL.mockReset().mockReturnValue('blob:preview')
  vi.spyOn(URL, 'createObjectURL').mockImplementation(createObjectURL)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ChatArtifactSvgPreview', () => {
  it('loads nothing until the card is near the screen', async () => {
    const wrapper = await mountPreview()

    observers.at(-1)?.([{ isIntersecting: false }])
    await flushPromises()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.skeleton').exists()).toBe(true)
  })

  it('shows the stored version as an image file, never as markup', async () => {
    const wrapper = await mountPreview()

    await scrollIntoView()

    expect(fetchMock.mock.calls[0]?.[0])
      .toBe(`/api/v1/artifacts/${ARTIFACT_ID}/versions/2`)
    expect(wrapper.get('img').attributes('src')).toBe('blob:preview')
    expect(createObjectURL.mock.calls[0]?.[0]).toMatchObject({
      type: 'image/svg+xml',
    })
    expect(wrapper.get('[data-testid="artifact-card-preview"]').html())
      .not.toContain('viewBox="0 0 4 3"')

    await wrapper.get('img').trigger('load')

    expect(wrapper.find('.skeleton').exists()).toBe(false)
  })

  it('reads a shared chat through its share', async () => {
    await mountPreview({ source: 'shared', shareSlug: 'share-1' })
    await scrollIntoView()

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `/api/v1/shared/share-1/artifacts/${ARTIFACT_ID}/versions/2`,
    )
  })

  it('uses the content that just streamed in without a request', async () => {
    const wrapper = await mountPreview({ streamedContent: SVG })

    await scrollIntoView()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(wrapper.find('img').exists()).toBe(true)
  })

  it('reports a version that did not load', async () => {
    fetchMock.mockRejectedValue(new Error('gone'))

    const wrapper = await mountPreview()

    await scrollIntoView()

    expect(wrapper.emitted('fail')).toEqual([
      [expect.objectContaining({ ok: false, status: 500 })],
    ])
  })

  it('never hands a drawing that would freeze the page to an image', async () => {
    const copies = '<use href="#s0"/>'.repeat(10_000)
    const wrapper = await mountPreview({
      streamedContent: `<svg><g id="s0"><path d="M0 0h9"/></g>${copies}</svg>`,
    })

    await scrollIntoView()

    expect(wrapper.emitted('fail')).toHaveLength(1)
    expect(createObjectURL).not.toHaveBeenCalled()
  })

  it('reports content without an SVG and an image that broke', async () => {
    const empty = await mountPreview({ streamedContent: 'No drawing' })

    await scrollIntoView()

    expect(empty.emitted('fail')).toEqual([[]])

    const broken = await mountPreview({ streamedContent: SVG })

    await scrollIntoView()
    await broken.get('img').trigger('error')

    expect(broken.emitted('fail')).toHaveLength(1)
  })
})
