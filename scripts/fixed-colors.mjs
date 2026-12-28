#!/usr/bin/env node
/**
 * Finds colors in `app/` that would not follow a color theme: a Tailwind
 * palette shade (`bg-pink-100`, `var(--color-stone-600)`), a hex value or a
 * color function with numbers, or a named CSS color. Such values belong only in
 * the theme blocks of main.css and in the generated color-themes.css. Black,
 * white and transparent count as neutral. See docs/color-themes.md.
 *
 * `node scripts/fixed-colors.mjs` lists every color that is not allowed.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const THEME_BLOCK = /@plugin "daisyui\/theme" \{[^}]*\}/g
const COMMENTS = new RegExp([
  '(?<![\\w"\'*])\\/\\*[\\s\\S]*?\\*\\/',
  '<!--[\\s\\S]*?-->',
  '(?<=^\\s*|[;,{}()\\[\\]]\\s*)\\/\\/.*$',
].join('|'), 'gm')
const FAMILIES = [
  'red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald', 'teal',
  'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink',
  'rose', 'slate', 'gray', 'zinc', 'neutral', 'stone', 'mauve', 'olive',
  'mist', 'taupe',
]
/** Without red, green and blue, which code uses for the parts of a color. */
const NAMED_COLORS = [
  'orange', 'yellow', 'purple', 'pink', 'gray', 'grey', 'brown', 'gold',
  'crimson', 'magenta', 'fuchsia', 'violet', 'indigo', 'cyan',
  'teal', 'lime', 'navy', 'maroon', 'olive', 'silver', 'salmon', 'coral',
  'tomato', 'orchid', 'plum', 'hotpink', 'deeppink', 'skyblue', 'turquoise',
]
const FIXED_COLOR = new RegExp([
  `(?<![A-Za-z0-9])(?:${FAMILIES.join('|')})-(?:50|[1-9]00|950)(?!\\d)`,
  '(?<![\\w&/])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\\w-])',
  '\\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\\(\\s*[\\d.][^)]*\\)',
  '\\bcolor\\(\\s*[a-z][\\w-]*\\s+[\\d.][^)]*\\)',
  `(?<=[:,(]\\s*)(?:${NAMED_COLORS.join('|')})(?=\\s*(?:[;,)}]|[\\d.]+%|$))`,
].join('|'), 'gim')
const NEUTRAL_COLOR = new RegExp([
  '^#(?:0{3,4}|0{6}|0{8}|f{3,4}|f{6}|f{8})$',
  '^rgba?\\(\\s*(0|255)[\\s,]+\\1[\\s,]+\\1\\s*(?:[,/][^)]*)?\\)$',
].join('|'), 'i')

export const IGNORED_PATHS = [
  'app/emails/',
  'app/assets/css/color-themes.css',
]

/** Colors that keep their value in every theme, with the reason. */
export const ALLOWED_COLORS = {
  'app/app.config.ts': {
    reason: 'The browser bar reads a hex, equal to the page token',
    colors: ['#fde4f1'],
  },
  'app/components/ChatInput/ModelsTrigger/GatewayModelDetail.vue': {
    reason: 'Model capability chips',
    colors: ['slate-700', 'slate-300', 'violet-700', 'violet-200'],
  },
  'app/components/ChatInput/ModelsTrigger/GatewayModelItem.vue': {
    reason: 'Model capability chips',
    colors: ['slate-700', 'slate-300', 'violet-700', 'violet-200'],
  },
  'app/components/ChatInput/ModelsTrigger/ModelDetail.vue': {
    reason: 'Model capability chips',
    colors: ['slate-700', 'slate-300', 'violet-700', 'violet-200'],
  },
  'app/components/ChatInput/ModelsTrigger/ModelItem.vue': {
    reason: 'Model capability chips',
    colors: ['slate-700', 'slate-300', 'violet-700', 'violet-200'],
  },
  'app/components/Feedback/StarRating.vue': {
    reason: 'Rating stars',
    colors: ['amber-700', 'amber-500'],
  },
  'app/components/Profile/Connectors/Avatar.vue': {
    reason: 'A letter on the fixed colors of a connector',
    colors: ['neutral-900'],
  },
  'app/components/Profile/Security/SectionCard.vue': {
    reason: 'Danger title',
    colors: ['red-800'],
  },
  'app/composables/diagram-export.ts': {
    reason: 'Backdrop of an exported diagram without a theme',
    colors: ['#292524'],
  },
  'app/composables/favicon.ts': {
    reason: 'The color to replace in the tab icon file',
    colors: ['#f8a6d3'],
  },
  'app/utils/code-highlight.ts': {
    reason: 'Code highlighting',
    colors: ['#9198a1', '#bdc4cc'],
  },
  'app/utils/diagram-export-color.ts': {
    reason: 'Probe values, never shown',
    colors: ['rgb(1, 2, 3)', 'rgb(250, 251, 252)'],
  },
}

export function findFixedColors(source) {
  const code = source.replace(THEME_BLOCK, '').replace(COMMENTS, '')

  return [...code.matchAll(FIXED_COLOR)]
    .map(match => match[0].toLowerCase())
    .filter(color => !NEUTRAL_COLOR.test(color))
}

function listFiles(directory) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.(vue|ts|css)$/.test(entry.name))
    .map((entry) => {
      return relative(ROOT, join(entry.parentPath, entry.name))
        .split(sep)
        .join('/')
    })
    .filter((file) => {
      return !IGNORED_PATHS.some(ignored => file.startsWith(ignored))
    })
    .sort()
}

export function collectFixedColors() {
  const colors = {}

  for (const file of listFiles(join(ROOT, 'app'))) {
    const found = findFixedColors(readFileSync(join(ROOT, file), 'utf8'))

    if (found.length) {
      colors[file] = [...new Set(found)]
    }
  }

  return colors
}

export function findDisallowedColors(collected = collectFixedColors()) {
  return Object.entries(collected).flatMap(([file, colors]) => {
    const allowed = ALLOWED_COLORS[file]?.colors ?? []

    return colors
      .filter(color => !allowed.includes(color))
      .map(color => `${file}: ${color}`)
  })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const line of findDisallowedColors()) {
    process.stdout.write(`${line}\n`)
  }
}
