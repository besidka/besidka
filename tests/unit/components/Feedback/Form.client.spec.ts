import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { shallowRef } from 'vue'
import FeedbackForm from '../../../../app/components/Feedback/Form.client.vue'

const mocks = vi.hoisted(() => {
  return {
    fetch: vi.fn(),
    requestToken: vi.fn(async () => ''),
  }
})

mockNuxtImport('useAuth', () => {
  return () => ({
    loggedIn: shallowRef(true),
    user: shallowRef({ id: '7', name: 'Ada', email: 'ada@example.test' }),
  })
})

mockNuxtImport('$fetch', () => {
  return (...args: unknown[]) => mocks.fetch(...args)
})

mockNuxtImport('useCaptcha', () => {
  return () => ({ requestToken: mocks.requestToken })
})

const DRAFT_DEFAULTS: Record<string, unknown> = {
  'feedback-form:rating': null,
  'feedback-form:message': '',
  'feedback-form:name': null,
  'feedback-form:images': [],
  'feedback-form:converting': 0,
  'feedback-form:sending': false,
  'feedback-form:next': 0,
  'feedback-form:result': null,
  'feedback-form:error': null,
  'feedback-form:field-errors': {},
  'feedback-form:tried': false,
  'feedback-form:submission-key': '',
  'feedback-form:announcement': '',
}

function resetDraft() {
  for (const [key, value] of Object.entries(DRAFT_DEFAULTS)) {
    useState(key).value = structuredClone(value)
  }
}

async function submitForm(wrapper: { get: (selector: string) => any }) {
  await wrapper.get('[data-testid="feedback-form"]').trigger('submit')
  await vi.waitFor(() => {
    expect(useState('feedback-form:sending').value).toBe(false)
  })
  await flushPromises()
}

async function mountForm(props: Record<string, unknown> = {}) {
  return await mountSuspended(FeedbackForm, {
    props: { variant: 'page', channel: 'help', ...props },
  })
}

describe('Feedback/Form', () => {
  beforeEach(() => {
    resetDraft()
    mocks.fetch.mockReset()
    mocks.requestToken.mockReset()
    mocks.requestToken.mockResolvedValue('')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('prefills the name from the account', async () => {
    const wrapper = await mountForm()
    const input = wrapper.get('[data-testid="feedback-name"]')

    expect((input.element as HTMLInputElement).value).toBe('Ada')
  })

  it('asks for a rating or a message on an empty send', async () => {
    const wrapper = await mountForm()

    await submitForm(wrapper)

    expect(wrapper.text()).toContain('Pick a rating or write a message.')
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('needs a message for a low rating', async () => {
    const wrapper = await mountForm()

    await wrapper.get('[data-testid="feedback-rating-1"]').setValue(true)
    await submitForm(wrapper)

    expect(wrapper.get('[data-testid="feedback-message-error"]').text())
      .toContain('A message is required for 1 or 2 stars.')
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('sends stars alone as a rating and thanks the user', async () => {
    mocks.fetch.mockResolvedValue({
      reference: 'fb_abc',
      hasMessage: false,
      hasRating: true,
      receiptSent: false,
      imagesStored: 0,
      imagesFailed: 0,
      imagesDropped: 0,
      retryAfter: 60,
    })

    const wrapper = await mountForm()

    await wrapper.get('[data-testid="feedback-rating-5"]').setValue(true)

    expect(wrapper.get('[data-testid="feedback-submit"]').text())
      .toBe('Send rating')

    await submitForm(wrapper)

    expect(mocks.fetch).toHaveBeenCalledTimes(1)

    const [url, options] = mocks.fetch.mock.calls[0]!
    const body = options.body as FormData

    expect(url).toBe('/api/v1/feedback')
    expect(body.get('channel')).toBe('help')
    expect(body.get('rating')).toBe('5')
    expect(body.get('message')).toBeNull()
    expect(body.get('name')).toBe('Ada')
    expect(JSON.parse(String(body.get('context')))).toEqual(
      expect.objectContaining({ device: expect.any(String) }),
    )
    expect(wrapper.get('[data-testid="feedback-success"]').text())
      .toContain('Thank you for rating Besidka.')
  })

  it('sends a message with the Turnstile token and names the receipt', async () => {
    mocks.requestToken.mockResolvedValue('turnstile-token')
    mocks.fetch.mockResolvedValue({
      reference: 'fb_abc',
      hasMessage: true,
      hasRating: false,
      receiptSent: true,
      imagesStored: 0,
      imagesFailed: 0,
      imagesDropped: 0,
      retryAfter: 60,
    })

    const wrapper = await mountForm()

    await wrapper.get('[data-testid="feedback-message"]')
      .setValue('The export button does nothing')
    await submitForm(wrapper)

    const [, options] = mocks.fetch.mock.calls[0]!

    expect(options.headers).toEqual({
      'x-captcha-response': 'turnstile-token',
    })
    expect(wrapper.get('[data-testid="feedback-success"]').text())
      .toContain('A copy is on its way to ada@example.test.')
  })

  it('keeps the text and shows the cooldown after a 429', async () => {
    mocks.fetch.mockRejectedValue(Object.assign(new Error('Too many'), {
      status: 429,
      response: { headers: new Headers({ 'retry-after': '40' }) },
      data: { message: 'You sent feedback less than a minute ago.' },
    }))

    const wrapper = await mountForm()

    await wrapper.get('[data-testid="feedback-message"]').setValue('Hello')
    await submitForm(wrapper)

    expect((wrapper.get('[data-testid="feedback-message"]')
      .element as HTMLTextAreaElement).value).toBe('Hello')
    expect(wrapper.get('[data-testid="feedback-submit"]').text())
      .toMatch(/^Send again in \d+ s$/)
    expect(wrapper.find('[data-testid="feedback-error"]').exists()).toBe(true)
  })

  it('sends nothing when the anti-abuse check does not finish', async () => {
    mocks.requestToken.mockResolvedValue(null as unknown as string)

    const wrapper = await mountForm()

    await wrapper.get('[data-testid="feedback-message"]').setValue('Hello')
    await submitForm(wrapper)

    expect(mocks.fetch).not.toHaveBeenCalled()
    expect((wrapper.get('[data-testid="feedback-message"]')
      .element as HTMLTextAreaElement).value).toBe('Hello')
  })

  it('warns that screenshots need a message', async () => {
    const wrapper = await mountForm()
    const images = useState('feedback-form:images')

    images.value = [{
      id: 'one',
      name: 'shot.webp',
      size: 2048,
      previewUrl: 'blob:one',
      file: new File(['x'], 'shot.webp', { type: 'image/webp' }),
    }]
    await flushPromises()

    expect(wrapper.find('[data-testid="feedback-images-need-message"]')
      .exists()).toBe(true)
  })

  it('shows Cancel only in the dialog', async () => {
    const page = await mountForm()

    expect(page.find('[data-testid="feedback-cancel"]').exists()).toBe(false)

    const dialog = await mountForm({ variant: 'dialog', channel: 'sidebar' })

    expect(dialog.find('[data-testid="feedback-cancel"]').exists()).toBe(true)
  })
})
