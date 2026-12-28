const FOREIGN_KEY_ERROR_MESSAGE = 'FOREIGN KEY CONSTRAINT FAILED'
const FOREIGN_KEY_ERROR_CODE = 'SQLITE_CONSTRAINT_FOREIGNKEY'

/** A write named a row that another request deleted at the same time. */
export function isForeignKeyViolation(exception: unknown): boolean {
  let current: unknown = exception

  for (let depth = 0; depth < 5 && current; depth++) {
    const message = current instanceof Error
      ? current.message.toUpperCase()
      : ''
    const code = (current as { code?: unknown }).code

    if (
      message.includes(FOREIGN_KEY_ERROR_MESSAGE)
      || code === FOREIGN_KEY_ERROR_CODE
    ) {
      return true
    }

    current = current instanceof Error ? current.cause : undefined
  }

  return false
}
