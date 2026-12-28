import type { SQL } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import {
  LEGACY_VOICE_GROUP_KEY,
  LEGACY_VOICE_RULES,
} from '#shared/utils/organization-features'
import type * as schema from '~~/server/db/schema'

const LEGACY_VOICE_PATH = `$."${LEGACY_VOICE_GROUP_KEY}"`

/**
 * The saved rules for a statement that changes one of them, in the form of
 * `readOrganizationFeatureRules`: a rule of the former voice group becomes
 * the rules of its three parts, or it would come back once one of them is
 * removed.
 */
export function selectFeatureRules(
  column: typeof schema.organizations.featureRules
    | typeof schema.organizations.siteFeatureRules,
): SQL {
  const rules = sql`coalesce(${column}, '{}')`

  return sql`json_remove(
    json_patch(
      case json_extract(${rules}, ${LEGACY_VOICE_PATH})
        when 'off' then ${JSON.stringify(LEGACY_VOICE_RULES.off)}
        when 'on' then ${JSON.stringify(LEGACY_VOICE_RULES.on)}
        else '{}'
      end,
      ${rules}
    ),
    ${LEGACY_VOICE_PATH}
  )`
}
