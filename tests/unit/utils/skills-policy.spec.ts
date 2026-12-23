import { BUILTIN_COMMAND_NAMES } from '#shared/utils/builtin-commands'
import { describe, expect, it } from 'vitest'
import {
  SKILL_ARGUMENT_HINT_MAX,
  SKILL_EDIT_MAX_FILE_BYTES,
  SKILL_NOTE_MAX,
  SKILL_SAVES_PER_HOUR,
  SKILL_SAVE_MAX_BYTES,
  SKILL_SAVE_MAX_CHANGES,
  SKILL_SAVE_REQUEST_MAX_BYTES,
  SKILL_VIEWER_FILE_MAX_BYTES,
  SKILL_IMPORTS_PER_HOUR,
  SKILL_MAX_FILES,
  SKILL_MAX_FILE_BYTES,
  SKILL_MAX_PATH_DEPTH,
  SKILL_MAX_PATH_LENGTH,
  SKILL_MAX_RATIO,
  SKILL_MAX_SKILL_MD_BYTES,
  SKILL_MAX_TOTAL_BYTES,
  SKILL_MAX_UPLOAD_BYTES,
  SKILL_STAGE_TTL,
  SKILLS_PER_USER,
  SKILL_INVOCATIONS_PER_MESSAGE,
  SKILL_RESERVED_SLASH_NAMES,
  SKILL_VERSIONS_KEPT,
  isReservedSkillSlashName,
  getSkillCommandProblem,
  isSkillNameValid,
  needsSkillUpdateLicenseTick,
  normalizeSkillCommand,
  validateSkillSlashName,
} from '#shared/utils/skills-policy'

describe('skills policy constants', () => {
  it('keeps the values the plan fixes', () => {
    expect(SKILL_VERSIONS_KEPT).toBe(20)
    expect(SKILL_ARGUMENT_HINT_MAX).toBe(100)
    expect(SKILL_INVOCATIONS_PER_MESSAGE).toBe(1)
  })

  it('has no byte cap per account, since skills use the shared storage allowance', async () => {
    const policy = await import('#shared/utils/skills-policy')

    expect(Object.keys(policy)).not.toContain('SKILLS_MAX_USER_BYTES')
  })

  it('keeps the import limits of the design', () => {
    expect(SKILL_MAX_FILES).toBe(200)
    expect(SKILL_MAX_TOTAL_BYTES).toBe(5 * 1024 * 1024)
    expect(SKILL_MAX_FILE_BYTES).toBe(1024 * 1024)
    expect(SKILL_MAX_SKILL_MD_BYTES).toBe(256 * 1024)
    expect(SKILL_MAX_UPLOAD_BYTES).toBe(5 * 1024 * 1024)
    expect(SKILL_MAX_RATIO).toBe(100)
    expect(SKILL_MAX_PATH_LENGTH).toBe(200)
    expect(SKILL_MAX_PATH_DEPTH).toBe(6)
    expect(SKILLS_PER_USER).toBe(50)
    expect(SKILL_IMPORTS_PER_HOUR).toBe(10)
    expect(SKILL_STAGE_TTL).toBe(3600)
  })

  it('keeps the save limits of the design', () => {
    expect(SKILL_SAVES_PER_HOUR).toBe(120)
    expect(SKILL_SAVE_MAX_CHANGES).toBe(50)
    expect(SKILL_SAVE_MAX_BYTES).toBe(2 * 1024 * 1024)
    expect(SKILL_EDIT_MAX_FILE_BYTES).toBe(256 * 1024)
    expect(SKILL_VIEWER_FILE_MAX_BYTES).toBe(1024 * 1024)
    expect(SKILL_NOTE_MAX).toBe(200)
    expect(SKILL_SAVE_REQUEST_MAX_BYTES).toBeGreaterThan(SKILL_SAVE_MAX_BYTES)
  })

  it('reserves the planned names and every built-in command', () => {
    expect([...SKILL_RESERVED_SLASH_NAMES].sort()).toEqual([
      'cost',
      'debug',
      'help',
      'image',
      'memory',
      'model',
      'new',
      'project',
      'search',
      'stats',
      'usage',
    ])
  })

  it('takes the built-in names from the built-in command registry', () => {
    for (const name of BUILTIN_COMMAND_NAMES) {
      expect(SKILL_RESERVED_SLASH_NAMES).toContain(name)
    }
  })
})

describe('isSkillNameValid', () => {
  it.each(['a', 'review-pr', 'x1-y2-z3', 'a'.repeat(64)])(
    'accepts %s',
    (name) => {
      expect(isSkillNameValid(name)).toBe(true)
    },
  )

  it.each([
    '',
    '-a',
    'a-',
    'a--b',
    'A',
    'a_b',
    'a b',
    'a/b',
    '../a',
    'a'.repeat(65),
  ])('rejects %j', (name) => {
    expect(isSkillNameValid(name)).toBe(false)
  })
})

