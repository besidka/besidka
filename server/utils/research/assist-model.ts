import type { LanguageModel } from 'ai'
import type { ResearchProviderId } from '#shared/types/research.d'
import { useGoogle } from '~~/server/utils/providers/google'
import { useOpenAI } from '~~/server/utils/providers/openai'
import type { KeyScope } from '~~/server/utils/keys/resolver'

export async function buildResearchAssistModelInstance(
  scope: KeyScope,
  providerId: ResearchProviderId,
  assistModel: string,
): Promise<LanguageModel> {
  if (providerId === 'openai') {
    const { instance } = await useOpenAI(
      scope,
      assistModel,
      [],
      'off',
    )

    return instance
  }

  const { instance } = await useGoogle(
    scope,
    assistModel,
    [],
    'off',
  )

  return instance
}
