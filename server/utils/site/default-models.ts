import type { DefaultModels } from '#shared/utils/default-models'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { toUsableDefaultModels } from '#shared/utils/default-models'
import { providers } from '~~/providers'
import { loadSiteSnapshot } from '~~/server/utils/site/snapshot'

/**
 * The default models that a site admin set and that can be used today. It
 * never throws: without an answer every task keeps the default in the code.
 */
export async function loadDefaultModels(
  logger?: LoggerLike,
): Promise<DefaultModels> {
  const { defaultModels } = await loadSiteSnapshot(logger)

  return toUsableDefaultModels(providers, defaultModels)
}