describe('isReservedSkillSlashName', () => {
  it.each(SKILL_RESERVED_SLASH_NAMES)('flags %s', (name) => {
    expect(isReservedSkillSlashName(name)).toBe(true)
  })

  it('ignores case and surrounding spaces', () => {
    expect(isReservedSkillSlashName(' Memory ')).toBe(true)
  })

  it('does not flag a name that only contains a reserved one', () => {
    expect(isReservedSkillSlashName('memory-notes')).toBe(false)
    expect(isReservedSkillSlashName('new-feature')).toBe(false)
  })
})

describe('validateSkillSlashName', () => {
  it('accepts a free name', () => {
    expect(validateSkillSlashName('review-pr')).toEqual({ valid: true })
  })

  it('refuses a reserved name with the Besidka message', () => {
    expect(validateSkillSlashName('memory')).toEqual({
      valid: false,
      reason: 'reserved',
      message: '/memory is reserved by Besidka',
    })
  })

  it('refuses a name that is not a valid skill name', () => {
    expect(validateSkillSlashName('Not Valid')).toEqual(
      expect.objectContaining({ valid: false, reason: 'invalid-name' }),
    )
  })
})

describe('normalizeSkillCommand', () => {
  it('trims and drops one leading slash', () => {
    expect(normalizeSkillCommand('review-pr')).toBe('review-pr')
    expect(normalizeSkillCommand('  /review-pr  ')).toBe('review-pr')
  })

  it('drops only one leading slash', () => {
    expect(normalizeSkillCommand('//review-pr')).toBe('/review-pr')
  })

  it('lowercases, so every write path compares one form', () => {
    expect(normalizeSkillCommand('/Foo')).toBe('foo')
    expect(normalizeSkillCommand('  /Review-PR ')).toBe('review-pr')
  })

  it.each(['', '   ', '/', ' / ', null, undefined])(
    'turns %j into no command',
    (value) => {
      expect(normalizeSkillCommand(value)).toBeNull()
    },
  )
})

describe('getSkillCommandProblem', () => {
  it('is empty for no command and for a valid one', () => {
    expect(getSkillCommandProblem('')).toBe('')
    expect(getSkillCommandProblem(null)).toBe('')
    expect(getSkillCommandProblem('/')).toBe('')
    expect(getSkillCommandProblem('review-pr')).toBe('')
    expect(getSkillCommandProblem('/review-pr')).toBe('')
  })

  it('names a reserved command', () => {
    expect(getSkillCommandProblem('/memory'))
      .toBe('/memory is reserved by Besidka')
  })

  it('explains an invalid pattern', () => {
    const message = 'Use lowercase letters, digits and single hyphens (max 64)'

    expect(getSkillCommandProblem('a--b')).toBe(message)
    expect(getSkillCommandProblem('a b')).toBe(message)
    expect(getSkillCommandProblem('a_b')).toBe(message)
  })

  it('accepts uppercase, which is lowercased', () => {
    expect(getSkillCommandProblem('/Foo')).toBe('')
  })

  it('refuses a built-in command in any case', () => {
    expect(getSkillCommandProblem('/Debug')).toBe('/debug is reserved by Besidka')
    expect(getSkillCommandProblem('cost')).toBe('/cost is reserved by Besidka')
  })

  it('names the skill that already uses the command', () => {
    const used = new Map([['review', 'code-review']])

    expect(getSkillCommandProblem('/Review', used)).toBe(
      'The command /review is already used by the skill code-review',
    )
    expect(getSkillCommandProblem('other', used)).toBe('')
  })
})

describe('needsSkillUpdateLicenseTick', () => {
  function needsTick(
    currentClass: string,
    pendingClass: string,
    pendingOrigin = 'mcp',
  ) {
    return needsSkillUpdateLicenseTick({
      currentClass,
      pendingClass,
      pendingOrigin,
    })
  }

  it('asks when the license is new and not open', () => {
    expect(needsTick('open', 'none')).toBe(true)
    expect(needsTick('open', 'custom')).toBe(true)
    expect(needsTick('none', 'none')).toBe(false)
    expect(needsTick('none', 'open')).toBe(false)
  })

  it('does not ask for the user\'s own skill an app edited', () => {
    expect(needsTick('authored', 'none')).toBe(false)
    expect(needsTick('authored', 'custom')).toBe(true)
    expect(needsTick('authored', 'none', 'import')).toBe(true)
  })
})
