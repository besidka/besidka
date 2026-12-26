import { describe, expect, it } from 'vitest'
import {
  asksForRussian,
  isCyrillicButNotUkrainian,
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
    'Чи це правда? Відповідай українською мовою',
    'Чи це правда? Напиши українською',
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
    'Чи це правда? Звіт рос. мовою',
    'Чи це правда? Напиши по-руськи',
    'Чи це правда? Звіт на руском',
    'Чи це правда? Report in RU',
    'Чи це правда? Напиши звіт болгарською мовою',
    'Чи це правда? Звіт білоруською',
    'Чи це правда? Напиши німецькою',
    'Що це означає мовою оригіналу?',
    'Что значит «Чи це правда?» на русском',
    `Чи це правда? ${'слово '.repeat(20)}`,
  ])('does not claim %j', (text) => {
    expect(isUkrainianRequest(text)).toBe(false)
  })
})

describe('isRussianText', () => {
  it.each([
    ['Какой период вас интересует? Это важно.', true],
    ['Проверка: что значит «Чи це правда?», и откуда это выражение', true],
    ['Який період вас цікавить?', false],
    ['Що означає «Это мы», і звідки цей вислів у мові', false],
    ['Which period?', false],
    ['Overview of the насос market', false],
    ['Преглед на пазара', false],
  ])('reads %j', (text, expected) => {
    expect(isRussianText(text)).toBe(expected)
  })
})

describe('isCyrillicButNotUkrainian', () => {
  it.each([
    ['Какой период вас интересует?', true],
    ['Какой период? BMW', true],
    ['Який період вас цікавить?', false],
    ['Overview of the насос market', false],
    ['', false],
  ])('reads %j', (text, expected) => {
    expect(isCyrillicButNotUkrainian(text)).toBe(expected)
  })
})

describe('asksForRussian', () => {
  it.each([
    ['Перевір. «Long text» Звіт напиши російською', true],
    ['Report language -> in Russian', true],
    ['Перевір. «Russian exports grew»', false],
    ['Перевір факти про російський ринок', false],
    ['Costs in rural areas', false],
  ])('reads %j', (text, expected) => {
    expect(asksForRussian(text)).toBe(expected)
  })
})
