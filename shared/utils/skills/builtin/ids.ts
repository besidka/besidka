export const BUILTIN_SKILL_ID_PREFIX = 'builtin:'

export const BUILTIN_SKILL_SOURCE_KIND = 'builtin'

export function isBuiltinSkillId(skillId: string): boolean {
  return skillId.startsWith(BUILTIN_SKILL_ID_PREFIX)
}
