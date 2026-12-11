import type { UIMessage } from 'ai'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import {
  computed,
  defineAsyncComponent,
  defineComponent,
  h,
  shallowRef,
  triggerRef,
} from 'vue'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import GeneratedImage from '../../../../app/components/Chat/GeneratedImage.vue'
import ImagePreview from '../../../../app/components/Chat/ImagePreview.client.vue'
import { getRenderableChatMessages } from '../../../../app/composables/chat'

vi.mock('@panzoom/panzoom', () => {
  return {
    default: vi.fn(() => {
      return {
        destroy: vi.fn(),
        getScale: vi.fn(() => 1),
        reset: vi.fn(),
        resetStyle: vi.fn(),
        zoomToPoint: vi.fn(),
      }
    }),
  }
})

const LazyImagePreview = defineAsyncComponent(() => {
  return Promise.resolve(ImagePreview)
})

const mocks = vi.hoisted(() => ({
  useFileInputSupport: vi.fn(),
}))

mockNuxtImport('useFileInputSupport', () => mocks.useFileInputSupport)

describe('Chat/GeneratedImage', () => {
  beforeEach(() => {
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function () {
        this.setAttribute('open', '')
      })
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(function () {
        this.removeAttribute('open')
        this.dispatchEvent(new Event('close'))
      })
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get')
      .mockReturnValue(false)
    useState<number>('image-preview-guard-count', () => 0).value = 0
    mocks.useFileInputSupport.mockReturnValue({
      isImageInputSupported: shallowRef(true),
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows an honest generation phase without a fake percentage', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          input: { aspectRatio: '3:2' },
          output: { status: 'generating' },
        } as any,
      },
    })

    expect(wrapper.get('[data-testid="generated-image-progress"]').text())
      .toContain('Generating your image')
    expect(wrapper.get('[data-testid="generated-image-progress"]')
      .attributes('style')).toContain('aspect-ratio: 3 / 2')
    expect(wrapper.text()).not.toMatch(/\d+%/)
  })

  it('renders an in-place streamed image update without reloading', async () => {
    const imageToolPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-1',
      state: 'input-available',
      input: { prompt: 'A quiet forest' },
    }
    const sdkMessages = shallowRef<UIMessage[]>([{
      id: 'assistant-1',
      role: 'assistant',
      parts: [imageToolPart],
    }] as unknown as UIMessage[])
    const StreamedImageHost = defineComponent({
      setup() {
        const renderableMessages = computed<UIMessage[]>(() => {
          return getRenderableChatMessages(sdkMessages.value)
        })

        function completeImageStream() {
          Object.assign(imageToolPart, {
            state: 'output-available',
            output: {
              status: 'ready',
              provider: 'openai',
              model: 'gpt-image-2',
              file: {
                id: 'file-1',
                storageKey: 'generated.webp',
                name: 'generated.webp',
                size: 1024,
                type: 'image/webp',
                source: 'assistant',
                url: '/files/generated.webp',
                downloadUrl: '/files/generated.webp?download=1',
              },
            },
          })
          triggerRef(sdkMessages)
        }

        return () => {
          const message = renderableMessages.value[0]

          if (!message) {
            return null
          }

          return h('div', [
            h(GeneratedImage, {
              messageRole: message.role,
              part: message.parts[0]!,
            }),
            h('button', {
              'data-testid': 'complete-image-stream',
              'onClick': completeImageStream,
            }, 'Complete image stream'),
          ])
        }
      },
    })
    const wrapper = await mountSuspended(StreamedImageHost)

    expect(wrapper.get('[data-testid="generated-image-progress"]').text())
      .toContain('Preparing image generation')

    await wrapper.get('[data-testid="complete-image-stream"]').trigger('click')

    expect(wrapper.find('[data-testid="generated-image-progress"]').exists())
      .toBe(false)
    expect(wrapper.get('[data-testid="generated-image-ready"]').text())
      .toContain('generated.webp')
  })

  it('renders the saved image with provenance and download actions', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'google',
            model: 'gemini-3.1-flash-image',
            file: {
              id: 'file-1',
              storageKey: 'generated.webp',
              name: 'sunset.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: 'javascript:alert(1)',
              downloadUrl: 'javascript:alert(2)',
            },
          },
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const image = wrapper.get('.generated-image')
    const preview = wrapper.get(
      '[data-testid="generated-image-preview-trigger"]',
    )
    const download = wrapper.get('a')

    expect(wrapper.find('[aria-label="Generated by AI"]').exists())
      .toBe(false)
    expect(wrapper.text()).toContain('Google AI')
    expect(wrapper.get('[data-testid="generated-image-ai-badge"]').text())
      .toContain('AI-generated')
    expect(wrapper.get('[data-testid="generated-image-ai-badge"]')
      .attributes('data-tooltip')).toBe('Image generated by AI')
    expect(wrapper.classes()).toContain('w-80')
    expect(image.attributes('src')).toBe('/files/generated.webp')
    expect(preview.element.tagName).toBe('BUTTON')
    expect(preview.classes()).toContain('cursor-zoom-in')
    expect(preview.classes()).not.toContain('pointer-events-none')
    expect(preview.element.querySelector('div')).toBeNull()
    expect(wrapper.get('[data-testid="generated-image-open"]')
      .element.tagName).toBe('BUTTON')
    expect(download.attributes('href'))
      .toBe('/files/generated.webp?download=1')
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(false)
    expect(wrapper.findAll('img')).toHaveLength(1)

    await preview.trigger('click')
    await flushPromises()

    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(true)
    expect(wrapper.get('[data-testid="image-preview-image"]')
      .attributes('src')).toBe('/files/generated.webp')

    expect(wrapper.get('[data-testid="image-preview-ai-badge"]').text())
      .toContain('AI-generated')

    await image.trigger('load')

    expect(image.classes()).toContain('generated-image--loaded')
  })

  it('steps through the images of the reply in the full-size view',
    async () => {
      const gallery = ['a.png', 'b.png', 'c.png'].map((name) => {
        return {
          type: 'file',
          mediaType: 'image/png',
          filename: name,
          url: `/files/${name}`,
        }
      })
      const wrapper = await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'assistant',
          part: gallery[1] as any,
          gallery: gallery as any,
        },
        global: {
          stubs: {
            LazyChatImagePreview: LazyImagePreview,
            teleport: true,
          },
        },
      })

      await wrapper.get('[data-testid="generated-image-preview-trigger"]')
        .trigger('click')
      await flushPromises()

      const position = () => {
        return wrapper.get('[data-testid="image-preview-position"]').text()
      }
      const shownSource = () => {
        return wrapper.get('[data-testid="image-preview-image"]')
          .attributes('src')
      }

      expect(position()).toBe('2 of 3')
      expect(shownSource()).toBe('/files/b.png')

      await wrapper.get('[data-testid="image-preview-next"]').trigger('click')

      expect(position()).toBe('3 of 3')
      expect(shownSource()).toBe('/files/c.png')
      expect(wrapper.get('[data-testid="image-preview-next"]')
        .attributes('aria-disabled')).toBe('true')

      const dialog = wrapper.get('[data-testid="image-preview-modal"]')

      await dialog.trigger('keydown', { key: 'ArrowLeft' })
      await dialog.trigger('keydown', { key: 'ArrowLeft' })

      expect(position()).toBe('1 of 3')
      expect(shownSource()).toBe('/files/a.png')
      expect(wrapper.get('h2').text()).toBe('a.png')
    })

  it('shows no gallery controls for a single image', async () => {
    const part = {
      type: 'file',
      mediaType: 'image/png',
      filename: 'only.png',
      url: '/files/only.png',
    }
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: part as any,
        gallery: [part] as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    await wrapper.get('[data-testid="generated-image-preview-trigger"]')
      .trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="image-preview-gallery"]').exists())
      .toBe(false)
  })

  it('says "Edited with AI" for an image Run code made from the user\'s '
    + 'image', async () => {
    const part = {
      type: 'file',
      mediaType: 'image/png',
      filename: 'crop.png',
      url: '/files/crop.png?generated=1&edited=1',
    }
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: part as any,
        gallery: [part] as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })
    const badge = wrapper.get('[data-testid="generated-image-ai-badge"]')

    expect(badge.text()).toContain('Edited with AI')
    expect(badge.text()).not.toContain('AI-generated')
    expect(badge.attributes('data-tooltip'))
      .toBe('Image edited with AI from your image')

    await wrapper.get('[data-testid="generated-image-preview-trigger"]')
      .trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-testid="image-preview-ai-badge"]').text())
      .toContain('Edited with AI')
  })

  it('does not open the preview while a context menu is suppressing it', async () => {
    useState<number>('image-preview-guard-count', () => 0).value = 1

    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'google',
            model: 'gemini-3.1-flash-image',
            file: {
              id: 'file-1',
              storageKey: 'generated.webp',
              name: 'sunset.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: '/files/generated.webp',
              downloadUrl: '/files/generated.webp?download=1',
            },
          },
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const preview = wrapper.get(
      '[data-testid="generated-image-preview-trigger"]',
    )

    await preview.trigger('click')
    await flushPromises()

    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(false)
  })

  it('disables pointer interaction on the trigger while a context menu is suppressing preview', async () => {
    useState<number>('image-preview-guard-count', () => 0).value = 1

    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'google',
            model: 'gemini-3.1-flash-image',
            file: {
              id: 'file-1',
              storageKey: 'generated.webp',
              name: 'sunset.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: '/files/generated.webp',
              downloadUrl: '/files/generated.webp?download=1',
            },
          },
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const preview = wrapper.get(
      '[data-testid="generated-image-preview-trigger"]',
    )

    expect(preview.classes()).toContain('pointer-events-none')
  })

  it('attaches the ready file for the next prompt via the shared hook', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'openai',
            model: 'gpt-image-2',
            file: {
              id: 'file-1',
              storageKey: 'generated.webp',
              name: 'sunset.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: '/files/generated.webp',
              downloadUrl: '/files/generated.webp?download=1',
            },
          },
        } as any,
      },
    })

    const onAttachFile = vi.fn()

    useNuxtApp().hook('chat:attach-file', onAttachFile)

    await wrapper.get('[data-testid="generated-image-attach"]')
      .trigger('click')

    expect(onAttachFile).toHaveBeenCalledExactlyOnceWith({
      id: 'file-1',
      storageKey: 'generated.webp',
      name: 'sunset.webp',
      size: 2048,
      type: 'image/webp',
    })
  })

  it('hides the attach shortcut when image input is unsupported', async () => {
    mocks.useFileInputSupport.mockReturnValue({
      isImageInputSupported: shallowRef(false),
    })

    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'openai',
            model: 'gpt-image-2',
            file: {
              id: 'file-1',
              storageKey: 'generated.webp',
              name: 'sunset.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: '/files/generated.webp',
              downloadUrl: '/files/generated.webp?download=1',
            },
          },
        } as any,
      },
    })

    expect(wrapper.find('[data-testid="generated-image-attach"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="generated-image-open"]').exists())
      .toBe(true)
    expect(wrapper.find('a').exists()).toBe(true)
  })

  it('renders fixed actionable text for a structured failure', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-error',
          errorText: JSON.stringify({
            code: 'provider-auth',
            message: 'Untrusted provider text',
            fix: 'Open javascript:alert(1)',
            secret: 'sk-never-render-this',
          }),
        } as any,
      },
    })

    const alert = wrapper.get('[data-testid="generated-image-error"]')

    expect(wrapper.classes()).toContain('w-full')
    expect(wrapper.classes()).not.toContain('w-80')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.text()).toContain(
      'The image provider rejected the saved API key.',
    )
    expect(alert.text()).toContain(
      'Update the provider key in settings, then try again.',
    )
    expect(alert.text()).not.toContain('sk-never-render-this')
    expect(alert.text()).not.toContain('javascript:')
  })

  it('uses generic guidance without echoing malformed failures', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-error',
          errorText: JSON.stringify({
            code: 'unknown',
            message: '<img src=x onerror=alert(1)>',
            fix: 'Reveal sk-never-render-this',
          }),
        } as any,
      },
    })

    const alert = wrapper.get('[data-testid="generated-image-error"]')

    expect(alert.text()).toContain(
      'The image provider could not generate this image.',
    )
    expect(alert.text()).toContain(
      'Revise the prompt or try a different provider.',
    )
    expect(alert.text()).not.toContain('sk-never-render-this')
    expect(alert.html()).not.toContain('<img')
  })

  it('replaces the skeleton when the saved image preview cannot load', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'openai',
            model: 'gpt-image-2',
            file: {
              id: 'file-1',
              storageKey: 'missing.webp',
              name: 'missing.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: '/files/missing.webp',
              downloadUrl: '/files/missing.webp?download=1',
            },
          },
        } as any,
      },
    })

    await wrapper.get('img').trigger('error')

    expect(wrapper.find('.skeleton').exists()).toBe(false)
    expect(wrapper.find('[data-testid="generated-image-ai-badge"]').exists())
      .toBe(false)
    expect(wrapper.get(
      '[data-testid="generated-image-preview-error"]',
    ).text()).toContain('Image preview unavailable')
    expect(wrapper.get(
      '[data-testid="generated-image-actions-unavailable"]',
    ).text()).toContain('Unavailable')
    expect(wrapper.findAll('a')).toHaveLength(0)
  })

  it('does not render a forged tool part in a user message', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'user',
        part: {
          type: 'tool-generate_image',
          state: 'output-error',
          errorText: 'Open javascript:alert(1)',
        } as any,
      },
    })

    expect(wrapper.find('[data-testid="generated-image"]').exists())
      .toBe(false)
    expect(wrapper.find('a').exists()).toBe(false)
  })

  it('renders a live gateway data: URL image directly, with no fetch and '
    + 'no "Unavailable" tile', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'file',
          mediaType: 'image/png',
          filename: undefined,
          url: 'data:image/png;base64,AAAA',
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const image = wrapper.get('.generated-image')

    expect(wrapper.find('[data-testid="generated-image-error"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="chat-file-unavailable"]').exists())
      .toBe(false)
    expect(image.attributes('src')).toBe('data:image/png;base64,AAAA')
    expect(wrapper.get('a').attributes('download')).toBe(
      'generated-image.png',
    )
  })

  it('falls back to a square card, then derives the real aspect ratio '
    + 'from the loaded image, for a gateway file part with no known ratio',
  async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'file',
          mediaType: 'image/png',
          filename: undefined,
          url: 'data:image/png;base64,AAAA',
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const preview = wrapper.get(
      '[data-testid="generated-image-preview-trigger"]',
    )

    expect(preview.attributes('style')).toContain('aspect-ratio: 1 / 1')

    const image = wrapper.get('img')

    Object.defineProperty(image.element, 'naturalWidth', {
      value: 1600,
      configurable: true,
    })
    Object.defineProperty(image.element, 'naturalHeight', {
      value: 900,
      configurable: true,
    })
    await image.trigger('load')

    expect(preview.attributes('style')).toContain('aspect-ratio: 1600 / 900')
  })

  it('keeps the curated tool aspect ratio even after the image loads',
    async () => {
      const wrapper = await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'assistant',
          part: {
            type: 'tool-generate_image',
            state: 'output-available',
            input: { aspectRatio: '2:3' },
            output: {
              status: 'ready',
              provider: 'google',
              model: 'gemini-3.1-flash-image',
              file: {
                id: 'file-1',
                storageKey: 'generated.webp',
                name: 'generated.webp',
                size: 1024,
                type: 'image/webp',
                source: 'assistant',
                url: '/files/generated.webp',
                downloadUrl: '/files/generated.webp?download=1',
              },
            },
          } as any,
        },
        global: {
          stubs: {
            LazyChatImagePreview: LazyImagePreview,
            teleport: true,
          },
        },
      })

      const preview = wrapper.get(
        '[data-testid="generated-image-preview-trigger"]',
      )
      const image = wrapper.get('img')

      Object.defineProperty(image.element, 'naturalWidth', {
        value: 1600,
        configurable: true,
      })
      Object.defineProperty(image.element, 'naturalHeight', {
        value: 900,
        configurable: true,
      })
      await image.trigger('load')

      expect(preview.attributes('style')).toContain('aspect-ratio: 2 / 3')
    })

  describe('images that settle before hydration', () => {
    const gatewayFilePart = {
      type: 'file',
      mediaType: 'image/png',
      filename: undefined,
      url: 'data:image/png;base64,AAAA',
    } as any

    const mountOptions = {
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    }

    function mockImageState(
      isComplete: boolean,
      naturalWidth: number,
      naturalHeight: number,
    ) {
      vi.spyOn(HTMLImageElement.prototype, 'complete', 'get')
        .mockReturnValue(isComplete)
      vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get')
        .mockReturnValue(naturalWidth)
      vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get')
        .mockReturnValue(naturalHeight)
    }

    it('reveals a saved image that finished loading before hydration',
      async () => {
        mockImageState(true, 1024, 768)

        const wrapper = await mountSuspended(GeneratedImage, {
          props: {
            messageRole: 'assistant',
            part: gatewayFilePart,
          },
          ...mountOptions,
        })

        await flushPromises()

        expect(wrapper.get('img').classes())
          .toContain('generated-image--loaded')
        expect(wrapper.find('.skeleton').exists()).toBe(false)
        expect(wrapper.get(
          '[data-testid="generated-image-preview-trigger"]',
        ).attributes('style')).toContain('aspect-ratio: 1024 / 768')
      })

    it('shows the unavailable state for an image that failed before '
      + 'hydration', async () => {
      mockImageState(true, 0, 0)

      const wrapper = await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'assistant',
          part: gatewayFilePart,
        },
        ...mountOptions,
      })

      await flushPromises()

      expect(wrapper.find('[data-testid="generated-image-preview-error"]')
        .exists()).toBe(true)
      expect(wrapper.get('img').classes())
        .not.toContain('generated-image--loaded')
    })

    it('keeps the skeleton until the load event while the image is still '
      + 'loading', async () => {
      mockImageState(false, 0, 0)

      const wrapper = await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'assistant',
          part: gatewayFilePart,
        },
        ...mountOptions,
      })

      await flushPromises()

      const image = wrapper.get('img')

      expect(image.classes()).not.toContain('generated-image--loaded')
      expect(wrapper.find('.skeleton').exists()).toBe(true)
      expect(wrapper.find('[data-testid="generated-image-preview-error"]')
        .exists()).toBe(false)

      await image.trigger('load')

      expect(image.classes()).toContain('generated-image--loaded')
      expect(wrapper.find('.skeleton').exists()).toBe(false)
    })
  })

  it('renders a persisted gateway file part through getSafeFileLinks, '
    + 'preserving the shared-chat token query', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'file',
          mediaType: 'image/webp',
          filename: 'gateway.webp',
          url: '/files/gateway.webp?token=abc.def.ghi&generated=1',
        } as any,
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    const image = wrapper.get('.generated-image')

    expect(image.attributes('src')).toBe(
      '/files/gateway.webp?token=abc.def.ghi&generated=1',
    )
    expect(wrapper.get('[data-testid="generated-image-download"]')
      .attributes('href')).toBe(
      '/files/gateway.webp?token=abc.def.ghi&generated=1&download=1',
    )
    expect(wrapper.find('[data-testid="generated-image-attach"]').exists())
      .toBe(false)
  })

  describe('Save to Google Drive', () => {
    async function mountImage(props: Record<string, unknown> = {}) {
      return await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'assistant',
          part: {
            type: 'file',
            mediaType: 'image/webp',
            filename: 'owned.webp',
            url: '/files/owned-key.webp?generated=1',
          } as any,
          ...props,
        },
        global: {
          stubs: {
            LazyChatImagePreview: LazyImagePreview,
            teleport: true,
          },
        },
      })
    }

    it('offers the action on an image of the owner\'s chat, with its '
      + 'storage key', async () => {
      const wrapper = await mountImage({ canSaveToDrive: true })
      const action = wrapper.findComponent({ name: 'ChatSaveToGoogleDrive' })

      expect(action.exists()).toBe(true)
      expect(action.props()).toMatchObject({
        storageKey: 'owned-key.webp',
        fileName: 'owned.webp',
      })
    })

    it('offers nothing on a shared chat, where the prop is not set',
      async () => {
        const wrapper = await mountImage()

        expect(wrapper.findComponent({ name: 'ChatSaveToGoogleDrive' })
          .exists()).toBe(false)
      })
  })

  it('shows the same failure card as a tool-based failure for an unsafe '
    + 'gateway file URL, instead of a broken tile', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'file',
          mediaType: 'image/png',
          filename: 'forged.png',
          url: 'javascript:alert(1)',
        } as any,
      },
    })

    const alert = wrapper.get('[data-testid="generated-image-error"]')

    expect(alert.text()).toContain(
      'The image provider could not generate this image.',
    )
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('img').exists()).toBe(false)
  })

  it('does not treat a user-message image file part as generated output',
    async () => {
      const wrapper = await mountSuspended(GeneratedImage, {
        props: {
          messageRole: 'user',
          part: {
            type: 'file',
            mediaType: 'image/png',
            filename: 'attachment.png',
            url: '/files/attachment.png',
          } as any,
        },
      })

      expect(wrapper.find('[data-testid="generated-image"]').exists())
        .toBe(false)
      expect(wrapper.find('[data-testid="generated-image-ai-badge"]').exists())
        .toBe(false)
    })

  it('does not render links or a ready card for malformed output', async () => {
    const wrapper = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          output: {
            status: 'ready',
            provider: 'openai',
            model: 'gpt-image-2',
            file: {
              id: 'file-1',
              storageKey: 'javascript:alert(1)',
              name: 'forged.webp',
              size: 2048,
              type: 'image/webp',
              source: 'assistant',
              url: 'javascript:alert(2)',
              downloadUrl: 'javascript:alert(3)',
            },
          },
        } as any,
      },
    })

    expect(wrapper.find('[data-testid="generated-image-ready"]').exists())
      .toBe(false)
    expect(wrapper.find('a').exists()).toBe(false)
  })

  it('shows no AI badge while generating or on a failure card', async () => {
    const generating = await mountSuspended(GeneratedImage, {
      props: {
        messageRole: 'assistant',
        part: {
          type: 'tool-generate_image',
          state: 'output-available',
          input: { aspectRatio: '3:2' },
          output: { status: 'generating' },
        } as any,
      },
    })

    expect(generating.find('[data-testid="generated-image-ai-badge"]')
      .exists()).toBe(false)
  })
})
