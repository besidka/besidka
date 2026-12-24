import type {
  ResearchJobProviderId,
  ResearchProviderId,
} from '#shared/types/research.d'
import type { ResearchEngine } from '#shared/types/research-custom.d'

export interface ResearchJobEngineFields {
  engine: ResearchEngine | null
  provider: ResearchJobProviderId
}

function isHostedResearchProvider(
  provider: ResearchJobProviderId,
): provider is ResearchProviderId {
  return provider === 'openai' || provider === 'google'
}

/**
 * The provider whose own research agent runs the job, or `null` for a custom
 * run. A custom job can also name OpenAI or Google, so the provider alone
 * does not tell which engine runs it. Rows from before the custom engine have
 * no engine and are hosted.
 */
export function getHostedResearchProviderId(
  job: ResearchJobEngineFields,
): ResearchProviderId | null {
  if (job.engine === 'custom') {
    return null
  }

  return isHostedResearchProvider(job.provider) ? job.provider : null
}
