import {
  mockComponent,
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive } from 'vue'
import FeedbackModal from '../../../../app/components/Feedback/Modal.client.vue'
import { useFeedbackModal } from '../../../../app/composables/feedback-modal'
import {
  getByTestId,
  stubDialogElement,
} from '../../../setup/helpers/dom-dialog'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  focusFirstStar: vi.fn(),
}))

const route = reactive<{ path: string }>({ path: '/chats/new' })

mockNuxtImport('useRoute', () => {
  return () => route
})

mockComponent('FeedbackForm', () => {
  return defineComponent({
    props: { variant: String, channel: String },
    setup(props, { expose }) {
      expose({ addFiles: vi.fn(), focusFirstStar: mocks.focusFirstStar })

      return () => h('form', {
        'data-testid': 'feedback-form-stub',
        'data-variant': props.variant,
        'data-channel': props.channel,
      })
    },
  })
})

mockComponent('LazyChatInputFilesDropZone', () => {
  return defineComponent({
    setup() {
      return () => h('div', { 'data-testid': 'feedback-drop-zone-stub' })
    },
  })
})

describe('Feedback/Modal', () => {
  beforeEach(() => {
    stubDialogElement()
    mocks.focusFirstStar.mockReset()
    route.path = '/chats/new'
    useState('feedback-modal:open').value = false
    useState('feedback-form:sending').value = false
    useState('feedback-form:result').value = null
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('opens as a modal dialog with the channel it was opened from',
    async () => {
      await useFeedbackModal().open({ channel: 'chat-panel' })
      await mountSuspended(FeedbackModal, { attachTo: document.body })
      await flushPromises()

      const dialog = getByTestId('feedback-modal')
      const form = getByTestId('feedback-form-stub')

      expect(dialog.hasAttribute('open')).toBe(true)
      expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
      expect(form.dataset.variant).toBe('dialog')
      expect(form.dataset.channel).toBe('chat-panel')
      expect(mocks.focusFirstStar).toHaveBeenCalled()
      expect(getByTestId('feedback-close').classList).toContain('hitslop')
    })

  it('closes from the close button and resets the open state', async () => {
    await useFeedbackModal().open({ channel: 'sidebar' })
    await mountSuspended(FeedbackModal, { attachTo: document.body })
    await flushPromises()

    getByTestId('feedback-close').click()
    await flushPromises()

    expect(useFeedbackModal().isOpen.value).toBe(false)
  })

  it('returns focus to the opener when it is still visible', async () => {
    const opener = document.createElement('button')

    document.body.append(opener)
    opener.focus()
    await useFeedbackModal().open({ channel: 'sidebar' })
    await mountSuspended(FeedbackModal, { attachTo: document.body })
    await flushPromises()

    getByTestId('feedback-close').click()
    await flushPromises()

    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it('returns focus to the menu trigger when the opener was hidden',
    async () => {
      const details = document.createElement('details')
      const summary = document.createElement('summary')
      const item = document.createElement('button')

      details.open = true
      details.append(summary, item)
      document.body.append(details)
      Object.assign(item, {
        checkVisibility: () => {
          return details.open
        },
      })
      Object.assign(summary, { checkVisibility: () => true })
      item.focus()
      details.open = false
      await useFeedbackModal().open({ channel: 'sidebar' })
      await mountSuspended(FeedbackModal, { attachTo: document.body })
      await flushPromises()

      getByTestId('feedback-close').click()
      await flushPromises()

      expect(document.activeElement).toBe(summary)
      details.remove()
    })

  it('returns focus to the element the opener named', async () => {
    const trigger = document.createElement('button')

    document.body.append(trigger)
    await useFeedbackModal().open({
      channel: 'sidebar',
      returnFocusTo: trigger,
    })
    await mountSuspended(FeedbackModal, { attachTo: document.body })
    await flushPromises()

    getByTestId('feedback-close').click()
    await flushPromises()

    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('stays open while the feedback is sending', async () => {
    await useFeedbackModal().open({ channel: 'sidebar' })
    await mountSuspended(FeedbackModal, { attachTo: document.body })
    await flushPromises()
    useState('feedback-form:sending').value = true
    await flushPromises()

    const cancel = new Event('cancel', { cancelable: true })

    getByTestId('feedback-modal').dispatchEvent(cancel)

    expect(cancel.defaultPrevented).toBe(true)
    expect(getByTestId('feedback-close').hasAttribute('disabled')).toBe(true)
  })

  it('starts a fresh draft after closing a sent one', async () => {
    await useFeedbackModal().open({ channel: 'sidebar' })
    await mountSuspended(FeedbackModal, { attachTo: document.body })
    await flushPromises()
    useState('feedback-form:result').value = { hasMessage: true }

    getByTestId('feedback-close').click()
    await flushPromises()

    expect(useState('feedback-form:result').value).toBeNull()
  })
})

describe('useFeedbackModal', () => {
  beforeEach(() => {
    useState('feedback-modal:open').value = false
  })

  it('scrolls to the form on the Help page instead of opening', async () => {
    route.path = '/help'

    const section = document.createElement('section')
    const star = document.createElement('input')

    section.id = 'feedback'
    star.className = 'js-feedback-first-star'
    section.append(star)
    section.scrollIntoView = vi.fn()
    document.body.append(section)

    await useFeedbackModal().open({ channel: 'sidebar' })

    expect(useFeedbackModal().isOpen.value).toBe(false)
    expect(section.scrollIntoView).toHaveBeenCalled()
    expect(document.activeElement).toBe(star)

    section.remove()
  })
})
