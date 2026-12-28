<template>
  <div
    role="radiogroup"
    class="grid grid-cols-2 gap-2 sm:grid-cols-3"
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
          :name="name"
          class="sr-only"
          :value="theme.id"
          :checked="isSelected(theme)"
          :data-testid="`appearance-theme-${theme.id}`"
          @change="onChange(theme)"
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
</template>

<script setup lang="ts">
import type {
  ColorTheme,
  ColorThemeChoice,
} from '#shared/utils/color-themes'
import { COLOR_THEMES, isSameColorTheme } from '#shared/utils/color-themes'

const props = defineProps<{
  /** Of the radio buttons, so it is different for each picker. */
  name: string
  selected: ColorThemeChoice
  /** False until the browser has told which mode is on. */
  isReady: boolean
}>()

const emit = defineEmits<{
  pick: [choice: ColorThemeChoice]
}>()

const colorMode = useColorMode()

function isSelected(theme: ColorTheme): boolean {
  return isSameColorTheme(theme, props.selected)
}

function onChange({ accent, neutral }: ColorTheme): void {
  emit('pick', { accent, neutral })
}
</script>
