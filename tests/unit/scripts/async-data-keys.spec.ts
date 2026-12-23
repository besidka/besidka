import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const FUNCTION_FIRST_ARGUMENT = new RegExp(
  '\\buse(?:Lazy)?AsyncData(?:<[^(]*>)?\\(\\s*'
  + '(?:async\\s+)?(?:\\([^)]*\\)\\s*=>|\\w+\\s*=>|function\\b)',
  'g',
)

function findFunctionKeys(source: string): number[] {
  return [...source.matchAll(FUNCTION_FIRST_ARGUMENT)].map((match) => {
    return source.slice(0, match.index).split('\n').length
  })
}

/**
 * The Nuxt option `extractAsyncDataHandlers` moves the first function
 * argument of `useAsyncData` into its own chunk. A getter passed as the key
 * is therefore taken for the handler, the key becomes a promise and the
 * component throws NUXT_E3008 in a built app (BES-656). A string or a
 * computed ref as the key is safe.
 */
describe('useAsyncData keys', () => {
  it('finds a function passed as the key', () => {
    const source = [
      'const a = useLazyAsyncData(',
      '  () => `item-${id}`,',
      '  async () => null,',
      ')',
      'const b = useAsyncData(itemKey, async () => null)',
      'const c = useAsyncData(`item-${id}`, () => load())',
      'const d = await useAsyncData(function () { return id }, () => load())',
    ].join('\n')

    expect(findFunctionKeys(source)).toEqual([1, 7])
  })

  it('never passes a function as the first argument in app code', () => {
    const offenders = globSync('app/**/*.{vue,ts}').flatMap((file) => {
      return findFunctionKeys(readFileSync(file, 'utf8')).map((line) => {
        return `${file}:${line}`
      })
    })

    expect(
      offenders,
      'Pass the key as a string or a computed ref, not as a getter',
    ).toEqual([])
  })
})
