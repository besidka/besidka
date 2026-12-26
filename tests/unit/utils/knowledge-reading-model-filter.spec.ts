import { describe, expect, it } from 'vitest'
import type { GatewayModel } from '#shared/types/gateways.d'
import type { Model } from '#shared/types/providers.d'
import {
  isKnowledgeReadingGatewayModelSelectable,
  isKnowledgeReadingModelSelectable,
} from '../../../app/utils/knowledge-reading-model-filter'

function createModel(input: Model['modalities']['input']): Model {
  return {
    id: 'model',
    name: 'Model',
    description: 'A model',
    contextLength: 1000,
    maxOutputTokens: 100,
    price: { tokens: 1000000, input: '1', output: '2' },
    priceTier: '$',
    modalities: { input, output: ['text'] },
    tools: [],
    toolCall: true,
  }
}

function createGatewayModel(input?: string[]): GatewayModel {
  return {
    id: 'vendor/model',
    name: 'Gateway model',
    toolCall: true,
    ...(input && { modalities: { input, output: ['text'] } }),
  } as GatewayModel
}

describe('knowledge reading model filter', () => {
  it('lists only direct models that see images', () => {
    expect(isKnowledgeReadingModelSelectable(createModel(['text', 'image'])))
      .toBe(true)
    expect(isKnowledgeReadingModelSelectable(createModel(['text'])))
      .toBe(false)
  })

  it('keeps a gateway model that does not say what it sees', () => {
    expect(isKnowledgeReadingGatewayModelSelectable(
      createGatewayModel(['text', 'image']),
    )).toBe(true)
    expect(isKnowledgeReadingGatewayModelSelectable(createGatewayModel()))
      .toBe(true)
    expect(isKnowledgeReadingGatewayModelSelectable(
      createGatewayModel(['text']),
    )).toBe(false)
  })
})
