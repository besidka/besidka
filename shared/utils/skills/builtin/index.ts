import { googleDocsBuiltinSkill } from '#shared/utils/skills/builtin/google-docs'
import { googleSheetsBuiltinSkill } from '#shared/utils/skills/builtin/google-sheets'
import { googleSlidesBuiltinSkill } from '#shared/utils/skills/builtin/google-slides'
import type {
  BuiltinSkill,
  BuiltinSkillSummary,
} from '#shared/utils/skills/builtin/types'
import { SKILL_MD_FILE_NAME } from '#shared/utils/skills/path'

export {
  BUILTIN_SKILL_ID_PREFIX,
  BUILTIN_SKILL_SOURCE_KIND,
  isBuiltinSkillId,
} from '#shared/utils/skills/builtin/ids'

export type {
  BuiltinSkill,
  BuiltinSkillSummary,
} from '#shared/utils/skills/builtin/types'

export const BUILTIN_SKILLS: readonly BuiltinSkill[] = [
  googleDocsBuiltinSkill,
  googleSheetsBuiltinSkill,
  googleSlidesBuiltinSkill,
]

export function getBuiltinSkill(skillId: string): BuiltinSkill | null {
  return BUILTIN_SKILLS.find((skill) => {
    return skill.id === skillId
  }) ?? null
}

export function getBuiltinSkillMarkdown(skill: BuiltinSkill): string {
  return skill.files.find((file) => {
    return file.path === SKILL_MD_FILE_NAME
  })?.content ?? ''
}

export function toBuiltinSkillSummary(
  skill: BuiltinSkill,
): BuiltinSkillSummary {
  return {
    id: skill.id,
    name: skill.name,
    title: skill.title,
    description: skill.description,
    command: skill.command,
    argumentHint: skill.argumentHint,
    version: skill.version,
  }
}
