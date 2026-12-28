/**
 * Color math for the theme generator. A color is an OKLCH triple
 * `[lightness, chroma, hue]` or an sRGB triple of values from 0 to 1.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

export const WHITE = [1, 1, 1]

/** Every Tailwind palette shade: `sky-700` to its OKLCH triple and CSS. */
export function readTailwindPalette() {
  const css = readFileSync(require.resolve('tailwindcss/theme.css'), 'utf8')
  const shade
    = /--color-([a-z]+-\d+):\s*(oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\))/g
  const palette = new Map()

  for (const match of css.matchAll(shade)) {
    const [, name, value, lightness, chroma, hue] = match

    palette.set(name, {
      css: value,
      oklch: [
        Number(lightness) / 100,
        Number(chroma),
        hue === 'none' ? 0 : Number(hue),
      ],
    })
  }

  return palette
}

function encodeChannel(value) {
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * value ** (1 / 2.4) - 0.055
}

function decodeChannel(value) {
  return value <= 0.04045
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4
}

function clamp(value) {
  return Math.min(1, Math.max(0, value))
}

export function oklchToOklab([lightness, chroma, hue]) {
  const angle = hue * Math.PI / 180

  return [lightness, chroma * Math.cos(angle), chroma * Math.sin(angle)]
}

export function oklabToRgb([lightness, a, b]) {
  const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3

  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ].map(channel => encodeChannel(clamp(channel)))
}

export function rgbToOklab(rgb) {
  const [red, green, blue] = rgb.map(decodeChannel)
  const long = Math.cbrt(
    0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue,
  )
  const medium = Math.cbrt(
    0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue,
  )
  const short = Math.cbrt(
    0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue,
  )

  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
  ]
}

export function oklchToRgb(color) {
  return oklabToRgb(oklchToOklab(color))
}

export function rgbToHex(rgb) {
  const digits = rgb.map((channel) => {
    return Math.round(channel * 255).toString(16).padStart(2, '0')
  })

  return `#${digits.join('')}`
}

export function hexToRgb(hex) {
  return [1, 3, 5].map((offset) => {
    return Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
  })
}

/** What `color-mix(in oklab, first 50%, second)` paints. */
export function mixInOklab(first, second) {
  const other = oklchToOklab(second)

  return oklabToRgb(oklchToOklab(first).map((channel, index) => {
    return (channel + other[index]) / 2
  }))
}

export function compositeOver(front, alpha, back) {
  return front.map((channel, index) => {
    return channel * alpha + back[index] * (1 - alpha)
  })
}

export function contrast(first, second) {
  const [lighter, darker] = [first, second]
    .map((rgb) => {
      const [red, green, blue] = rgb.map(decodeChannel)

      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    })
    .sort((a, b) => b - a)

  return (lighter + 0.05) / (darker + 0.05)
}

/** Machado et al. 2009, full severity. */
const COLOR_BLINDNESS = {
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
}

function simulate(rgb, matrix) {
  const linear = rgb.map(decodeChannel)

  return matrix.map((row) => {
    const channel = row.reduce((sum, weight, index) => {
      return sum + weight * linear[index]
    }, 0)

    return encodeChannel(clamp(channel))
  })
}

function euclidean(first, second) {
  return Math.hypot(...first.map((channel, index) => {
    return channel - second[index]
  })) * 100
}

/** What a person with full color vision and with each deficiency sees. */
export function perceive(rgb) {
  return {
    normal: rgbToOklab(rgb),
    colorBlind: Object.values(COLOR_BLINDNESS).map((matrix) => {
      return rgbToOklab(simulate(rgb, matrix))
    }),
  }
}

/** OKLab distance times 100: about 2 is the smallest visible difference. */
export function measureDistance(first, second) {
  return {
    normal: euclidean(first.normal, second.normal),
    colorBlind: Math.min(...first.colorBlind.map((lab, index) => {
      return euclidean(lab, second.colorBlind[index])
    })),
  }
}
