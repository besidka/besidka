import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, shallowRef } from 'vue'
import type { PropType } from 'vue'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import type { MDCParseOptions } from '@nuxtjs/mdc'
import MDCRenderer from '@nuxtjs/mdc/runtime/components/MDCRenderer.vue'
import OfficeOutputFilePreview from '../../../../app/components/Chat/OfficeOutputFilePreview.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  useLazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => {
  return mocks.useLazyFetch
})

const RealParserMDCCached = defineComponent({
  name: 'MDCCached',
  props: {
    value: { type: String, required: true },
    cacheKey: { type: String, default: '' },
    components: { type: Object, default: () => ({}) },
    parserOptions: {
      type: Object as PropType<MDCParseOptions>,
      default: () => ({}),
    },
  },
  async setup(props) {
    const parsed = await parseMarkdown(props.value, props.parserOptions)

    return () => h(MDCRenderer, {
      body: parsed.body,
      data: parsed.data,
      components: props.components,
    })
  },
})

const file = {
  partIndex: 0,
  anchorId: 'office-output-m1-0',
  filename: 'budget.xlsx',
  format: 'xlsx' as const,
  links: {
    storageKey: 'k-budget',
    openUrl: '/files/k-budget',
    downloadUrl: '/files/k-budget?download=1',
  },
}

function answer(
  data: { text: string, isTruncated: boolean } | null,
  status = 'success',
) {
  mocks.useLazyFetch.mockReturnValue({
    data: shallowRef(data),
    status: shallowRef(status),
  })
}

beforeEach(() => {
  mocks.useLazyFetch.mockReset()
})

describe('Chat/OfficeOutputFilePreview', () => {
  it('reads the text of this file only, in the browser', async () => {
    answer({ text: 'A1: 1', isTruncated: false })

    await mountSuspended(OfficeOutputFilePreview, { props: { file } })

    expect(mocks.useLazyFetch.mock.calls[0]?.slice(0, 2)).toEqual([
      '/api/v1/files/output-text',
      expect.objectContaining({
        query: { storageKey: 'k-budget' },
        server: false,
      }),
    ])
  })

  it('shows a PDF itself instead of its text (BES-568)', async () => {
    answer(null, 'idle')

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: {
        file: {
          ...file,
          filename: 'guide.pdf',
          format: 'pdf' as const,
          links: {
            storageKey: 'k-guide',
            openUrl: '/files/k-guide',
            downloadUrl: '/files/k-guide?download=1',
          },
        },
      },
    })
    const frame = wrapper.get('[data-testid="office-output-preview-pdf"]')

    expect(frame.attributes('src')).toBe('/files/k-guide')
    expect(frame.attributes('title')).toBe('guide.pdf PDF preview')
    expect(mocks.useLazyFetch.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ immediate: false }),
    )
    expect(wrapper.find('[data-testid="office-output-preview-loading"]')
      .exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Text read from the file')
  })

  it('shows the text as plain text', async () => {
    answer({ text: '<b>A1</b>: 1', isTruncated: true })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file },
    })
    const text = wrapper.get('[data-testid="office-output-preview-text"]')

    expect(text.text()).toBe('<b>A1</b>: 1')
    expect(text.find('b').exists()).toBe(false)
    expect(wrapper.find('[data-testid="office-output-preview-truncated"]')
      .exists()).toBe(true)
  })

  it('says no preview is available when the text cannot be read',
    async () => {
      answer(null, 'error')

      const wrapper = await mountSuspended(OfficeOutputFilePreview, {
        props: { file },
      })

      expect(wrapper.find('[data-testid="office-output-preview-unavailable"]')
        .exists()).toBe(true)
    })
  it('shows a workbook map as sheet tables, not as raw Markdown', async () => {
    answer({
      text: [
        '# Workbook map',
        'How to read this map: cells use A1 notation.',
        '## Sheet: Budget\n\n### Formulas\n- B2 =A2*2\n\n### Values\n#,A,B\n1,Rent,10\n2,Food,20',
        '## Sheet: Plan\n\n### Values\n#,A\n1,Goal',
      ].join('\n\n'),
      isTruncated: false,
    })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file },
    })

    expect(wrapper.find('[data-testid="office-output-workbook"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="office-output-preview-text"]').exists())
      .toBe(false)
    expect(wrapper.text()).not.toContain('How to read this map')
    expect(wrapper.text()).not.toContain('## Sheet')
    expect(wrapper.findAll('[data-testid="office-output-workbook-tab-0"]'))
      .toHaveLength(1)
    expect(wrapper.findAll('[data-testid="office-output-workbook-row"]'))
      .toHaveLength(2)
  })

  it('keeps the header and the download hint around a workbook', async () => {
    answer({
      text: '# Workbook map\n\n## Sheet: S\n\n### Values\n#,A\n1,x',
      isTruncated: false,
    })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file },
    })

    expect(wrapper.get('[data-testid="office-output-preview-title"]').text())
      .toBe('budget.xlsx')
    expect(wrapper.find('[data-testid="office-output-preview-download"]')
      .exists()).toBe(true)
    expect(wrapper.text()).toContain('download it for the exact layout')
  })

  it('falls back to plain text when a spreadsheet is not a workbook map',
    async () => {
      answer({ text: 'A1: 1\nB1: 2', isTruncated: false })

      const wrapper = await mountSuspended(OfficeOutputFilePreview, {
        props: { file },
      })

      expect(wrapper.find('[data-testid="office-output-workbook"]').exists())
        .toBe(false)
      expect(wrapper.get('[data-testid="office-output-preview-text"]').text())
        .toBe('A1: 1\nB1: 2')
    })

  it('renders a document as Markdown', async () => {
    answer({ text: '# Report\n\n- first\n- second\n', isTruncated: false })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file: { ...file, format: 'docx' as const } },
      global: { stubs: { MDCCached: RealParserMDCCached } },
    })
    const content = wrapper.get(
      '[data-testid="office-output-preview-markdown"]',
    )

    expect(content.attributes('role')).toBe('region')
    expect(content.attributes('tabindex')).toBe('0')
    expect(content.get('h1').text()).toBe('Report')
    expect(content.findAll('li').map(item => item.text()))
      .toEqual(['first', 'second'])
    expect(wrapper.find('[data-testid="office-output-preview-text"]').exists())
      .toBe(false)
  })

  it('renders slide text as Markdown', async () => {
    answer({ text: '## Slide 1\n\nWelcome', isTruncated: false })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file: { ...file, format: 'pptx' as const } },
      global: { stubs: { MDCCached: RealParserMDCCached } },
    })

    expect(wrapper.get('[data-testid="office-output-preview-markdown"] h2')
      .text()).toBe('Slide 1')
  })

  it('never turns HTML in a document into markup', async () => {
    answer({
      text: 'Hello <img src=x onerror=alert(1)> <script>alert(1)</script>',
      isTruncated: false,
    })

    const wrapper = await mountSuspended(OfficeOutputFilePreview, {
      props: { file: { ...file, format: 'docx' as const } },
      global: { stubs: { MDCCached: RealParserMDCCached } },
    })
    const content = wrapper.get(
      '[data-testid="office-output-preview-markdown"]',
    )

    expect(content.find('img').exists()).toBe(false)
    expect(content.find('script').exists()).toBe(false)
  })
})
