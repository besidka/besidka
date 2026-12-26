import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Reading from '../../../../../app/components/Projects/Knowledge/Reading.vue'
import {
  createKnowledgeReadingModel,
  createKnowledgeReadingRun,
  scannedPdfItem,
} from '../../../../setup/helpers/knowledge-ui-fixtures'

enableAutoUnmount(afterEach)

const getItemText = vi.fn()
const readItem = {
  ...scannedPdfItem,
  extractor: 'transcribed',
  extractStatus: 'ready',
} as const
const imageItem = {
  ...scannedPdfItem,
  title: 'photo.png',
  mediaType: 'image/png',
  pageCount: null,
} as const

type Props = Partial<InstanceType<typeof Reading>['$props']>

async function mountReading(props: Props = {}) {
  const wrapper = await mountSuspended(Reading, {
    props: {
      item: scannedPdfItem,
      model: createKnowledgeReadingModel(),
      run: null,
      getItemText,
      ...props,
    },
  })

  return {
    wrapper,
    find: (id: string) => {
      return wrapper.find(`[data-testid="knowledge-reading-${id}"]`)
    },
  }
}

describe('Projects/Knowledge/Reading', () => {
  beforeEach(() => {
    getItemText.mockReset()
  })

  it('says who gets the pages and what it costs before the start', async () => {
    const { wrapper, find } = await mountReading({
      item: { ...scannedPdfItem, pageCount: 40 },
    })

    expect(find('intro').text()).toContain('Vision Model can look at each page')
    expect(find('cost').text()).toBe(
      'The pages go to Test Provider on your own key, for about $0.29 to $0.81.',
    )
    expect(find('start').text()).toBe('Read 40 pages')

    await find('start').trigger('click')

    expect(wrapper.emitted('start')).toHaveLength(1)
  })

  it('names a cost under a cent and an unknown price', async () => {
    const cheap = await mountReading({
      item: { ...scannedPdfItem, pageCount: 1 },
    })

    expect(cheap.find('cost').text()).toContain('for up to $0.020')
    expect(cheap.find('start').text()).toBe('Read 1 page')

    await cheap.wrapper.setProps({
      model: createKnowledgeReadingModel({ outputPrice: 0.5 }),
    })

    expect(cheap.find('cost').text()).toContain('for less than $0.01')

    const unknown = await mountReading({
      model: createKnowledgeReadingModel({ outputPrice: null }),
    })

    expect(unknown.find('cost').text())
      .toContain('The price of this model is not known')
  })

  it('asks for another model when this one does not see images', async () => {
    const { find } = await mountReading({
      model: createKnowledgeReadingModel({ seesImages: false }),
    })

    expect(find('cost').text())
      .toContain('Vision Model does not see images')
    expect(find('start').exists()).toBe(false)
  })

  it('talks about an image as an image', async () => {
    const { find } = await mountReading({ item: imageItem })

    expect(find('intro').text()).toContain('describe this image')
    expect(find('cost').text()).toContain('The image goes to')
    expect(find('start').text()).toBe('Read the image')
  })

  it('lets the user pick another model before the start', async () => {
    const { wrapper, find } = await mountReading({
      model: createKnowledgeReadingModel({ seesImages: false }),
    })

    expect(find('model').text()).toBe('Vision Model')

    wrapper.getComponent({ name: 'ProjectsKnowledgeReadingModelButton' })
      .vm.$emit('select', { source: 'provider', modelId: 'other' })

    expect(wrapper.emitted('pick-model'))
      .toEqual([[{ source: 'provider', modelId: 'other' }]])
  })

  it('waits for the pages on their way when it stops', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({ isStopping: true }),
    })

    expect(find('status').text()).toContain('Stopping')
    expect(find('stop').exists()).toBe(false)
  })

  it('names the model, the recipient and the cost of the other pages',
    async () => {
      const { find } = await mountReading({
        run: createKnowledgeReadingRun({
          phase: 'paused',
          totalPages: 41,
        }),
      })

      expect(find('model').text()).toBe('Vision Model')
      expect(find('cost').text()).toBe(
        'The other pages go to Test Provider on your own key, for about '
        + '$0.29 to $0.81.',
      )
    })

  it('says in plain words that the project is full', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({
        phase: 'paused',
        totalPages: 40,
        readPages: 10,
        savablePages: 9,
        fullLimit: 'project',
        costUsd: 0.05,
      }),
    })

    expect(find('paused').text())
      .toContain('This project has no room for more text')
    expect(find('paused').text()).toContain(
      'The text of 9 pages fits and is not saved yet, $0.050 so far. Save it '
      + 'without the rest, or first remove something from the project.',
    )
    expect(find('save').text()).toBe('Save 9 pages')
    expect(find('continue').exists()).toBe(false)
    expect(find('model').exists()).toBe(false)
  })

  it('says that nothing was sent when the storage is full', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({
        phase: 'paused',
        readPages: 0,
        hasText: false,
        fullLimit: 'storage',
      }),
    })

    expect(find('paused').text())
      .toContain('Your file storage has no room for more text')
    expect(find('paused').text()).toContain('Nothing was sent')
    expect(find('save').exists()).toBe(false)
  })

  it('shows the progress and stops', async () => {
    const { wrapper, find } = await mountReading({
      run: createKnowledgeReadingRun({ costUsd: 0.02 }),
    })

    expect(find('status').text()).toBe('1 of 3 pages read, $0.020 so far')
    expect(find('progress').attributes('value')).toBe('1')
    expect(find('progress').attributes('max')).toBe('3')

    await find('stop').trigger('click')

    expect(wrapper.emitted('stop')).toHaveLength(1)
  })

  it('offers no stop while the text is saved', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({ phase: 'saving' }),
    })

    expect(find('status').text()).toBe('Saving the text')
    expect(find('stop').exists()).toBe(false)
  })

  it('names one missing page without a number', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({ phase: 'paused', readPages: 2 }),
    })

    expect(find('continue').text()).toBe('Read the other page')
  })

  it('goes on, saves or discards a paused run', async () => {
    const { wrapper, find } = await mountReading({
      run: createKnowledgeReadingRun({ phase: 'paused' }),
    })

    expect(find('paused').text()).toContain('1 of 3 pages read')
    expect(find('continue').text()).toBe('Read the other 2 pages')
    expect(find('save').text()).toBe('Save 1 page')

    await find('continue').trigger('click')
    await find('save').trigger('click')

    expect(wrapper.emitted('resume')).toHaveLength(1)
    expect(wrapper.emitted('save')).toHaveLength(1)
    expect(find('discard').exists()).toBe(true)
  })

  it('shows why a run failed', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({
        phase: 'paused',
        readPages: 0,
        hasText: false,
        error: {
          message: 'The model request failed',
          why: 'Test Provider answered with status 401.',
          fix: 'Check the key.',
        } as any,
      }),
    })

    expect(find('paused').text()).toContain('The model request failed')
    expect(find('paused').text())
      .toContain('Test Provider answered with status 401. Check the key.')
    expect(find('continue').text()).toBe('Try again')
    expect(find('save').exists()).toBe(false)
  })

  it('has nothing to save or to go on with when all pages are blank',
    async () => {
      const { find } = await mountReading({
        run: createKnowledgeReadingRun({
          phase: 'paused',
          readPages: 3,
          hasText: false,
          savablePages: 0,
          error: { message: 'The model found no text in this file' } as any,
        }),
      })

      expect(find('paused').text()).toContain('There is nothing to save')
      expect(find('continue').exists()).toBe(false)
      expect(find('save').exists()).toBe(false)
      expect(find('discard').exists()).toBe(true)
    })

  it('waits for the run of another file', async () => {
    const { find } = await mountReading({
      run: createKnowledgeReadingRun({ itemId: 'other', itemName: 'b.pdf' }),
    })

    expect(find('other').text()).toContain('b.pdf is not finished yet')
    expect(find('start').classes()).toContain('btn-disabled')
    expect(find('running').exists()).toBe(false)
  })

  describe('a file a model read', () => {
    it('warns about mistakes, shows the text and reads again', async () => {
      getItemText.mockResolvedValue({
        ok: true,
        result: { text: '## Page 1\n\nHello' },
      })

      const { wrapper, find } = await mountReading({ item: readItem })

      expect(find('intro').text()).toContain('it can have mistakes')
      expect(find('start').text()).toBe('Read 3 pages again')

      await find('toggle-text').trigger('click')
      await flushPromises()

      expect(getItemText).toHaveBeenCalledWith('scan')
      expect(find('text').text()).toContain('Hello')

      await wrapper.setProps({
        item: { ...readItem, updatedAt: '2026-12-01T00:00:00.000Z' },
      })

      expect(find('text').exists()).toBe(false)
    })

    it('says why the text cannot be shown', async () => {
      getItemText.mockResolvedValue({
        ok: false,
        parsed: { message: 'Not found' },
      })

      const { find } = await mountReading({ item: readItem })

      await find('toggle-text').trigger('click')
      await flushPromises()

      expect(find('text-error').text()).toBe('Not found')
    })
  })
})
