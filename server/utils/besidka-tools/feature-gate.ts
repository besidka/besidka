import {
  evaluateFeature,
  getFeatureEvaluationConfig,
  isFeatureActive,
  loadFeatureRules,
  loadUserFeatureState,
} from '~~/server/utils/features/evaluate'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import type { FeatureKey } from '#shared/utils/features/registry'
import { resolveServerLogger } from '~~/server/utils/files/logger'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { listBesidkaTools } from '~~/server/utils/besidka-tools/registry'

type DbClient = ReturnType<typeof useDb>

const NO_TOOLS: ReadonlySet<string> = new Set()

/**
 * The registry names of Besidka tools whose `feature` is off for the user,
 * so chats, the permission list and approvals can treat them as absent. One
 * rules read and one user state read cover every gated tool. Any failure
 * hides every gated tool: a closed feature must not show up because a flag
 * could not be read.
 */
export async function loadUnavailableBesidkaTools(
  userId: number,
  db: DbClient,
  options: { kv?: FeatureKv, logger?: LoggerLike } = {},
): Promise<ReadonlySet<string>> {
  const gatedTools = listBesidkaTools().filter((tool) => {
    return tool.feature !== undefined
  })

  if (!gatedTools.length) {
    return NO_TOOLS
  }

  const logger = resolveServerLogger(options.logger)

  try {
    const kv = options.kv ?? useKV()
    const [rules, userState] = await Promise.all([
      loadFeatureRules(kv, db, logger),
      loadUserFeatureState(db, userId),
    ])
    const config = getFeatureEvaluationConfig()
    const activeByFeature = new Map<FeatureKey, boolean>()

    for (const tool of gatedTools) {
      const feature = tool.feature as FeatureKey

      if (!activeByFeature.has(feature)) {
        const resolution = await evaluateFeature(feature, {
          rules,
          userState,
          config,
        })

        activeByFeature.set(
          feature,
          isFeatureActive(feature, resolution, userState, null),
        )
      }
    }

    return new Set(gatedTools
      .filter(tool => !activeByFeature.get(tool.feature as FeatureKey))
      .map(tool => tool.name))
  } catch (exception) {
    logger.set({
      attributes: {
        besidkaTools: {
          featureGate: 'failed',
          error: exception instanceof Error
            ? exception.message
            : String(exception),
        },
      },
    })

    return new Set(gatedTools.map(tool => tool.name))
  }
}
