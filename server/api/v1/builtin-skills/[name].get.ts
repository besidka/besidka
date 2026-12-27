import { defineEventHandler } from 'nuxt/server'
import { createError } from 'evlog'
import {
  getBuiltinSkillMarkdown,
  toBuiltinSkillSummary,
} from '#shared/utils/skills/builtin'
import {
  listAvailableBuiltinSkills,
  resolveBuiltinSkillAccess,
} from '~~/server/utils/skills/builtin-access'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { requireSkillsSession } from '~~/server/utils/skills/versions/route'

/**
 * One built-in skill with its SKILL.md, read-only, by name. The same 404 for
 * a name that does not exist and for a user who may not see it (no Google
 * Drive connection, no Run code access, or a skill of their own with the
 * same name), so the text never reaches anyone the list hides it from.
 */
export default defineEventHandler(async (event) => {
  const { logger, userId } = await requireSkillsSession(event)
  const name = getDecodedRouterParams(event).name ?? ''
  const available = await listAvailableBuiltinSkills({
    db: useDb(),
    userId,
    access: await resolveBuiltinSkillAccess(event, null, logger, {
      recordExposure: false,
    }),
  })
  const skill = available.find(candidate => candidate.name === name)

  if (!skill) {
    throw createError({
      message: 'Skill not found',
      status: 404,
      why: 'No built-in skill with this name is available to you.',
      fix: 'Connect Google Drive and turn on Run code in Labs.',
    })
  }

  logger.set({ attributes: { skills: { builtinView: skill.id } } })

  return {
    skill: toBuiltinSkillSummary(skill),
    text: getBuiltinSkillMarkdown(skill),
  }
})
