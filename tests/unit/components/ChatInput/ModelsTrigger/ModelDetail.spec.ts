import { mountSuspended } from '@nuxt/test-utils/runtime'
import { describe, expect, it } from 'vitest'
import type { VueWrapper } from '@vue/test-utils'
import type { Model } from '#shared/types/providers.d'
import ModelDetail
  from '../../../../../app/components/ChatInput/ModelsTrigger/ModelDetail.vue'
import { providers } from '../../../../../providers'

function createModel(overrides: Partial<Model> = {}): Model {
  return {
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    description: 'Flagship chat model',
    contextLength: 400_000,
    maxOutputTokens: 128_000,
    releaseDate: '2026-05-01',
    price: {
      tokens: 1_000_000,
      input: 'from $2.50',
      output: 'from $15.00',
    },
    priceTier: '$$',
    modalities: {
      input: ['text', 'image'],
      output: ['text'],
    },
    tools: [],
    toolCall: true,
    ...overrides,
  }
}

function mountDetail(
  model: Model = createModel(),
  props: Partial<{
    providerName: string
    isKeyMissing: boolean
    payer: string | null
  }> = {},
) {
  return mountSuspended(ModelDetail, {
    props: {
      model,
      providerName: 'OpenAI',
      ...props,
    },
    global: {
      stubs: {
        NuxtLink: {
          props: ['to'],
          template: '<a :href="to"><slot /></a>',
        },
      },
    },
  })
}

function readSpecs(wrapper: VueWrapper): Record<string, string> {
  const specs = wrapper.get('[data-testid="model-detail-specs"]')
  const values = specs.findAll('dd')

  return Object.fromEntries(specs.findAll('dt').map((label, index) => {
    return [label.text(), values[index]?.text() ?? '']
  }))
}

function readSpecLabels(wrapper: VueWrapper): string[] {
  return wrapper.get('[data-testid="model-detail-specs"]')
    .findAll('dt')
    .map((label) => {
      return label.text()
    })
}

