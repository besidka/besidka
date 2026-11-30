import { describe, expect, it } from 'vitest'
import { isBuiltinCommandName } from '#shared/utils/builtin-commands'
import { parseSkillMarkdown } from '#shared/utils/skills/frontmatter'
import {
  BUILTIN_SKILLS,
  getBuiltinSkill,
  getBuiltinSkillMarkdown,
  isBuiltinSkillId,
  toBuiltinSkillSummary,
} from '#shared/utils/skills/builtin'
import { SKILL_TEMPLATES } from '#shared/utils/skills/templates'
import {
  isSkillNameValid,
  validateSkillSlashName,
} from '#shared/utils/skills-policy'

const MAX_DESCRIPTION_CHARS = 200
const MIN_BODY_LINES = 80
const MAX_BODY_LINES = 160

describe('built-in skills', () => {
  it('ships google-docs, google-sheets and google-slides', () => {
    expect(BUILTIN_SKILLS.map(skill => skill.name)).toEqual([
      'google-docs',
      'google-sheets',
      'google-slides',
    ])
    expect(BUILTIN_SKILLS.map(skill => skill.id)).toEqual([
      'builtin:google-docs',
      'builtin:google-sheets',
      'builtin:google-slides',
    ])
  })

  it.each(BUILTIN_SKILLS.map(skill => [skill.name, skill] as const))(
    '%s has a valid SKILL.md that matches the registry',
    (_name, skill) => {
      const parsed = parseSkillMarkdown(getBuiltinSkillMarkdown(skill))

      expect(parsed.ok).toBe(true)

      if (!parsed.ok) {
        return
      }

      expect(parsed.frontmatter.name).toBe(skill.name)
      expect(parsed.frontmatter.description).toBe(skill.description)
      expect(isSkillNameValid(skill.name)).toBe(true)
      expect(skill.version).toBeGreaterThanOrEqual(1)
      expect(Number.isInteger(skill.version)).toBe(true)
      expect(skill.modelInvocable).toBe(true)
    },
  )

  it.each(BUILTIN_SKILLS.map(skill => [skill.name, skill] as const))(
    '%s keeps its description to one short sentence that says when',
    (_name, skill) => {
      expect(skill.description.length).toBeLessThanOrEqual(
        MAX_DESCRIPTION_CHARS,
      )
      expect(skill.description.startsWith('Use when')).toBe(true)
      expect(skill.description.match(/[.!?](\s|$)/g)).toHaveLength(1)
      expect(skill.description.endsWith('.')).toBe(true)
    },
  )

  it.each(BUILTIN_SKILLS.map(skill => [skill.name, skill] as const))(
    '%s has a concrete body that agrees with the save tool',
    (_name, skill) => {
      const markdown = getBuiltinSkillMarkdown(skill)
      const lineCount = markdown.split('\n').length

      expect(lineCount).toBeGreaterThanOrEqual(MIN_BODY_LINES)
      expect(lineCount).toBeLessThanOrEqual(MAX_BODY_LINES)
      expect(markdown).toContain('google__drive_save_file')
      expect(markdown).toContain('convert: true')
      expect(markdown).toContain('nextTo')
      expect(markdown).toContain('Files made in this reply')
      expect(markdown).toContain('create_document')
      expect(markdown).not.toMatch(/\$\{/)
      expect(markdown).not.toMatch(/licence|colour|behaviour/i)
    },
  )

  it('tells the sheets skill to keep formulas and avoid internet functions', () => {
    const markdown = getBuiltinSkillMarkdown(getBuiltinSkill(
      'builtin:google-sheets',
    )!)

    expect(markdown).toContain('data_only=True')
    expect(markdown).toContain('Never save `values`')
    expect(markdown).toContain('IMPORTXML')
    expect(markdown).toContain('IMAGE')
  })

  it('gives each skill a free command and never a reserved one', () => {
    const templateNames = new Set(SKILL_TEMPLATES.map((template) => {
      return template.name
    }))

    for (const skill of BUILTIN_SKILLS) {
      expect(skill.command).toBe(skill.name)
      expect(isBuiltinCommandName(skill.command)).toBe(false)
      expect(validateSkillSlashName(skill.command!).valid).toBe(true)
      expect(templateNames.has(skill.name)).toBe(false)
    }
  })

  it('recognizes built-in ids only by the prefix', () => {
    expect(isBuiltinSkillId('builtin:google-sheets')).toBe(true)
    expect(isBuiltinSkillId('abc123')).toBe(false)
    expect(getBuiltinSkill('builtin:unknown')).toBeNull()
    expect(getBuiltinSkill('google-sheets')).toBeNull()
  })

  it('summarizes a skill without its text', () => {
    const summary = toBuiltinSkillSummary(BUILTIN_SKILLS[0]!)

    expect(summary).toEqual({
      id: 'builtin:google-docs',
      name: 'google-docs',
      title: 'Google Docs',
      description: BUILTIN_SKILLS[0]!.description,
      command: 'google-docs',
      argumentHint: BUILTIN_SKILLS[0]!.argumentHint,
      version: 1,
    })
  })
})
