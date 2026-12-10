<template>
  <section
    class="grid min-w-0 gap-1"
    :aria-labelledby="headingId"
    :data-testid="testId"
  >
    <h4
      :id="headingId"
      class="px-1"
    >
      <button
        type="button"
        class="chat-context-section-toggle"
        :aria-expanded="isOpen"
        :aria-controls="bodyId"
        :data-testid="`${testId}-toggle`"
        @click="toggleSection(sectionId)"
      >
        <Icon
          name="lucide:chevron-right"
          size="14"
          class="
            shrink-0 transition-transform duration-150
            motion-reduce:transition-none
          "
          :class="{ 'rotate-90': isOpen }"
          aria-hidden="true"
        />
        {{ label }}
        <span class="font-normal normal-case tracking-normal">
          {{ count }}
        </span>
      </button>
    </h4>
    <div
      v-show="isOpen"
      :id="bodyId"
      class="chat-context-section-body"
      :data-testid="`${testId}-body`"
    >
      <slot name="before" />
      <ul
        ref="list"
        class="chat-context-section-list"
        role="list"
        :tabindex="isListScrollable ? 0 : undefined"
        :aria-label="label"
        :data-testid="`${testId}-list`"
      >
        <slot />
      </ul>
      <slot name="after" />
    </div>
  </section>
</template>

<script setup lang="ts">
import type {
  ChatContextSectionId,
} from '~/composables/chat-context-sections'

const props = defineProps<{
  sectionId: ChatContextSectionId
  label: string
  count: number
  testId: string
}>()

const idPrefix = useId()
const headingId = `${idPrefix}-heading`
const bodyId = `${idPrefix}-body`
const { isSectionOpen, toggleSection } = useChatContextSections()

const list = useTemplateRef<HTMLUListElement>('list')
const isListScrollable = shallowRef<boolean>(false)

const isOpen = computed<boolean>(() => {
  return isSectionOpen(props.sectionId)
})

useResizeObserver(list, () => {
  const element = list.value

  isListScrollable.value = !!element
    && element.scrollHeight > element.clientHeight
})
</script>

<style scoped>
@reference "~/assets/css/main.css";

.chat-context-section-toggle {
  @apply flex min-h-11 w-full items-center gap-1.5 rounded-box px-2 py-1
    text-left text-xs font-semibold uppercase tracking-wide
    text-base-content/60 cursor-pointer transition-colors duration-150
    hover:bg-base-200 focus-visible:outline-2 focus-visible:-outline-offset-2
    focus-visible:outline-accent sm:min-h-8;
}

.chat-context-section-body {
  @apply flex max-h-[max(50dvh,12rem)] min-w-0 flex-col gap-1
    md:max-h-[max(33dvh,12rem)];
}

.chat-context-section-list {
  @apply scroll-list grid min-h-0 min-w-0 flex-1
    grid-cols-[minmax(0,1fr)] content-start gap-0.5 rounded-box
    focus-visible:outline-2 focus-visible:-outline-offset-2
    focus-visible:outline-accent;
}
</style>
