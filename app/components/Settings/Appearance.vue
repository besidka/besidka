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
        role="radiogroup"
        aria-labelledby="color-theme-title"
        aria-describedby="color-theme-description"
        class="grid grid-cols-2 gap-2 sm:grid-cols-3"
        data-testid="appearance-themes"
      >
        <template v-if="!isReady">
          <span
            v-for="theme in COLOR_THEMES"
            :key="theme.id"
            class="skeleton skeleton--default h-12 rounded-box"
          />
        </template>
        <template v-else>
          <label
            v-for="theme in COLOR_THEMES"
            :key="theme.id"
            class="
              flex h-12 cursor-pointer items-center gap-2 rounded-box border
              px-2 transition-colors
              has-focus-visible:outline-2 has-focus-visible:outline-offset-2
              has-focus-visible:outline-accent
            "
            :class="isSelected(theme)
              ? 'border-accent bg-accent/10'
              : 'border-base-content/15 hover:bg-base-100/30'"
          >
            <input
              type="radio"
              name="color-theme"
              class="sr-only"
              :value="theme.id"
              :checked="isSelected(theme)"
              :data-testid="`appearance-theme-${theme.id}`"
              @change="onThemeChange(theme)"
            >
            <span
              class="
                grid size-8 shrink-0 place-items-center rounded-full border
                border-base-content/20 bg-linear-to-tr from-(--color-page-from)
                via-(--color-page-via) to-(--color-page-to)
              "
              :data-theme="colorMode.value"
              :data-accent="theme.accent"
              :data-neutral="theme.neutral"
              aria-hidden="true"
            >
              <span class="size-4 rounded-full bg-accent" />
            </span>
            <span class="min-w-0 grow truncate text-sm">{{ theme.name }}</span>
            <Icon
              v-if="isSelected(theme)"
              name="lucide:check"
              size="16"
              class="shrink-0"
              aria-hidden="true"
              :data-testid="`appearance-theme-${theme.id}-selected`"
            />
          </label>
        </template>
      </div>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import type { ColorTheme } from '#shared/utils/color-themes'
import type { ThemePreference } from '~/types/favicon.d'
import {
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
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

const colorMode = useColorMode()
const { currentPreference, setPreference } = useThemeToggle()
const { colorTheme, setColorTheme } = useColorTheme()

function isSelected(theme: ColorTheme): boolean {
  return isSameColorTheme(theme, colorTheme.value ?? DEFAULT_COLOR_THEME)
}

async function onThemeChange({ accent, neutral }: ColorTheme): Promise<void> {
  requestPersistence()
  await setColorTheme({ accent, neutral })
}
</script>
