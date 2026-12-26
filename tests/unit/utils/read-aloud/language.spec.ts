import { describe, expect, it } from 'vitest'
import { detectSpeechLanguage } from '~/utils/read-aloud/language'

describe('detectSpeechLanguage', () => {
  it.each([
    ['The answer is in the file that you sent.', 'en'],
    ['\u0426\u0435 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C \u0437 \u0457\u0436\u0430\u043A\u043E\u043C.', 'uk'],
    ['\u042D\u0442\u043E \u043D\u043E\u0432\u044B\u0439 \u043E\u0442\u0432\u0435\u0442.', 'ru'],
    ['Das ist nicht der Weg und auch kein Problem.', 'de'],
    ['\u3053\u308C\u306F\u65E5\u672C\u8A9E\u3067\u3059', 'ja'],
    ['\u4F60\u597D\u4E16\u754C', 'zh'],
    ['\uC548\uB155\uD558\uC138\uC694', 'ko'],
  ])('finds the language of %s', (text, expected) => {
    expect(detectSpeechLanguage(text, ['en-US'])).toBe(expected)
  })

  it('asks the preferred languages when the text does not tell', () => {
    expect(detectSpeechLanguage('Nuxt', ['uk', 'fr-FR'])).toBe('fr')
    expect(detectSpeechLanguage('\u041F\u0440\u043E\u0433\u0440\u0430\u043C\u0430', ['ru-RU'])).toBe('ru')
    expect(detectSpeechLanguage('', [])).toBe('en')
  })
})
