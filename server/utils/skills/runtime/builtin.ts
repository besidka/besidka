import { splitSkillFrontmatter } from '#shared/utils/skills/frontmatter'
import {
  BUILTIN_SKILL_SOURCE_KIND,
  getBuiltinSkill,
  getBuiltinSkillMarkdown,
} from '#shared/utils/skills/builtin'
import type { BuiltinSkill } from '#shared/utils/skills/builtin'
import type {
  LoadedSkillContent,
  RuntimeSkillRow,
} from '~~/server/utils/skills/runtime/load'

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength
}

export function toBuiltinRuntimeRow(skill: BuiltinSkill): RuntimeSkillRow {
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    currentVersion: skill.version,
    sourceKind: BUILTIN_SKILL_SOURCE_KIND,
    enabled: true,
    modelInvocable: skill.modelInvocable,
  }
}

/**
 * A built-in skill read from the repository, shaped like a stored skill. It
 * never touches D1 or R2. Throws for an id that is not a built-in skill, like
 * a stored skill whose SKILL.md is missing.
 */
export function loadBuiltinSkillContent(
  skill: RuntimeSkillRow,
): LoadedSkillContent {
  const builtin = getBuiltinSkill(skill.id)

  if (!builtin) {
    throw new Error('Built-in skill not found')
  }

  const text = getBuiltinSkillMarkdown(builtin)
  const split = splitSkillFrontmatter(text)

  return {
    ...skill,
    body: split.ok ? split.body.replace(/^\n+/, '') : text,
    skillMdText: text,
    files: builtin.files.map((file) => {
      return {
        path: file.path,
        bytes: utf8ByteLength(file.content),
        kind: 'skill-md',
      }
    }),
  }
}

export function readBuiltinSkillFileText(
  skill: RuntimeSkillRow,
  path: string,
): { text: string, bytes: number } | null {
  const file = getBuiltinSkill(skill.id)?.files.find((candidate) => {
    return candidate.path === path
  })

  if (!file) {
    return null
  }

  return { text: file.content, bytes: utf8ByteLength(file.content) }
}
