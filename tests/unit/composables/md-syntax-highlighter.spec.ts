import { describe, expect, it } from 'vitest'
import { highlightCode } from '~/composables/md-syntax-highlighter'

describe('highlightCode', () => {
  it('keeps comments readable in the dark theme', async () => {
    const [line] = await highlightCode(
      '// note',
      'typescript',
      CODE_THEME_DARK,
    )

    expect(line?.[0]?.color?.toLowerCase()).toBe('#bdc4cc')
  })
})
