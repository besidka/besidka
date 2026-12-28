import { and, isNotNull, or, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { ownMemoryState } from '~~/server/utils/projects/memory-state'

/**
 * SQL twin of `resolveProjectAutoUpdate` for a project chat, shared by the
 * sweep selection and the "chats left for the sweep" settle check so the two
 * can never drift. Reads `chats.activity_at`, `user_settings.*` of the
 * owner of the chat, and the state of their notes: on `projects` when the
 * project is theirs, else in `project_states`. So the caller must have all
 * four joined. A chat passes
 * when its project is not disabled and either the project is `on` (cut-over
 * recorded, activity after the later of the project stamp and the account
 * stamp while the account switch is on) or the project inherits (account
 * switch on, account stamp recorded, activity after the later of it and the
 * project stamp, which is only set when the project left `off`). `off` never
 * passes.
 * Account-level `memory_enabled`, consent, idle window and backoff stay with
 * the caller.
 */
export function projectChatSweepCondition() {
  const { activityAt } = schema.chats
  const memoryStatus = ownMemoryState('memoryStatus')
  const memoryAutoUpdate = ownMemoryState('memoryAutoUpdate')
  const memoryAutoUpdateEnabledAt = ownMemoryState(
    'memoryAutoUpdateEnabledAt',
  )
  const {
    memoryExtractionEnabled,
    memoryExtractionEnabledAt,
  } = schema.userSettings
  const isAccountExtractionOn = sql`coalesce(${memoryExtractionEnabled}, 0) = 1`
  const accountCutOverOrZero = sql`case when ${isAccountExtractionOn} then coalesce(${memoryExtractionEnabledAt}, 0) else 0 end`

  return and(
    sql`${memoryStatus} <> 'disabled'`,
    or(
      and(
        sql`${memoryAutoUpdate} = 'on'`,
        sql`${memoryAutoUpdateEnabledAt} is not null`,
        sql`${activityAt} > max(${accountCutOverOrZero}, ${memoryAutoUpdateEnabledAt})`,
      ),
      and(
        sql`${memoryAutoUpdate} is null`,
        isAccountExtractionOn,
        isNotNull(memoryExtractionEnabledAt),
        sql`${activityAt} > max(${memoryExtractionEnabledAt}, coalesce(${memoryAutoUpdateEnabledAt}, 0))`,
      ),
    ),
  )
}
