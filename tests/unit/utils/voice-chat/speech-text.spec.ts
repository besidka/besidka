import { describe, expect, it } from 'vitest'
import { createSpeechText } from '~/utils/voice-chat/speech-text'

function speak(markdown: string, chunkSize: number = 7) {
  const speech = createSpeechText()
  const pieces: string[] = []

  for (let start = 0; start < markdown.length; start += chunkSize) {
    pieces.push(...speech.add(markdown.slice(start, start + chunkSize)))
  }

  pieces.push(...speech.finish())

  return { pieces, hasSkippedContent: speech.hasSkippedContent() }
}

describe('createSpeechText', () => {
  it('speaks a sentence before the reply is finished', () => {
    const speech = createSpeechText()

    expect(speech.add('Столиця Австралії')).toEqual([])
    expect(speech.add(' - це Канберра. Там')).toEqual([
      'Столиця Австралії - це Канберра.',
    ])
    expect(speech.finish()).toEqual(['Там.'])
  })

  it('gives the same words for every chunk size', () => {
    const markdown = '# Title\n\nThe **first** thing is [a link]'
      + '(https://example.com/a_b). Use `npm` now, please.\n\n'
      + '- One item\n- Second *item*\n\n1. Step one\n2. Step two\n'
    const expected = 'Title. The first thing is a link. Use npm now, please. '
      + 'One item. Second item. 1. Step one. 2. Step two.'

    for (const chunkSize of [1, 2, 3, 7, 50, 500]) {
      expect(speak(markdown, chunkSize).pieces.join(' '), String(chunkSize))
        .toBe(expected)
    }
  })

  it('leaves code, tables, images and addresses on the screen', () => {
    const { pieces, hasSkippedContent } = speak([
      'Here is the code you asked for:',
      '```ts',
      'const secret = 1. And more.',
      '```',
      '| Name | Price |',
      '|---|---|',
      '| Tea | 3 |',
      '![Alt text](https://example.com/x.png)',
      'See https://example.com/page for more.',
    ].join('\n'))
    const spoken = pieces.join(' ')

    expect(spoken).toBe('Here is the code you asked for: See for more.')
    expect(hasSkippedContent).toBe(true)
  })

  it('does not stop at an initial, a number or a short form', () => {
    expect(speak('Книгу написав М. Коцюбинський у 1911 р. в Чернігові. Так.')
      .pieces).toEqual([
      'Книгу написав М. Коцюбинський у 1911 р. в Чернігові.',
      'Так.',
    ])
    expect(speak('It costs 3.5 dollars e.g. in Kyiv today. Yes.').pieces[0])
      .toBe('It costs 3.5 dollars e.g. in Kyiv today.')
  })

  it('keeps underscores and stars inside words', () => {
    expect(speak('The name is user_settings_id and 2*3*4 is 24.').pieces)
      .toEqual(['The name is user_settings_id and 2*3*4 is 24.'])
  })

  it('cuts a text without sentences at a space', () => {
    const { pieces } = speak('слово '.repeat(400))

    expect(pieces.length).toBeGreaterThan(2)

    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(602)
      expect(piece.startsWith('слово')).toBe(true)
    }
  })

  it('speaks a Chinese answer by sentences and in short pieces', () => {
    const sentence = '堪培拉是澳大利亚的首都，也是一座经过规划的城市。'

    expect(speak(sentence.repeat(3)).pieces[0]).toBe(sentence)

    for (const piece of speak('城市'.repeat(500)).pieces) {
      expect(piece.length).toBeLessThanOrEqual(202)
    }
  })

  it('speaks on after a code block that starts in a list item', () => {
    expect(speak('1. ```js\ncode here\n   ```\nThe rest matters.').pieces)
      .toEqual(['The rest matters.'])
  })

  it('says nothing for an empty reply', () => {
    expect(speak('').pieces).toEqual([])
    expect(speak('```\ncode\n```').pieces).toEqual([])
  })
})
