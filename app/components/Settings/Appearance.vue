<template>
  <div class="grid gap-5">
    <fieldset class="grid gap-2">
      <legend
        id="color-mode-title"
        class="font-bold"
      >
        Light or dark
      </legend>
      <template v-if="canChangeMode">
        <p
          id="color-mode-description"
          class="text-sm text-base-content/70"
        >
          System follows your device. This applies to this browser only.
        </p>
        <SettingsColorModePicker
          name="appearance-mode"
          :options="MODE_OPTIONS"
          :selected="currentPreference"
          :is-ready="isReady"
          aria-labelledby="color-mode-title"
          aria-describedby="color-mode-description"
          @pick="setPreference"
        />
      </template>
      <div
        v-else
        role="status"
        class="mt-2 alert alert-info alert-soft"
        data-testid="appearance-mode-note"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span class="wrap-anywhere">{{ modeNote }}</span>
      </div>
    </fieldset>
    <fieldset class="grid gap-2">
      <legend
        id="color-theme-title"
        class="font-bold"
      >
        Color theme
      </legend>
      <p
        id="color-theme-description"
        class="text-sm text-base-content/70"
      >
        Saved to your account, so it is the same on all your devices.
      </p>
      <div
        v-if="note"
        role="status"
        class="alert alert-info alert-soft"
        :class="{ 'alert-vertical sm:alert-horizontal': canUseSpaceColors }"
        data-testid="appearance-organization-note"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span class="wrap-anywhere">{{ note }}</span>
        <UiButton
          v-if="canUseSpaceColors"
          text="Use the organization's colors"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          data-testid="appearance-use-organization"
          @click="setColorTheme(null)"
        />
      </div>
      <SettingsColorThemePicker
        name="color-theme"
        :selected="selectedTheme"
        :is-ready="isReady"
        aria-labelledby="color-theme-title"
        aria-describedby="color-theme-description"
        data-testid="appearance-themes"
        @pick="onPick"
      />
    </fieldset>
    <fieldset class="grid gap-2">
      <legend class="font-bold">Your own colors</legend>
      <p
        id="own-colors-description"
        class="text-sm text-base-content/70"
      >
        Pick a color and a gray. Besidka picks the shades, so text stays
        readable in light and dark.
      </p>
      <SettingsOwnColorsPicker
        name="own-colors"
        description-id="own-colors-description"
        :selected="selectedTheme"
        :is-ready="isReady"
        data-testid="appearance-own-colors"
        @pick="onPick"
      />
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type { ColorModeOption } from '~/types/color-mode.d'
import type { ThemePreference } from '~/types/favicon.d'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
} from '#shared/utils/color-themes'

defineProps<{
  /** False until the browser has told which mode is on. */
  isReady: boolean
}>()

const MODE_OPTIONS: ColorModeOption<ThemePreference>[] = [
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
  { value: 'system', label: 'System', icon: 'lucide:sun-moon' },
]

const {
  canChangeMode,
  currentPreference,
  setPreference,
} = useThemeToggle()
const { colorTheme, ownColorTheme, setColorTheme } = useColorTheme()
const pageSpace = usePageSpace()

/** Takes the place of the choice where an organization has one mode. */
const modeNote = computed<string>(() => {
  return `${pageSpace.value?.name ?? 'This organization'} is always `
    + `${pageSpace.value?.colorMode ?? 'the same'}. Your own choice comes back `
    + 'in your personal space.'
})

/** What the page shows, or a choice that shows only in the personal space. */
const selectedTheme = computed<ColorThemeChoice>(() => {
  const choice = pageSpace.value?.areMemberColorsAllowed === false
    ? ownColorTheme.value
    : colorTheme.value

  return choice ?? DEFAULT_COLOR_THEME_CHOICE
})

const canUseSpaceColors = computed<boolean>(() => {
  return ownColorTheme.value !== null
    && pageSpace.value?.areMemberColorsAllowed === true
    && !isSameColorTheme(
      pageSpace.value.colorTheme,
      DEFAULT_COLOR_THEME_CHOICE,
    )
})

/** Says whose colors these are while an organization is open. */
const note = computed<string | null>(() => {
  if (!pageSpace.value) {
    return null
  }

  const { name, areMemberColorsAllowed } = pageSpace.value

  if (!areMemberColorsAllowed) {
    return `Everybody sees the colors of ${name} here. The theme you pick `
      + 'shows in your personal space.'
  }

  if (canUseSpaceColors.value) {
    return `You see your own colors instead of the ones of ${name}. If you `
      + 'switch to those, your personal space goes back to the Besidka theme.'
  }

  return isSameColorTheme(
    pageSpace.value.colorTheme,
    DEFAULT_COLOR_THEME_CHOICE,
  )
    ? null
    : `These are the colors of ${name}. Pick a theme to use your own.`
})

async function onPick(choice: ColorThemeChoice): Promise<void> {
  requestPersistence()
  await setColorTheme(choice)
}
</script>
