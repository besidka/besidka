import type { FeatureDefinition } from '#shared/utils/features/registry'

/**
 * Specs that exercise the generic evaluator against the real registry use
 * unreleased flags such as `artifacts` as examples. A registry entry is off
 * everywhere until its code ships (`available`), so those specs mark every
 * entry available. The registry is imported dynamically so a spec that calls
 * `vi.resetModules()` can mark the fresh module instance again.
 */
export async function markAllFeaturesAvailable() {
  const { FEATURE_REGISTRY } = await import('#shared/utils/features/registry')

  for (const definition of Object.values(FEATURE_REGISTRY)) {
    (definition as FeatureDefinition).available = true
  }

  return FEATURE_REGISTRY
}

/**
 * The generic evaluator specs use real flags such as `artifacts` as examples
 * and expect the registry default to be off. A released flag is on by
 * default, so those specs hold every flag at default off for their own module
 * instance; `tests/unit/utils/features/registry.spec.ts` covers which flags
 * are released.
 */
export async function holdAllFeaturesAtDefaultOff() {
  const { FEATURE_REGISTRY } = await import('#shared/utils/features/registry')

  for (const definition of Object.values(FEATURE_REGISTRY)) {
    (definition as FeatureDefinition).default = false
  }

  return FEATURE_REGISTRY
}
