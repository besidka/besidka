---
paths:
  - '**/*.ts'
  - '**/*.vue'
  - '**/*.mts'
  - '**/*.mjs'
---

# Code style

ESLint (`pnpm run format`) fixes most of this. The rules below are the ones it
cannot fix or that people get wrong.

- ESLint with `@stylistic` plugin enforces 2-space indentation, no semicolons, single quotes
- Max line length: 80 characters (imports, URLs, strings exempt)
- When line length limit requires breaking single-line statements, use explicit braces:
  ```typescript
  // Correct - explicit braces when breaking lines
  if (condition) {
    return value
  }

  files.map((file, index) => {
    return file.name
  })

  files.findIndex((file) => {
    return file.storageKey === storageKey
  })

  // Wrong - implicit returns broken across lines
  if (condition)
    return value

  files.map((file, index) =>
    file.name)

  files.findIndex(file =>
    file.storageKey === storageKey)
  ```
- Remove unused variables entirely instead of prefixing with `_`. For function parameters, omit them from the signature:
  ```typescript
  // Correct - omit unused parameter
  export default defineEventHandler(async () => {

  // Wrong - underscore prefix
  export default defineEventHandler(async (_event) => {
  ```
  Use `_` prefix only when the parameter cannot be omitted (e.g., it precedes a used parameter):
  ```typescript
  // Correct - _ prefix needed to reach second parameter
  files.map((_file, index) => index)
  ```
- **Never remove `console.log`, `debugger` statements, or commented-out code without explicit confirmation from the user.** If you think something should be removed, ask first.
- Do not add inline comments within functions unless explicitly requested. For large functions (80+ lines), a JSDoc-style comment above the function is acceptable
- Strictly follow this code style guide; when asked to refactor, apply it across the entire requested scope.
- Use descriptive variable names, avoid abbreviations:
  ```typescript
  // Correct
  files.map((file, index) => ...)

  // Wrong
  files.map((f, i) => ...)
  ```
  When a descriptive name conflicts with an outer scope variable, use a shorter form:
  ```typescript
  const file = getFile()
  files.map((f, index) => f.id === file.id)
  ```
- Be consistent with index naming - prefer `index` over `i` or `idx`. For nested loops, use logical prefixes:
  ```typescript
  rows.forEach((row, rowIndex) => {
    row.columns.forEach((column, columnIndex) => ...)
  })
  ```
- Add types explicitly for reactive variables where not inferred. Primitives should use `shallowRef`:
  ```typescript
  // Correct
  const isOpen = shallowRef<boolean>(false)
  const count = shallowRef<number>(0)
  const name = shallowRef<string>('')

  // Wrong
  const isOpen = ref(false)
  const count = ref(0)
  const name = shallowRef('')
  ```
- For `async` functions, use `try/catch` for error handling instead of `.then().catch()` chaining.
- For `try/catch` use `catch (exception) {}` instead of `catch (e) {}` or `catch (error) {}` for clarity.
- **NEVER use `console.log()` or `console.error()` in server code.** Use evlog instead (see [Logging](#logging) section below).
- Use `throw createError()` from evlog instead of `throw new Error()` for HTTP errors with structured context:
  ```typescript
  import { createError } from 'evlog'

  throw createError({
    message: 'Payment failed',           // User-facing message
    status: 402,                         // HTTP status code
    why: 'Card declined by issuer',      // Technical reason
    fix: 'Try a different card',         // Actionable solution
  })
  ```
- Add an empty line after variable declarations and before return statements:
  ```typescript
  // Correct
  function processData(items: Item[]) {
    const filtered = items.filter(item => item.active)
    const sorted = filtered.sort((a, b) => a.name.localeCompare(b.name))

    doSomething(sorted)

    return sorted
  }

  // Wrong
  function processData(items: Item[]) {
    const filtered = items.filter(item => item.active)
    const sorted = filtered.sort((a, b) => a.name.localeCompare(b.name))
    doSomething(sorted)
    return sorted
  }
  ```
- When returning from a block after a `catch`, add a blank line before
  the `return` for readability:
  ```typescript
  // Correct
  try {
    await cache.get(key)
  } catch (exception) {
    logger.set()

    return null
  }

  // Wrong
  try {
    await cache.get(key)
  } catch (exception) {
    logger.set()
    return null
  }
  ```
- Do not use `void` before calling functions. Call the function directly.
- Use early exit (guard clauses) to avoid deep nesting:
  ```typescript
  // Correct
  function handleSubmit(data: FormData) {
    if (!data.isValid) {
      return
    }

    processData(data)
  }

  // Wrong
  function handleSubmit(data: FormData) {
    if (data.isValid) {
      processData(data)
    }
  }
  ```
