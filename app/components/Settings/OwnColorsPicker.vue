<template>
  <div class="grid gap-3">
    <div
      v-for="group in groups"
      :key="group.part"
      class="grid gap-1"
    >
      <span
        :id="`${name}-${group.part}-title`"
        class="text-sm font-medium"
      >
        {{ group.title }}
      </span>
      <div
        role="radiogroup"
        :aria-labelledby="`${name}-${group.part}-title`"
        :aria-describedby="descriptionId"
        class="grid grid-cols-4 gap-1 min-[22.5rem]:grid-cols-5 md:grid-cols-9"
      >
        <template v-if="!isReady">
          <span
            v-for="swatch in group.swatches"
            :key="swatch.value"
            class="skeleton skeleton--default h-16 rounded-box"
          />
        </template>
        <template v-else>
          <label
            v-for="swatch in group.swatches"
            :key="swatch.value"
            class="
              relative grid h-16 min-w-0 cursor-pointer place-items-center
              content-center gap-1 rounded-box border transition-colors
              has-focus-visible:outline-2 has-focus-visible:outline-offset-2
              has-focus-visible:outline-accent
            "
            :class="swatch.isSelected
              ? 'border-accent bg-accent/10'
              : 'border-transparent hover:bg-base-100/30'"
          >
            <input
              type="radio"
              :name="`${name}-${group.part}`"
              class="sr-only"
              :value="swatch.value"
              :checked="swatch.isSelected"
              :data-testid="`${name}-${group.part}-${swatch.value}`"
              @change="emit('pick', swatch.choice)"
            >
            <span
              class="size-7 rounded-full border border-base-content/20"
              :class="group.dotClass"
              :data-theme="colorMode.value"
              :data-accent="swatch.choice.accent"
              :data-neutral="swatch.choice.neutral"
              aria-hidden="true"
            />
            <span class="text-xs">{{ swatch.label }}</span>
            <Icon
              v-if="swatch.isSelected"
              name="lucide:check"
              size="12"
              class="absolute top-1 right-1"
              aria-hidden="true"
              :data-testid="`${name}-${group.part}-${swatch.value}-selected`"
            />
          </label>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { ColorThemeChoice } from '#shared/utils/color-themes'
import {
  COLOR_THEME_NEUTRALS,
  OWN_COLOR_ACCENTS,
  getColorLabel,
} from '#shared/utils/color-themes'

interface Swatch {
  value: string
  label: string
  /** The pick keeps the other color of the pair. */
  choice: ColorThemeChoice
  isSelected: boolean
}

interface SwatchGroup {
  part: 'accent' | 'neutral'
  title: string
  dotClass: string
  swatches: Swatch[]
}

const props = defineProps<{
  /** Of the radio buttons, so it is different for each picker. */
  name: string
  /** The id of the text above the picker. */
  descriptionId: string
  selected: ColorThemeChoice
  /** False until the browser has told which mode is on. */
  isReady: boolean
}>()

const emit = defineEmits<{
  pick: [choice: ColorThemeChoice]
}>()

const colorMode = useColorMode()

const groups = computed<SwatchGroup[]>(() => {
  const { accent, neutral } = props.selected

  return [
    {
      part: 'accent',
      title: 'Color',
      dotClass: 'bg-accent',
      swatches: OWN_COLOR_ACCENTS.map((value) => {
        return {
          value,
          label: getColorLabel(value),
          choice: { accent: value, neutral },
          isSelected: value === accent,
        }
      }),
    },
    {
      part: 'neutral',
      title: 'Gray',
      dotClass: 'bg-(--color-logo-disabled)',
      swatches: COLOR_THEME_NEUTRALS.map((value) => {
        return {
          value,
          label: getColorLabel(value),
          choice: { accent, neutral: value },
          isSelected: value === neutral,
        }
      }),
    },
  ]
})
</script>
