import { describe, expect, it } from 'vitest'
import { isForeignKeyViolation } from '~~/server/utils/foreign-key-violation'

describe('isForeignKeyViolation', () => {
  it('reads the message of D1 in the cause chain', () => {
    expect(isForeignKeyViolation(new Error('Failed query', {
      cause: new Error('D1_ERROR: FOREIGN KEY constraint failed'),
    }))).toBe(true)
  })

  it('reads the code of SQLite', () => {
    expect(isForeignKeyViolation(Object.assign(new Error('Failed'), {
      code: 'SQLITE_CONSTRAINT_FOREIGNKEY',
    }))).toBe(true)
  })

  it('ignores other failures', () => {
    expect(isForeignKeyViolation(
      new Error('UNIQUE constraint failed: chats.slug'),
    )).toBe(false)
    expect(isForeignKeyViolation(null)).toBe(false)
  })
})
