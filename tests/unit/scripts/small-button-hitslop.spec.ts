import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BASELINE_PATH,
  countUnsloppedByFile,
  findUnsloppedSmallButtons,
} from '../../../scripts/small-button-hitslop.mjs'

describe('small buttons have a 48x48 touch area', () => {
  it('finds small buttons without hitslop', () => {
    const source = `<template>
  <button class="btn btn-xs">A</button>
  <button class="btn btn-sm hitslop">B</button>
  <UiButton size="sm" text="C" />
  <UiCountdownButton size="xs" class="hitslop" text="D" />
  <UiButton size="sm" class="pointer-coarse:min-h-12" text="E" />
  <button :class="x => 'btn-md'" class="btn btn-md">F</button>
</template>`

    expect(findUnsloppedSmallButtons(source)).toEqual([
      { name: 'button', line: 2 },
      { name: 'UiButton', line: 4 },
    ])
  })

  it('adds no new small button without hitslop', () => {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as Record<
      string,
      number
    >
    const regressions = Object.entries(countUnsloppedByFile())
      .filter(([file, count]) => {
        return count > (baseline[file] ?? 0)
      })
      .map(([file, count]) => {
        return `${file}: ${count} (allowed ${baseline[file] ?? 0})`
      })

    expect(
      regressions,
      'Add `hitslop` to every btn-xs/btn-sm button (docs/ui/touch-targets.md)',
    ).toEqual([])
  })
})
