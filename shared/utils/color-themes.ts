/**
 * The names behind the color themes (docs/color-themes.md). The values are in
 * `app/assets/css/color-themes.css`, which `pnpm run themes` writes from these
 * lists. Every color of Tailwind is here. Red, rose and orange take a darker
 * shade in light mode, because 700 looks like the delete button.
 */
export const COLOR_THEME_ACCENTS = [
  'pink', 'fuchsia', 'purple', 'violet', 'indigo', 'blue', 'sky', 'cyan',
  'teal', 'emerald', 'green', 'lime', 'yellow', 'amber', 'orange',
  'red', 'rose',
  'neutral', 'slate',
] as const

export const COLOR_THEME_NEUTRALS = [
  'stone', 'neutral', 'zinc', 'gray', 'slate', 'mauve', 'olive', 'mist',
  'taupe',
] as const

export type ColorThemeAccent = typeof COLOR_THEME_ACCENTS[number]
export type ColorThemeNeutral = typeof COLOR_THEME_NEUTRALS[number]

/**
 * The accents a person can pick on their own. The two grays are accents only
 * of the ready-made themes Graphite and Slate.
 */
export const OWN_COLOR_ACCENTS = COLOR_THEME_ACCENTS.filter((accent) => {
  return !isListed(COLOR_THEME_NEUTRALS, accent)
})

export function getColorLabel(
  name: ColorThemeAccent | ColorThemeNeutral,
): string {
  return name.charAt(0).toUpperCase() + name.slice(1)
}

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

export const COLOR_THEMES_FEATURE_KEY = 'ui.color-themes'

/** The part of a theme that is saved: a name of a theme can change later. */
export type ColorThemeChoice = Pick<ColorTheme, 'accent' | 'neutral'>

export const DEFAULT_COLOR_THEME_CHOICE: ColorThemeChoice = {
  accent: DEFAULT_COLOR_THEME.accent,
  neutral: DEFAULT_COLOR_THEME.neutral,
}

function isListed<Name extends string>(
  names: readonly Name[],
  value: unknown,
): value is Name {
  return names.includes(value as Name)
}

/** A saved or typed value as a choice, or null when a name is not known. */
export function parseColorThemeChoice(value: unknown): ColorThemeChoice | null {
  const { accent, neutral } = (value ?? {}) as Record<string, unknown>

  return isListed(COLOR_THEME_ACCENTS, accent)
    && isListed(COLOR_THEME_NEUTRALS, neutral)
    ? { accent, neutral }
    : null
}

export function isSameColorTheme(
  first: ColorThemeChoice | null,
  second: ColorThemeChoice | null,
): boolean {
  return first?.accent === second?.accent
    && first?.neutral === second?.neutral
}

/** What a person has chosen, as the features answer tells it. */
export interface PersonColors {
  /** Null for a visitor. */
  colorTheme: ColorThemeChoice | null
  hasOwnColorTheme: boolean
}

export const FORCED_COLOR_MODES = ['light', 'dark'] as const

/** The only mode that a space has. */
export type ForcedColorMode = typeof FORCED_COLOR_MODES[number]

/** What an organization has chosen for its space. */
export interface SpaceColors {
  colorTheme: ColorThemeChoice
  areMemberColorsAllowed: boolean
  /** Null while each person picks light or dark. */
  colorMode: ForcedColorMode | null
}

/**
 * Which theme wins on a page (docs/color-themes.md, section 5.4). The space is
 * null in the personal space and on public pages.
 */
export function resolveColorTheme(
  person: PersonColors,
  space: Omit<SpaceColors, 'colorMode'> | null,
): ColorThemeChoice | null {
  const isOwnShown = !space
    || (space.areMemberColorsAllowed && person.hasOwnColorTheme)

  return isOwnShown ? person.colorTheme : space.colorTheme
}

/** The name of a ready-made theme, or the names of the two colors. */
export function getColorThemeName(choice: ColorThemeChoice): string {
  const theme = COLOR_THEMES.find((theme) => {
    return isSameColorTheme(theme, choice)
  })

  return theme?.name
    ?? `${getColorLabel(choice.accent)}, ${getColorLabel(choice.neutral)}`
}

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
  { id: 'orange', name: 'Orange', accent: 'orange', neutral: 'neutral' },
  { id: 'rose', name: 'Rose', accent: 'rose', neutral: 'taupe' },
  { id: 'graphite', name: 'Graphite', accent: 'neutral', neutral: 'neutral' },
  { id: 'slate', name: 'Slate', accent: 'slate', neutral: 'slate' },
] as const satisfies ColorTheme[]
