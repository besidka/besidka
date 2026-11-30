import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { defineAsyncComponent } from 'vue'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { HIDDEN_FILE_MEDIA_TYPE } from '#shared/utils/files'
import Files from '../../../../app/components/Chat/Files.vue'
import ImagePreview from '../../../../app/components/Chat/ImagePreview.client.vue'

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

describe('Chat/Files', () => {
  beforeEach(() => {
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get')
      .mockReturnValue(false)
    vi.spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function () {
        this.setAttribute('open', '')
      })
    vi.spyOn(HTMLDialogElement.prototype, 'close')
      .mockImplementation(function () {
        this.removeAttribute('open')
      })
    useState<number>('image-preview-guard-count', () => 0).value = 0
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('leaves the Office files of a reply to their output cards when asked',
    async () => {
      const parts = [
        {
          type: 'file',
          url: '/files/k-budget?generated=1',
          filename: 'budget.xlsx',
          mediaType: 'application/vnd.openxmlformats-officedocument'
            + '.spreadsheetml.sheet',
        },
        {
          type: 'file',
          url: '/files/k-data?generated=1',
          filename: 'data.csv',
          mediaType: 'text/csv',
        },
      ]
      const message = { id: 'message-1', role: 'assistant', parts }
      const withCards = await mountSuspended(Files, {
        props: { message: message as never, excludeOfficeOutputs: true },
      })
      const withTiles = await mountSuspended(Files, {
        props: { message: message as never },
      })

      expect(withCards.findAll('[aria-label^="File "]').map((tile) => {
        return tile.attributes('aria-label')
      })).toEqual(['File data.csv'])
      expect(withTiles.findAll('[aria-label^="File "]')).toHaveLength(2)
    })

  describe('Google Drive copies', () => {
    const DRIVE_FILE_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz'
    const DRIVE_LINK = `https://drive.google.com/open?id=${DRIVE_FILE_ID}`
    const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument'
      + '.spreadsheetml.sheet'

    function filePart(storageKey: string, filename: string) {
      return {
        type: 'file',
        url: `/files/${storageKey}`,
        filename,
        mediaType: XLSX_TYPE,
      }
    }

    function drivePart(link: string = DRIVE_LINK) {
      return {
        type: 'data-drive-file',
        data: {
          driveFileId: DRIVE_FILE_ID,
          name: 'Demo timesheet.xlsx',
          mimeType: XLSX_TYPE,
          link,
        },
      }
    }

    it('adds an Open in Google Drive button to the tile of a copy',
      async () => {
        const wrapper = await mountSuspended(Files, {
          props: {
            message: {
              id: 'message-1',
              role: 'user',
              parts: [
                filePart('k-copy', 'Demo timesheet.xlsx'),
                drivePart(),
                filePart('k-upload', 'notes.xlsx'),
              ],
            } as never,
          },
        })
        const tiles = wrapper.findAll('.carousel-item')
        const driveLink = tiles[0]!.get('[data-testid="chat-file-drive-link"]')

        expect(driveLink.attributes('href')).toBe(DRIVE_LINK)
        expect(driveLink.attributes('target')).toBe('_blank')
        expect(driveLink.attributes('rel')).toBe('noopener noreferrer')
        expect(driveLink.attributes('aria-label'))
          .toBe('Open Demo timesheet.xlsx in Google Drive')
        expect(driveLink.classes()).toContain('btn-circle')
        expect(tiles[1]!.find('[data-testid="chat-file-drive-link"]').exists())
          .toBe(false)
      })

    it('shows no Drive button for a name-only reference of a public share',
      async () => {
        const wrapper = await mountSuspended(Files, {
          props: {
            message: {
              id: 'message-1',
              role: 'user',
              parts: [filePart('k-copy', 'Demo timesheet.xlsx'), drivePart('')],
            } as never,
          },
        })

        expect(wrapper.find('[data-testid="chat-file-drive-link"]').exists())
          .toBe(false)
      })

    it('never links a reference that is not on the Drive host', async () => {
      const wrapper = await mountSuspended(Files, {
        props: {
          message: {
            id: 'message-1',
            role: 'user',
            parts: [
              filePart('k-copy', 'Demo timesheet.xlsx'),
              drivePart('https://evil.example/phish'),
            ],
          } as never,
        },
      })

      expect(wrapper.find('[data-testid="chat-file-drive-link"]').exists())
        .toBe(false)
    })
  })

  it('derives preview and action links from a safe tokenized file URL', async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [{
            type: 'file',
            mediaType: 'image/webp',
            filename: 'shared.webp',
            url:
              '/files/shared.webp?token=header.payload.signature#preview',
          }],
        },
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    expect(wrapper.get('img').attributes('src'))
      .toBe('/files/shared.webp?token=header.payload.signature#preview')
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(false)
    expect(wrapper.findAll('img')).toHaveLength(1)
    const open = wrapper.get('[data-testid="chat-file-open"]')

    expect(open.element.tagName).toBe('BUTTON')
    expect(
      wrapper.get('[data-testid="chat-file-preview-trigger"]').classes(),
    ).toContain('cursor-zoom-in')
    expect(wrapper.get('.carousel-item').classes())
      .not.toContain('pointer-events-none')
    expect(open.attributes('href')).toBeUndefined()
    expect(
      wrapper.get('[data-testid="chat-file-download"]').attributes('href'),
    ).toBe(
      '/files/shared.webp?token=header.payload.signature&download=1#preview',
    )

    await wrapper.get('[data-testid="chat-file-preview-trigger"]')
      .trigger('click')
    await flushPromises()

    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledOnce()
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(true)
    expect(wrapper.get('[data-testid="image-preview-image"]')
      .attributes('src')).toBe(
      '/files/shared.webp?token=header.payload.signature#preview',
    )
  })

  it('does not open the preview while a context menu is suppressing it', async () => {
    useState<number>('image-preview-guard-count', () => 0).value = 1

    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [{
            type: 'file',
            mediaType: 'image/webp',
            filename: 'shared.webp',
            url: '/files/shared.webp',
          }],
        },
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    await wrapper.get('[data-testid="chat-file-preview-trigger"]')
      .trigger('click')
    await flushPromises()

    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="image-preview-modal"]').exists())
      .toBe(false)
  })

  it('disables pointer interaction on the carousel item while a context menu is suppressing preview', async () => {
    useState<number>('image-preview-guard-count', () => 0).value = 1

    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [{
            type: 'file',
            mediaType: 'image/webp',
            filename: 'shared.webp',
            url: '/files/shared.webp',
          }],
        },
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    expect(wrapper.get('.carousel-item').classes())
      .toContain('pointer-events-none')
  })

  it('renders malformed legacy file parts without actionable URLs', async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [
            {
              type: 'file',
              mediaType: 'image/png',
              filename: 'javascript.png',
              url: 'javascript:alert(1)',
            },
            {
              type: 'file',
              mediaType: 'image/png',
              filename: 'data.png',
              url: 'data:image/png;base64,unsafe',
            },
            {
              type: 'file',
              mediaType: 'image/png',
              filename: 'remote.png',
              url: '//evil.example/remote.png',
            },
            {
              type: 'file',
              mediaType: 'image/png',
              filename: 'traversal.png',
              url: '/files/%2e%2e%2fsecret',
            },
          ],
        },
      },
    })

    expect(wrapper.findAll('[data-testid="chat-file-unavailable"]'))
      .toHaveLength(4)
    expect(wrapper.findAll('a')).toHaveLength(0)
    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.html()).not.toContain('javascript:')
    expect(wrapper.html()).not.toContain('data:image')
    expect(wrapper.html()).not.toContain('//evil.example')
  })

  it('removes actions when a valid image preview fails', async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [{
            type: 'file',
            mediaType: 'image/webp',
            filename: 'missing.webp',
            url: '/files/missing.webp',
          }],
        },
      },
    })

    await wrapper.get('img').trigger('error')

    expect(wrapper.find('[data-testid="chat-file-open"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="chat-file-download"]').exists())
      .toBe(false)
  })

  it('renders a hidden placeholder without revealing any file info', async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'assistant',
          parts: [
            { type: 'text', text: 'Hello' },
            {
              type: 'file',
              mediaType: HIDDEN_FILE_MEDIA_TYPE,
              filename: undefined,
              url: '',
            },
          ],
        },
      },
    })

    const hidden = wrapper.get('[data-testid="chat-file-hidden"]')

    expect(hidden.text()).toContain('Hidden')
    expect(wrapper.find('[data-testid="chat-file-unavailable"]').exists())
      .toBe(false)
    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.find('[data-testid="chat-file-preview-trigger"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="chat-file-open"]').exists())
      .toBe(false)
    expect(wrapper.find('[data-testid="chat-file-download"]').exists())
      .toBe(false)
    expect(wrapper.html()).not.toContain(HIDDEN_FILE_MEDIA_TYPE)
  })

  it('excludes assistant image file parts, generated or not, from the '
    + 'attachments carousel — they render via ChatGeneratedImage instead',
  async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'assistant',
          parts: [
            {
              type: 'file',
              mediaType: 'image/webp',
              filename: 'generated.webp',
              url: '/files/generated.webp?generated=1',
            },
            {
              type: 'file',
              mediaType: 'image/webp',
              filename: 'live.webp',
              url: 'data:image/webp;base64,AAAA',
            },
          ],
        },
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    expect(wrapper.findAll('img')).toHaveLength(0)
    expect(wrapper.find('.carousel-item').exists()).toBe(false)
  })

  describe('Save to Google Drive', () => {
    function messageWith(role: 'user' | 'assistant') {
      return {
        id: 'message-1',
        role,
        parts: [{
          type: 'file' as const,
          mediaType: 'text/markdown',
          filename: 'report.md',
          url: '/files/report-key.md',
        }],
      }
    }

    it('offers the action on a generated file of the owner\'s chat',
      async () => {
        const wrapper = await mountSuspended(Files, {
          props: {
            message: messageWith('assistant'),
            canSaveToDrive: true,
          },
        })
        const action = wrapper.findComponent({ name: 'ChatSaveToGoogleDrive' })

        expect(action.exists()).toBe(true)
        expect(action.props()).toMatchObject({
          storageKey: 'report-key.md',
          fileName: 'report.md',
        })
      })

    it('offers nothing on a shared chat, where the prop is not set',
      async () => {
        const wrapper = await mountSuspended(Files, {
          props: { message: messageWith('assistant') },
        })

        expect(wrapper.findComponent({ name: 'ChatSaveToGoogleDrive' })
          .exists()).toBe(false)
      })

    it('offers nothing on a file the user attached to their own message',
      async () => {
        const wrapper = await mountSuspended(Files, {
          props: {
            message: messageWith('user'),
            canSaveToDrive: true,
          },
        })

        expect(wrapper.findComponent({ name: 'ChatSaveToGoogleDrive' })
          .exists()).toBe(false)
      })
  })

  it('still renders a genuine user-uploaded image attachment', async () => {
    const wrapper = await mountSuspended(Files, {
      props: {
        message: {
          id: 'message-1',
          role: 'user',
          parts: [{
            type: 'file',
            mediaType: 'image/webp',
            filename: 'uploaded.webp',
            url: '/files/uploaded.webp',
          }],
        },
      },
      global: {
        stubs: {
          LazyChatImagePreview: LazyImagePreview,
          teleport: true,
        },
      },
    })

    expect(wrapper.findAll('img')).toHaveLength(1)
  })
})
