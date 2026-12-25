import { describe, expect, it } from 'vitest'
import {
  isRussianText,
  isUkrainianRequest,
} from '~~/server/utils/research/custom/ukrainian'

describe('isUkrainianRequest', () => {
  it.each([
    'Чи це правда?',
    'Що це?',
    'Перевір факти',
    'Як воно?',
    'Скільки коштує?',
  ])('knows %j', (text) => {
    expect(isUkrainianRequest(text)).toBe(true)
  })

  it.each([
    '',
    'Правда?',
    'Это правда?',
    'Проверь факты',
    'Так ли это на самом деле?',
    'Сколько стоит та модель?',
    'Проверка, будь добр',
    'Is this true?',
    'Чи це правда? Відповідай російською',
    'Что значит «Чи це правда?» на русском',
    `Чи це правда? ${'слово '.repeat(20)}`,
  ])('does not claim %j', (text) => {
    expect(isUkrainianRequest(text)).toBe(false)
  })
})

describe('isRussianText', () => {
  it.each([
    ['Какой период вас интересует?', true],
    ['Проверка: что значит «Чи це правда?», и откуда это выражение', true],
    ['Який період вас цікавить?', false],
    ['Що означає «Это мы», і звідки цей вислів у мові', false],
    ['Which period?', false],
  ])('reads %j', (text, expected) => {
    expect(isRussianText(text)).toBe(expected)
  })
})
