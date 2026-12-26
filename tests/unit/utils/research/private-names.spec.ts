import { describe, expect, it } from 'vitest'
import { checkPrivateNames } from '~~/server/utils/research/private-names'

const REQUEST = 'What are the usual payment terms for this?'

function check(
  text: string,
  privateNames: string[],
  chatContext: string,
  request = REQUEST,
) {
  return checkPrivateNames({ text, privateNames, chatContext, request })
}

describe('checkPrivateNames', () => {
  const roof = 'Assistant: Acme Dachy Sp. z o.o., solar roof, contact Jan '
    + 'Nowak. Nowak waits for the terms.'

  const roofNames = ['Acme Dachy Sp. z o.o.', 'Jan Nowak']

  it.each([
    ['Terms for a solar roof with Acme Dachy', 'Terms for a solar roof with'],
    ['Terms for a roof of ACME', 'Terms for a roof of'],
    ['What Nowak pays for a roof', 'What pays for a roof'],
    ['Terms of Acme Dachy Sp. z o.o. for a roof', 'Terms of . for a roof'],
  ])('takes the name out of %j', (text, cleaned) => {
    expect(check(text, roofNames, roof)).toEqual({
      names: [text.includes('Nowak') ? roofNames[1] : roofNames[0]], cleaned,
    })
  })

  it('finds nothing in a sentence without names', () => {
    const text = 'Usual payment terms for a solar roof contract'

    expect(check(text, roofNames, roof)).toEqual({ names: [], cleaned: text })
  })

  it('ignores names without a letter', () => {
    expect(check('A solar roof', ['', '.'], roof))
      .toEqual({ names: [], cleaned: 'A solar roof' })
  })

  it('finds a short name only as a whole', () => {
    const chat = 'User: Li Na asks about batteries'

    expect(check('Li and Na in batteries', ['Li Na'], chat).names).toEqual([])
    expect(check('Batteries for Li Na', ['Li Na'], chat))
      .toEqual({ names: ['Li Na'], cleaned: 'Batteries for' })
  })

  it('keeps a name that the request holds', () => {
    expect(check(
      'How Acme Dachy pays', roofNames, roof, 'How does Acme Dachy pay?',
    ).names).toEqual([])
  })

  describe('a name of ordinary words', () => {
    const chat = 'Assistant: Heat Pump Service AB wants a yearly heat pump '
      + 'service contract for 40 homes.'

    const names = ['Heat Pump Service AB']

    it.each([
      'Payment terms for heat pump service contracts',
      'Heat pump service contracts',
    ])('leaves the subject in %j', (text) => {
      expect(check(text, names, chat)).toEqual({ names: [], cleaned: text })
    })

    it('takes out only the whole name', () => {
      expect(check(
        'A heat pump contract with Heat Pump Service AB', names, chat,
      )).toEqual({ names, cleaned: 'A heat pump contract with' })
    })

    it('asks again but removes nothing when it can be the subject', () => {
      const text = 'Terms for Heat Pump Service contracts'

      expect(check(text, names, chat)).toEqual({ names, cleaned: text })
    })

    it('keeps another form of an ordinary word', () => {
      const text = 'Terms for solar roofs'

      expect(check(
        text,
        ['Sunrise Solar Roofs GmbH'],
        'Assistant: Sunrise Solar Roofs GmbH, a solar roof',
      )).toEqual({ names: ['Sunrise Solar Roofs GmbH'], cleaned: text })
    })
  })

  describe('a German chat, where every noun has a capital letter', () => {
    const chat = 'Assistant: Die Wärmepumpen Müller GmbH ist ein Kunde und '
      + 'will eine Wartung der Wärmepumpe. Wir warten auf die Antwort.'

    const names = ['Wärmepumpen Müller GmbH']

    it('keeps the noun', () => {
      expect(check('Zahlung für Wärmepumpen', names, chat).cleaned)
        .toBe('Zahlung für Wärmepumpen')
    })

    it('takes out the name', () => {
      expect(check('Zahlung von Müller für die Wärmepumpe', names, chat))
        .toEqual({ names, cleaned: 'Zahlung von für die Wärmepumpe' })
    })
  })
})
