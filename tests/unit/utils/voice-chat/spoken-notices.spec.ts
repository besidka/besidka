import { describe, expect, it } from 'vitest'
import { getSpokenNotice } from '~/utils/voice-chat/spoken-notices'

describe('getSpokenNotice', () => {
  it('speaks the language of the question, or English', () => {
    expect(getSpokenNotice('silent', 'uk')).toContain('Готово')
    expect(getSpokenNotice('silent', 'de')).toContain('Fertig')
    expect(getSpokenNotice('silent', 'ja'))
      .toBe('It is done. The result is on the screen.')
  })
})
