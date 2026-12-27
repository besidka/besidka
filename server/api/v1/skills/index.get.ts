import { defineEventHandler } from 'nuxt/server'
import { toBuiltinSkillSummary } from '#shared/utils/skills/builtin'
import {
  listAvailableBuiltinSkills,
  resolveBuiltinSkillAccess,
} from '~~/server/utils/skills/builtin-access'
import { requireSkillsSession } from '~~/server/utils/skills/versions/route'
import { listUserSkills } from '~~/server/utils/skills/versions/view'

/**
 * The user's skills with the counts the manager's filter rows show: by source
 * group (created, imported, from apps) and by kind (skills, commands). The
 * built-in Google skills come as a separate `builtinSkills` list, only for a
 * user with Google Drive connected and Run code access, so the counts, the
 * filters and the project pins never see them.
 */
export default defineEventHandler(async (event) => {
  const { logger, userId } = await requireSkillsSession(event)
  const db = useDb()
  const result = await listUserSkills(db, userId, useKV())
  const builtinSkills = await listAvailableBuiltinSkills({
    db,
    userId,
    access: await resolveBuiltinSkillAccess(event, null, logger, {
      recordExposure: false,
    }),
  })

  logger.set({
    attributes: {
      skills: {
        list: {
          count: result.skills.length,
          builtin: builtinSkills.length,
        },
      },
    },
  })

  return {
    ...result,
    builtinSkills: builtinSkills.map(toBuiltinSkillSummary),
  }
})
