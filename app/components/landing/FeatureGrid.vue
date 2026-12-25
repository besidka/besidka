<template>
  <div
    class="grid grid-cols-1"
    :class="[
      {
        'sm:grid-cols-2': columns === 2,
        'sm:grid-cols-3': columns === 3,
        'sm:grid-cols-2 lg:grid-cols-4': columns === 4,
      },
      containerClasses[layout],
    ]"
  >
    <div
      v-for="(feature, index) in features"
      :key="index"
      class="sm:flex sm:flex-col sm:gap-2 sm:p-5 sm:rounded-2xl
        sm:bg-base-100/50 sm:dark:bg-base-content/5"
      :class="itemClasses[layout]"
      data-testid="feature-item"
    >
      <details
        v-if="layout === 'rows'"
        name="features"
        class="group peer sm:hidden"
      >
        <summary
          class="flex items-center justify-between gap-4 px-4 py-3
            cursor-pointer list-none text-base font-medium
            text-base-content select-none rounded-2xl
            focus-visible:outline-2 focus-visible:outline-primary
            focus-visible:outline-offset-2"
        >
          <span class="flex items-center gap-3">
            <Icon
              :name="feature.icon"
              class="size-5 shrink-0 text-accent"
              aria-hidden="true"
            />
            <h3>{{ feature.title }}</h3>
          </span>
          <Icon
            name="lucide:chevron-down"
            class="w-4 h-4 shrink-0 text-base-content/40
              transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
      </details>
      <div
        class="size-9 rounded-xl bg-base-200 grid place-items-center
          text-accent"
        :class="{
          'max-sm:hidden': layout === 'rows',
          'max-sm:row-span-2': layout === 'steps',
        }"
      >
        <Icon
          :name="feature.icon"
          class="size-5"
          aria-hidden="true"
        />
      </div>
      <h3
        class="text-base font-semibold text-base-content leading-snug"
        :class="{
          'max-sm:hidden': layout === 'rows',
          'max-sm:pt-1.5': layout === 'steps',
        }"
      >
        {{ feature.title }}
      </h3>
      <p
        class="text-sm text-base-content/70 leading-relaxed"
        :class="bodyClasses[layout]"
      >
        {{ feature.body }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
export type FeatureGridLayout = 'cards' | 'steps' | 'rows'

/**
 * `layout` changes phones only, from `sm` every layout is the same grid of
 * tiles. `cards` are full-width tiles, `steps` one tile with a line from icon
 * to icon, `rows` look and work like the FAQ. In `rows` the text stays outside
 * of `<details>`, so the page holds it once and the wide grid always shows it.
 */
withDefaults(defineProps<{
  features: { icon: string, title: string, body: string }[]
  columns?: 2 | 3 | 4
  layout?: FeatureGridLayout
}>(), {
  columns: 3,
  layout: 'cards',
})

const containerClasses: Record<FeatureGridLayout, string> = {
  cards: 'gap-3',
  steps: `sm:gap-3 max-sm:p-4 max-sm:rounded-2xl max-sm:bg-base-100/50
    max-sm:dark:bg-base-content/5`,
  rows: 'gap-2 sm:gap-3',
}

const itemClasses: Record<FeatureGridLayout, string> = {
  cards: `max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:items-center
    max-sm:gap-x-3 max-sm:gap-y-2.5 max-sm:p-4 max-sm:rounded-2xl
    max-sm:bg-base-100/50 max-sm:dark:bg-base-content/5`,
  steps: `max-sm:relative max-sm:grid max-sm:grid-cols-[auto_1fr]
    max-sm:gap-x-3 max-sm:gap-y-1 max-sm:not-last:pb-5
    max-sm:not-last:before:absolute max-sm:not-last:before:left-4.25
    max-sm:not-last:before:top-10.5 max-sm:not-last:before:bottom-1.5
    max-sm:not-last:before:w-0.5 max-sm:not-last:before:rounded-full
    max-sm:not-last:before:bg-accent/25`,
  rows: `max-sm:rounded-2xl max-sm:bg-base-100/50 max-sm:transition-colors
    max-sm:has-[details[open]]:bg-base-100/70`,
}

const bodyClasses: Record<FeatureGridLayout, string> = {
  cards: 'max-sm:col-span-2',
  steps: '',
  rows: `max-sm:hidden max-sm:peer-open:block max-sm:px-4 max-sm:pb-4
    max-sm:pt-1 max-sm:leading-7 max-sm:text-base-content/80!`,
}
</script>
