/**
 * The names behind the color themes (docs/color-themes.md). The values are in
 * `app/assets/css/color-themes.css`, which `pnpm run themes` writes from these
 * lists. Red and rose are missing on purpose: they look like the delete button.
 */
export const COLOR_THEME_ACCENTS = [
  'pink', 'fuchsia', 'purple', 'violet', 'indigo', 'blue', 'sky', 'cyan',
  'teal', 'emerald', 'green', 'lime', 'yellow', 'amber', 'orange',
  'neutral', 'slate',
] as const

export const COLOR_THEME_NEUTRALS = [
  'stone', 'neutral', 'zinc', 'gray', 'slate', 'mauve', 'olive', 'mist',
  'taupe',
] as const

export type ColorThemeAccent = typeof COLOR_THEME_ACCENTS[number]
export type ColorThemeNeutral = typeof COLOR_THEME_NEUTRALS[number]

export interface ColorTheme {
  id: string
  name: string
  accent: ColorThemeAccent
  neutral: ColorThemeNeutral
}

export const DEFAULT_COLOR_THEME = {
  id: 'besidka',
  name: 'Besidka',
  accent: 'pink',
  neutral: 'stone',
} as const satisfies ColorTheme

export const COLOR_THEMES = [
  DEFAULT_COLOR_THEME,
  { id: 'orchid', name: 'Orchid', accent: 'fuchsia', neutral: 'mauve' },
  { id: 'grape', name: 'Grape', accent: 'purple', neutral: 'zinc' },
  { id: 'indigo', name: 'Indigo', accent: 'indigo', neutral: 'slate' },
  { id: 'ocean', name: 'Ocean', accent: 'blue', neutral: 'slate' },
  { id: 'sky', name: 'Sky', accent: 'sky', neutral: 'gray' },
  { id: 'lagoon', name: 'Lagoon', accent: 'cyan', neutral: 'mist' },
  { id: 'forest', name: 'Forest', accent: 'emerald', neutral: 'zinc' },
  { id: 'meadow', name: 'Meadow', accent: 'lime', neutral: 'olive' },
  { id: 'honey', name: 'Honey', accent: 'amber', neutral: 'stone' },
  { id: 'graphite', name: 'Graphite', accent: 'neutral', neutral: 'neutral' },
  { id: 'slate', name: 'Slate', accent: 'slate', neutral: 'slate' },
] as const satisfies ColorTheme[]
