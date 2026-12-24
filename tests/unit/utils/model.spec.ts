import type { Model } from '#shared/types/providers.d'
import { describe, expect, it } from 'vitest'
import google from '../../../providers/google'
import openai from '../../../providers/openai'
import { providers } from '../../../providers'
import {
  getControllerModelId,
  getImageGenerationModelId,
  getImageGenerationProviders,
  getModelInputModalities,
  getRequiredModelTools,
  isImageGenerationModel,
} from '../../../shared/utils/model'

const googleImageModelIds = [
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-3-pro-image',
  'gemini-2.5-flash-image',
]

function getConfiguredModel(modelId: string): Model {
  const model = providers.flatMap(provider => provider.models)
    .find((candidate) => {
      return candidate.id === modelId
    })

  if (!model) {
    throw new Error(`Missing model ${modelId}`)
  }

  return model
}

describe('image generation models', () => {
  it('configures the OpenAI image models without default tools', () => {
    const openAiImageModelIds = [
      'gpt-image-2.6-sunburst',
      'gpt-image-2.6-flare',
      'gpt-image-2.5-sunburst',
      'gpt-image-2.5-flare',
      'gpt-image-2',
    ]

    for (const modelId of openAiImageModelIds) {
      const model = getConfiguredModel(modelId)

      expect(model.tools).toEqual([])
      expect(model.modalities.output).toEqual(['image'])
      expect(model.price.display).toContain('image')
      expect(getControllerModelId(model)).toBe('gpt-6-luna')
      expect(getRequiredModelTools(model)).toEqual(['image_generation'])
    }

    expect(getConfiguredModel('gpt-image-2').price.display)
      .toContain('/ medium image')
  })

  it('keeps every image-generation model at the tail of its provider, '
    + 'after all chat models', () => {
    for (const provider of providers) {
      const firstImageIndex = provider.models.findIndex((model) => {
        return isImageGenerationModel(model)
      })

      if (firstImageIndex === -1) {
        continue
      }

      const trailingModels = provider.models.slice(firstImageIndex)

      for (const model of trailingModels) {
        expect(isImageGenerationModel(model)).toBe(true)
      }
    }
  })

  it('appends current Google image models in the documented order', () => {
    const appendedIds = google.models
      .slice(-googleImageModelIds.length)
      .map(model => model.id)

    expect(appendedIds).toEqual(googleImageModelIds)

    for (const modelId of googleImageModelIds) {
      const model = getConfiguredModel(modelId)

      expect(model.tools).toEqual([])
      expect(model.imageGeneration).toEqual({
        controllerModel: 'gemini-3.5-flash-lite',
      })
      expect(model.price.display).toContain('/ ')
    }
  })

  it('does not add deprecated or video generation models', () => {
    const configuredIds = [...openai.models, ...google.models]
      .map(model => model.id)

    expect(configuredIds).not.toContain('gpt-image-1.5')
    expect(configuredIds.some(id => /veo|video|omni/i.test(id))).toBe(false)
    expect(configuredIds.some(id => id.startsWith('imagen-'))).toBe(false)
  })

  it('keeps regular models on their own controller and image fallback', () => {
    const model = getConfiguredModel('gpt-5-mini')

    expect(isImageGenerationModel(model)).toBe(false)
    expect(getRequiredModelTools(model)).toEqual([])
    expect(getControllerModelId(model)).toBe('gpt-5-mini')
    expect(getImageGenerationModelId(model, 'gpt-image-2'))
      .toBe('gpt-image-2')
  })

  it('uses the selected image model for generation', () => {
    const model = getConfiguredModel('gemini-3-pro-image')

    expect(isImageGenerationModel(model)).toBe(true)
    expect(getImageGenerationModelId(
      model,
      'gemini-3.1-flash-image',
    )).toBe('gemini-3-pro-image')
  })

  it('handles an unresolved model gracefully', () => {
    expect(isImageGenerationModel(null)).toBe(false)
    expect(isImageGenerationModel(undefined)).toBe(false)
    expect(getRequiredModelTools(null)).toEqual([])
    expect(getImageGenerationModelId(null, 'gpt-image-2'))
      .toBe('gpt-image-2')
  })

  it('derives the image-generation provider allowlist from the catalog, '
    + 'so every curated image-generation model\'s provider is recognized',
  () => {
    const imageGenerationProviders = getImageGenerationProviders()

    for (const provider of providers) {
      const hasImageGenerationModel = provider.models.some((model) => {
        return isImageGenerationModel(model)
      })

      if (!hasImageGenerationModel) {
        continue
      }

      expect(imageGenerationProviders).toContain(provider.id)
    }
  })
})

describe('getModelInputModalities', () => {
  it('returns the model\'s own modalities for a regular model', () => {
    const model = getConfiguredModel('gpt-5-mini')

    expect(getModelInputModalities(model)).toEqual(model.modalities.input)
  })

  it('returns the controller modalities for every image-generation model',
    () => {
      for (const provider of providers) {
        for (const model of provider.models) {
          if (!model.imageGeneration) {
            continue
          }

          const controllerModel = provider.models.find((candidate) => {
            return candidate.id === getControllerModelId(model)
          })

          expect(controllerModel).toBeDefined()
          expect(getModelInputModalities(model))
            .toEqual(controllerModel!.modalities.input)
        }
      }
    })

  it('lets a PDF reach the OpenAI controller of an image model', () => {
    const imageModel = getConfiguredModel('gpt-image-2')
    const controllerModel = getConfiguredModel('gpt-6-luna')

    expect(controllerModel.modalities.input).toContain('pdf')
    expect(getModelInputModalities(imageModel)).toContain('pdf')
  })

  it('falls back to the model\'s own modalities when the controller '
    + 'is not in the catalog', () => {
    const model = {
      ...getConfiguredModel('gpt-image-2'),
      imageGeneration: { controllerModel: 'missing-controller' },
    }

    expect(getModelInputModalities(model)).toEqual(model.modalities.input)
  })

  it('ignores a controller id that exists only under another provider', () => {
    const model = {
      ...getConfiguredModel('gpt-image-2'),
      imageGeneration: { controllerModel: 'gemini-2.5-flash-lite' },
    }

    expect(getModelInputModalities(model)).toEqual(model.modalities.input)
  })
})
