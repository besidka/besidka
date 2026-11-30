import type { SkillTemplate } from '#shared/utils/skills/templates/types'

export interface BuiltinSkill extends SkillTemplate {
  version: number
}

export interface BuiltinSkillSummary {
  id: string
  name: string
  title: string
  description: string
  command: string | null
  argumentHint: string | null
  version: number
}
