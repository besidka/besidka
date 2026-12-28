<template>
  <section
    class="rounded-box border border-base-content/10"
    :aria-labelledby="labelId"
    :data-testid="`organization-models-group-${groupId}`"
  >
    <header class="flex items-center justify-between gap-2 p-2">
      <button
        type="button"
        class="btn btn-ghost btn-sm hitslop min-h-11 min-w-0 justify-start gap-2 px-2 sm:min-h-8"
        :aria-expanded="isListShown"
        :aria-controls="listId"
        :data-testid="`organization-models-group-toggle-${groupId}`"
        @click="isOpen = !isOpen"
      >
        <Icon
          name="lucide:chevron-right"
          size="16"
          class="shrink-0 transition-transform motion-reduce:transition-none"
          :class="{ 'rotate-90': isListShown }"
          aria-hidden="true"
        />
        <span
          :id="labelId"
          class="truncate font-bold"
        >
          {{ label }}
        </span>
        <span
          class="badge badge-soft badge-sm shrink-0"
          :aria-label="`${chosenCount} chosen`"
        >
          {{ chosenCount }}
        </span>
      </button>
      <label
        v-if="canChooseAll && !search"
        class="flex min-h-11 shrink-0 cursor-pointer items-center gap-2 px-2 text-sm pointer-coarse:min-h-12 sm:min-h-8"
      >
        All
        <input
          type="checkbox"
          class="checkbox checkbox-sm"
          :aria-label="`All models of ${label}`"
          :checked="isAllChosen"
          :indeterminate="chosenCount > 0 && !isAllChosen"
          :disabled="disabled"
          :data-testid="`organization-models-group-all-${groupId}`"
          @change="onToggleAll"
        >
      </label>
    </header>
    <p
      v-if="note"
      class="px-4 pb-3 text-xs text-base-content/60"
    >
      {{ note }}
    </p>
    <div
      v-if="isListShown"
      :id="listId"
      class="border-t border-base-content/10"
    >
      <slot name="status">
        <p
          v-if="!shownOptions.length"
          class="p-4 text-sm text-base-content/70"
        >
          No model matches your search.
        </p>
      </slot>
      <ul
        v-if="shownOptions.length"
        class="scroll-list grid max-h-80"
      >
        <li
          v-for="option in shownOptions"
          :key="option.key"
        >
          <label
            class="flex min-h-9 cursor-pointer items-center gap-3 rounded-box px-3 py-1 text-sm transition-colors hover:bg-base-content/5 pointer-coarse:min-h-12"
          >
            <input
              type="checkbox"
              class="checkbox checkbox-sm shrink-0"
              :checked="chosen.has(option.key)"
              :disabled="disabled"
              data-testid="organization-models-option"
              :data-model-key="option.key"
              @change="emit('choose', [option.key], isChecked($event))"
            >
            <span class="min-w-0 wrap-anywhere">{{ option.name }}</span>
            <span
              v-if="option.priceTier"
              class="badge badge-xs badge-soft ml-auto shrink-0 font-semibold"
              :class="getPriceTierClass(option.priceTier)"
              data-testid="organization-models-option-price"
            >
              {{ option.priceTier }}
            </span>
          </label>
        </li>
      </ul>
    </div>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationModelOption } from '~/types/organization-models'

const props = withDefaults(defineProps<{
  groupId: string
  label: string
  options: OrganizationModelOption[]
  chosen: ReadonlySet<string>
  search: string
  canChooseAll?: boolean
  disabled?: boolean
  note?: string
}>(), {
  note: undefined,
})

const emit = defineEmits<{
  choose: [keys: string[], isChosen: boolean]
}>()

const isOpen = defineModel<boolean>('open', { default: false })

const labelId = useId()
const listId = useId()

/** A search opens the groups, and closing it brings back what was open. */
const isListShown = computed<boolean>(() => {
  return isOpen.value || Boolean(props.search)
})

const shownOptions = computed<OrganizationModelOption[]>(() => {
  return filterModelOptions(props.options, props.search)
})

const chosenCount = computed<number>(() => {
  return props.options.filter(({ key }) => props.chosen.has(key)).length
})

const isAllChosen = computed<boolean>(() => {
  return chosenCount.value > 0 && chosenCount.value === props.options.length
})

function isChecked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked
}

function onToggleAll(event: Event) {
  emit('choose', props.options.map(({ key }) => key), isChecked(event))
}
</script>
