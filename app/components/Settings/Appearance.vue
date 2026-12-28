<template>
  <div class="grid gap-5">
    <fieldset class="grid gap-2">
      <legend
        id="color-mode-title"
        class="font-bold"
      >
        Light or dark
      </legend>
      <p
        id="color-mode-description"
        class="text-sm text-base-content/70"
      >
        System follows your device. This applies to this browser only.
      </p>
      <div
        v-if="!isReady"
        class="skeleton skeleton--default h-11.5 w-full rounded-box pointer-coarse:h-14"
        data-testid="appearance-mode-skeleton"
      />
      <div
        v-else
        role="radiogroup"
        aria-labelledby="color-mode-title"
        aria-describedby="color-mode-description"
        class="tabs tabs-box tabs-sm w-full"
        data-testid="appearance-mode"
      >
        <label
          v-for="option in MODE_OPTIONS"
          :key="option.value"
          class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
        >
          <input
            type="radio"
            name="color-mode"
            :aria-label="option.label"
            :value="option.value"
            :checked="currentPreference === option.value"
            :data-testid="`appearance-mode-${option.value}`"
            @change="setPreference(option.value)"
          >
          <Icon
            :name="option.icon"
            size="14"
            class="shrink-0"
            aria-hidden="true"
          />
          <span>{{ option.label }}</span>
        </label>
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
  </div>
</template>

<script setup lang="ts">
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type { ThemePreference } from '~/types/favicon.d'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
} from '#shared/utils/color-themes'

interface ModeOption {
  value: ThemePreference
  label: string
  icon: string
}

defineProps<{
  /** False until the browser has told which mode is on. */
  isReady: boolean
}>()

const MODE_OPTIONS: ModeOption[] = [
  { value: 'light', label: 'Light', icon: 'lucide:sun' },
  { value: 'dark', label: 'Dark', icon: 'lucide:moon' },
  { value: 'system', label: 'System', icon: 'lucide:sun-moon' },
]

const { currentPreference, setPreference } = useThemeToggle()
const { colorTheme, ownColorTheme, setColorTheme } = useColorTheme()
const pageSpace = usePageSpace()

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