describe('ChatInput/ModelsTrigger/ModelDetail', () => {
  it('keys the panel by the model id without claiming a landmark role', async () => {
    const wrapper = await mountDetail()
    const panel = wrapper.get('[data-testid="model-detail-panel"]')

    expect(panel.attributes('id')).toBe('model-detail-gpt-5.4')
    expect(panel.attributes('role')).toBeUndefined()
  })

  it('renders the name, description and price tier badge with a tooltip', async () => {
    const wrapper = await mountDetail()
    const priceTier = wrapper.get('[data-testid="model-detail-price-tier"]')

    expect(wrapper.get('h3').text()).toBe('GPT-5.4')
    expect(wrapper.text()).toContain('Flagship chat model')
    expect(priceTier.text()).toContain('$$')
    expect(priceTier.classes()).toContain('badge-info')
    expect(priceTier.classes()).toContain('tooltip')
    expect(priceTier.classes()).toContain('tooltip-soft')
    expect(priceTier.classes()).toContain('tooltip-bottom')
    expect(priceTier.attributes('data-tip')).toBe('from $2.50 / from $15.00')
  })

  it('explains why a deprecated model should not be used', async () => {
    const wrapper = await mountDetail(createModel({ status: 'deprecated' }))
    const notice = wrapper.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain('deprecated this model')
    expect(notice.text()).toContain('no longer be selected')
  })

  it('omits the deprecation notice for a supported model', async () => {
    const wrapper = await mountDetail()

    expect(
      wrapper.find('[data-testid="model-detail-deprecated-notice"]').exists(),
    ).toBe(false)
  })

  it('appends the scheduled shutdown date to the deprecation notice', async () => {
    const wrapper = await mountDetail(createModel({
      status: 'deprecated',
      retiredAt: '2099-10-02',
    }))
    const notice = wrapper.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain(
      'It is scheduled to shut down on October 2, 2099.',
    )
  })

  it('names the replacement model instead of a shutdown date', async () => {
    const wrapper = await mountDetail(createModel({
      status: 'deprecated',
      replacedBy: 'gemini-4-carbon',
    }))
    const notice = wrapper.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain(
      'The provider now answers it with Gemini 4 Carbon.',
    )
    expect(notice.text()).not.toContain('shut down')
  })

  it('uses past tense once the shutdown date has passed', async () => {
    const wrapper = await mountDetail(createModel({
      status: 'deprecated',
      retiredAt: '2000-03-09',
    }))
    const notice = wrapper.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain('It was shut down on March 9, 2000.')
    expect(notice.text()).not.toContain('scheduled to shut down')
  })

  it('shows an informational retire notice for a selectable model', async () => {
    const wrapper = await mountDetail(createModel({
      retiredAt: '2099-05-07',
    }))

    expect(
      wrapper.find('[data-testid="model-detail-deprecated-notice"]').exists(),
    ).toBe(false)
    expect(wrapper.get('[data-testid="model-detail-retire-notice"]').text())
      .toContain('Scheduled to retire on May 7, 2099.')
  })

  it('names the replacement of a model the provider shuts down', async () => {
    const upcoming = await mountDetail(createModel({
      retiredAt: '2099-02-10',
      replacedBy: 'gpt-image-2.6-flare',
    }))
    const past = await mountDetail(createModel({
      retiredAt: '2000-02-10',
      replacedBy: 'gpt-image-2.6-flare',
    }))

    expect(upcoming.get('[data-testid="model-detail-retire-notice"]').text())
      .toBe('Scheduled to retire on February 10, 2099.'
        + ' GPT Image 2.6 Flare will replace it.')

    const notice = past.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain('shut this model down')
    expect(notice.text()).toContain('GPT Image 2.6 Flare replaces it.')
    expect(notice.text()).not.toContain('now answers it')
  })

  it('treats a model past its shutdown day as legacy', async () => {
    const wrapper = await mountDetail(createModel({
      retiredAt: '2000-05-07',
    }))
    const notice = wrapper.get('[data-testid="model-detail-deprecated-notice"]')

    expect(notice.text()).toContain('shut this model down')
    expect(notice.text()).toContain('It was shut down on May 7, 2000.')
    expect(
      wrapper.find('[data-testid="model-detail-retire-notice"]').exists(),
    ).toBe(false)
  })

  it('announces a dated price change before it starts', async () => {
    const wrapper = await mountDetail(createModel({
      priceChanges: [{
        from: '2099-01-01',
        price: {
          tokens: 1_000_000,
          input: '$1.50',
          output: '$7.50',
        },
        priceTier: '$$',
      }],
    }))

    expect(
      wrapper.get('[data-testid="model-detail-price-change-notice"]').text(),
    ).toBe('The provider changes the price to $1.50 input and $7.50 output'
      + ' per million tokens on January 1, 2099.')
  })

  it('announces a change of the cache write price alone', async () => {
    const { price, priceTier } = createModel()
    const wrapper = await mountDetail(createModel({
      priceChanges: [{
        from: '2099-01-12',
        price: { ...price, cacheWrite: 1.875 },
        priceTier,
      }],
    }))

    expect(
      wrapper.get('[data-testid="model-detail-price-change-notice"]').text(),
    ).toBe('Cache writes will cost $1.875 per million tokens'
      + ' from January 12, 2099.')
  })

  it('drops the price change notice once the change has started', async () => {
    const wrapper = await mountDetail(createModel({
      priceChanges: [{
        from: '2000-01-01',
        price: {
          tokens: 1_000_000,
          input: '$1.50',
          output: '$7.50',
        },
        priceTier: '$$',
      }],
    }))

    expect(
      wrapper.find('[data-testid="model-detail-price-change-notice"]')
        .exists(),
    ).toBe(false)
  })

  it('omits the retire notice when the model has no retirement date', async () => {
    const wrapper = await mountDetail()

    expect(
      wrapper.find('[data-testid="model-detail-retire-notice"]').exists(),
    ).toBe(false)
  })

  it('flows inline instead of overlaying the model list', async () => {
    const wrapper = await mountDetail()
    const panel = wrapper.get('[data-testid="model-detail-panel"]')

    expect(panel.classes()).not.toContain('absolute')
    expect(panel.classes()).not.toContain('bottom-0')
  })

  it('omits the description paragraph when the model has none', async () => {
    const wrapper = await mountDetail(createModel({ description: '' }))

    expect(wrapper.find('p').exists()).toBe(false)
  })

  it('renders a capability badge for each declared capability', async () => {
    const model = createModel({
      tools: ['web_search', 'image_generation'],
      reasoning: { mode: 'toggle' },
      research: {
        tier: 'quick',
        assistModel: 'gpt-5.4-nano',
        costEstimate: '~$1 / task',
        timeEstimate: '5–15 min',
      },
    })
    const wrapper = await mountDetail(model)
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
      .map((badge) => {
        return badge.text()
      })

    expect(badges).toEqual([
      'Reasoning',
      'Web search',
      'Image generation',
      'Vision',
      'Deep research',
      'Tool calling',
    ])
  })

  it('renders an always-on reasoning badge for a model with '
    + 'reasoningAlwaysOn but no reasoning capability', async () => {
    const model = createModel({ reasoningAlwaysOn: true })
    const wrapper = await mountDetail(model)
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
      .map((badge) => {
        return badge.text()
      })

    expect(badges).toEqual(['Always reasons', 'Vision', 'Tool calling'])
  })

  it('lists vision as a separate badge from image generation', async () => {
    const model = createModel({
      modalities: { input: ['text', 'image'], output: ['text'] },
    })
    const wrapper = await mountDetail(model)
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
      .map((badge) => {
        return badge.text()
      })

    expect(badges).toEqual(['Vision', 'Tool calling'])
  })

  it('renders a Tool calling badge with the wrench icon', async () => {
    const model = createModel({
      modalities: { input: ['text'], output: ['text'] },
      toolCall: true,
    })
    const wrapper = await mountDetail(model)
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
    const toolCall = badges.find((badge) => {
      return badge.text() === 'Tool calling'
    })

    expect(toolCall).toBeDefined()
    expect(toolCall?.findComponent({ name: 'NuxtIcon' }).props('name'))
      .toBe('lucide:wrench')
    expect(toolCall?.classes())
      .toContain('[--badge-color:var(--color-slate-700)]')
  })

  it('omits the Tool calling badge for a model without toolCall', async () => {
    const model = createModel({
      modalities: { input: ['text'], output: ['text'] },
      toolCall: false,
    })
    const wrapper = await mountDetail(model)

    expect(
      wrapper.find('[data-testid="model-detail-capabilities"]').exists(),
    ).toBe(false)
  })

  it('gives only the Vision badge a tooltip explaining the capability', async () => {
    const model = createModel({
      tools: ['web_search'],
      modalities: { input: ['text', 'image'], output: ['text'] },
    })
    const wrapper = await mountDetail(model)
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
    const vision = badges.find((badge) => {
      return badge.text() === 'Vision'
    })
    const webSearch = badges.find((badge) => {
      return badge.text() === 'Web search'
    })

    expect(vision?.classes()).toContain('tooltip')
    expect(vision?.classes()).toContain('tooltip-soft')
    expect(vision?.classes()).toContain('tooltip-bottom')
    expect(vision?.classes()).toContain('badge-accent')
    expect(vision?.classes()).not.toContain('badge-secondary')
    expect(vision?.attributes('data-tip')).toBe('Can see images')

    expect(webSearch?.classes()).not.toContain('tooltip')
    expect(webSearch?.attributes('data-tip')).toBeUndefined()
  })

  it('renders the Vision badge for the real gpt-4.1 catalog model, tied '
    + 'to the same Input row', async () => {
    const openai = providers.find((provider) => {
      return provider.id === 'openai'
    })
    const model = openai?.models.find((candidate) => {
      return candidate.id === 'gpt-4.1'
    })

    expect(model).toBeDefined()

    const wrapper = await mountDetail(model as Model, {
      providerName: 'OpenAI',
    })
    const badges = wrapper
      .get('[data-testid="model-detail-capabilities"]')
      .findAll('.badge-soft')
      .map((badge) => {
        return badge.text()
      })

    expect(badges).toContain('Vision')
    expect(readSpecs(wrapper).Input).toContain('image')
  })

  it('renders no capability badges for a plain model', async () => {
    const wrapper = await mountDetail(createModel({
      modalities: { input: ['text'], output: ['text'] },
      toolCall: false,
    }))

    expect(wrapper.find('[data-testid="model-detail-capabilities"]').exists())
      .toBe(false)
  })

  it('lists the full spec table for a regular model', async () => {
    const wrapper = await mountDetail()

    expect(readSpecs(wrapper)).toEqual({
      'Provider': 'OpenAI',
      'Context': '400,000 tokens',
      'Max output': '128,000 tokens',
      'Input': 'text, image',
      'Output': 'text',
      'Price': 'from $2.50 in / from $15.00 out per 1M tokens',
      'Added on': 'May 2026',
    })
  })

  it('drops the token rows for a model that reports zero limits', async () => {
    const model = createModel({
      id: 'gpt-image-2',
      name: 'GPT Image 2',
      contextLength: 0,
      maxOutputTokens: 0,
      imageGeneration: { controllerModel: 'gpt-5-nano' },
      price: {
        tokens: 1_000_000,
        input: '$10.00',
        output: '$40.00',
        display: '$0.04 / medium image',
      },
      modalities: { input: ['text', 'image'], output: ['image'] },
    })
    const wrapper = await mountDetail(model)
    const labels = readSpecLabels(wrapper)

    expect(labels).not.toContain('Context')
    expect(labels).not.toContain('Max output')
    expect(readSpecs(wrapper).Price).toBe('$0.04 / medium image')
  })

  it('shows the latest update after the added date for a moved alias', async () => {
    const wrapper = await mountDetail(createModel({
      releaseDate: '2026-09-10',
      updatedOn: '2026-12-14',
    }))
    const specs = readSpecs(wrapper)
    const labels = readSpecLabels(wrapper)

    expect(specs['Added on']).toBe('Sep 2026')
    expect(specs['Updated on']).toBe('Dec 2026')
    expect(labels.indexOf('Updated on')).toBe(labels.indexOf('Added on') + 1)
  })

  it('drops the release row for a model without a release date', async () => {
    const wrapper = await mountDetail(createModel({ releaseDate: undefined }))

    expect(readSpecLabels(wrapper)).not.toContain('Added on')
  })

  it('drops the modality rows when the model declares none', async () => {
    const wrapper = await mountDetail(createModel({
      modalities: { input: [], output: [] },
    }))
    const labels = readSpecLabels(wrapper)

    expect(labels).not.toContain('Input')
    expect(labels).not.toContain('Output')
  })

  it('falls back to the input price alone when there is no output price', async () => {
    const wrapper = await mountDetail(createModel({
      price: { tokens: 1_000_000, input: '$0.10', output: '' },
    }))

    expect(readSpecs(wrapper).Price).toBe('$0.10')
  })

  it('renders a dash when the model has no price at all', async () => {
    const wrapper = await mountDetail(createModel({
      price: { tokens: 1_000_000, input: '', output: '' },
    }))

    expect(readSpecs(wrapper).Price).toBe('—')
  })

  it('lists the reasoning levels for a model that exposes them', async () => {
    const wrapper = await mountDetail(createModel({
      reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] },
    }))

    expect(readSpecs(wrapper)['Reasoning levels']).toBe('low, medium, high')
  })

  it('omits the reasoning levels row for a toggle-only model', async () => {
    const wrapper = await mountDetail(createModel({
      reasoning: { mode: 'toggle' },
    }))

    expect(readSpecLabels(wrapper)).not.toContain('Reasoning levels')
  })

  it('lists the research cost and time estimates', async () => {
    const wrapper = await mountDetail(createModel({
      research: {
        tier: 'thorough',
        assistModel: 'gpt-5.4-nano',
        costEstimate: '~$5 / task',
        timeEstimate: '20–40 min',
      },
    }))
    const specs = readSpecs(wrapper)

    expect(specs['Research cost']).toBe('~$5 / task')
    expect(specs['Research time']).toBe('20–40 min')
  })

  it('lists the image cost estimate for an image model', async () => {
    const wrapper = await mountDetail(createModel({
      imageGeneration: {
        controllerModel: 'gpt-6-luna',
        costEstimate: '~$0.010–$0.013 / medium image',
      },
    }))

    expect(readSpecs(wrapper)['Image cost'])
      .toBe('~$0.010–$0.013 / medium image')
  })

  it('omits the image cost row when there is no image cost estimate', async () => {
    const wrapper = await mountDetail(createModel({
      imageGeneration: { controllerModel: 'gpt-6-luna' },
    }))

    expect(readSpecLabels(wrapper)).not.toContain('Image cost')
  })

  it('always offers a close button and ignores hover on the panel', async () => {
    const wrapper = await mountDetail()
    const panel = wrapper.get('[data-testid="model-detail-panel"]')

    await panel.trigger('mouseenter')
    await panel.trigger('mouseleave')

    expect(wrapper.find('button[aria-label="Close model details"]').exists())
      .toBe(true)

    await wrapper.get('button[aria-label="Close model details"]')
      .trigger('click')

    expect(wrapper.emitted('close')).toEqual([[]])
  })

  describe('missing provider key', () => {
    it('names the provider and links to the keys page', async () => {
      const wrapper = await mountDetail(createModel(), {
        isKeyMissing: true,
        providerName: 'Moonshot AI',
      })
      const notice = wrapper.get('[data-testid="model-detail-key-notice"]')

      expect(notice.text()).toContain('Moonshot AI models need your own API key')
      expect(
        notice.get('[data-testid="model-detail-key-link"]').attributes('href'),
      ).toBe('/profile/keys')
    })

    it('shows no notice when the key is present', async () => {
      const wrapper = await mountDetail()

      expect(wrapper.find('[data-testid="model-detail-key-notice"]').exists())
        .toBe(false)
    })
  })

  it('says who pays only when there is a payer to name', async () => {
    const paid = await mountDetail(createModel(), { payer: 'Acme' })
    const personal = await mountDetail(createModel(), { payer: null })

    expect(paid.get('[data-testid="model-detail-specs"]').text())
      .toMatch(/Paid by\s*Acme/)
    expect(personal.text()).not.toContain('Paid by')
  })
})
