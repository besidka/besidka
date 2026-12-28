/**
 * The eight chart series of an accent (docs/color-themes.md, section 4.3).
 * The first series is the accent. A default color that is too close to the
 * accent, or to a series before it, moves to another Tailwind color, with as
 * few moves as possible.
 */
import { COLOR_THEME_NEUTRALS } from '../../shared/utils/color-themes.ts'
import {
  contrast,
  measureDistance,
  mixInOklab,
  perceive,
} from './colors.mjs'
import { neutralShades, shadeOklch, shadeRgb, toRgb } from './values.mjs'

const FAMILIES = [
  'pink', 'violet', 'cyan', 'orange', 'indigo', 'teal', 'lime', 'yellow',
  'fuchsia', 'blue', 'sky', 'emerald', 'amber', 'purple', 'green', 'red',
]
const SHADES = { light: [700, 800, 600], dark: [300, 400] }
const SERIES_COUNT = 8
const MAX_MOVES = 5
const MAX_BRANCHES = 8

/** Most charts use the first four series, so these are further apart. */
export const MAIN_SERIES_COUNT = 4

/**
 * The smallest distance a theme may have, close to what the Besidka theme
 * reaches: `main` between the first four series, `all` between any two.
 */
export const SERIES_LIMITS = {
  light: {
    main: { normal: 14, colorBlind: 3.4 },
    all: { normal: 8.65, colorBlind: 2.7 },
  },
  dark: {
    main: { normal: 17, colorBlind: 5 },
    all: { normal: 13.5, colorBlind: 1.65 },
  },
}

/** The `--color-chart-*` tokens of main.css with another accent. */
export function defaultSeries(mode, accentShade) {
  if (mode === 'dark') {
    return [
      accentShade, 'sky-400', 'emerald-300', 'amber-300', 'red-400',
      'stone-100', 'violet-400', 'lime-400',
    ].map(shadeRgb)
  }

  return [
    ...[
      accentShade, 'sky-700', 'emerald-700', 'amber-700', 'red-700',
      'stone-950',
    ].map(shadeRgb),
    mixInOklab(shadeOklch(accentShade), shadeOklch('sky-700')),
    mixInOklab(shadeOklch('emerald-700'), shadeOklch('amber-700')),
  ]
}

function pairKind(first, second) {
  return Math.max(first, second) < MAIN_SERIES_COUNT ? 'main' : 'all'
}

function listCandidates(mode) {
  const surfaces = COLOR_THEME_NEUTRALS.map((neutral) => {
    const tokens = toRgb(neutralShades(neutral, mode))

    return {
      card: tokens['--color-base-100'],
      label: tokens['--color-accent-content'],
    }
  })

  return FAMILIES
    .flatMap((family) => {
      return SHADES[mode].map(shade => `${family}-${shade}`)
    })
    .filter((name) => {
      const rgb = shadeRgb(name)

      return surfaces.every(({ label, card }) => {
        return contrast(rgb, label) >= 4.5 && contrast(rgb, card) >= 3
      })
    })
    .map(name => ({ name, seen: perceive(shadeRgb(name)) }))
}

/** The moved series of an accent: index in the chart to palette shade. */
export function solveSeries(accent, mode, accentShade) {
  const defaults = defaultSeries(mode, accentShade).map(perceive)
  const candidates = listCandidates(mode)
  const limits = SERIES_LIMITS[mode]

  const isApart = (index, distances) => {
    return distances.every(({ normal, colorBlind }, otherIndex) => {
      const limit = limits[pairKind(index, otherIndex)]

      return normal >= limit.normal && colorBlind >= limit.colorBlind
    })
  }

  const measureAll = (seen, chosen) => {
    return chosen.map(other => measureDistance(seen, other))
  }

  const rankCandidates = (chosen) => {
    const index = chosen.length

    return candidates
      .filter(({ name }) => {
        return index >= MAIN_SERIES_COUNT || !name.startsWith('red')
      })
      .map((candidate) => {
        return { ...candidate, distances: measureAll(candidate.seen, chosen) }
      })
      .filter(({ distances }) => isApart(index, distances))
      .map((candidate) => {
        const { distances } = candidate
        const nearest = Math.min(...distances.map(({ normal }) => normal))
        const nearestColorBlind = Math.min(
          8,
          ...distances.map(({ colorBlind }) => colorBlind),
        )

        return { ...candidate, score: nearest + 2 * nearestColorBlind }
      })
      .sort((first, second) => second.score - first.score)
      .slice(0, MAX_BRANCHES)
  }

  let best = null

  const search = (chosen, moved) => {
    const moves = Object.keys(moved).length

    if (best && moves >= Object.keys(best).length) {
      return
    }

    if (chosen.length === SERIES_COUNT) {
      best = moved

      return
    }

    const index = chosen.length
    const kept = defaults[index]

    if (isApart(index, measureAll(kept, chosen))) {
      search([...chosen, kept], moved)
    }

    if (moves === MAX_MOVES) {
      return
    }

    for (const { name, seen } of rankCandidates(chosen)) {
      search([...chosen, seen], { ...moved, [index]: name })
    }
  }

  search([defaults[0]], {})

  if (!best) {
    throw new Error(`No distinct ${mode} chart series for ${accent}`)
  }

  return best
}
