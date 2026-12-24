<template>
  <div
    class="flex flex-col"
    :aria-busy="isChoiceLoading || undefined"
    :data-testid="`connector-picker-google-${row.service}`"
  >
    <div
      class="flex w-full items-center gap-3 rounded-box px-3 py-2 hover:bg-base-200 max-sm:min-h-11"
    >
      <span
        class="grid size-8 shrink-0 place-items-center rounded-field bg-base-200"
        aria-hidden="true"
      >
        <Icon
          :name="row.icon"
          size="20"
        />
      </span>
      <component
        :is="row.kind === 'switch' ? 'label' : 'span'"
        :for="row.kind === 'switch' ? inputId : undefined"
        class="flex min-w-0 grow flex-col"
        :class="{
          'cursor-pointer': row.kind === 'switch' && !isInert,
          'cursor-not-allowed': row.kind === 'switch' && isInert,
        }"
      >
        <span class="truncate text-sm font-medium">
          {{ row.title }}
        </span>
        <span
          class="truncate text-xs text-base-content/60"
          :data-testid="`connector-picker-google-subline-${row.service}`"
        >
          {{ subLine }}
        </span>
      </component>
      <span
        v-if="isChoiceLoading"
        class="loading loading-spinner loading-xs shrink-0 text-base-content/60"
        role="presentation"
        :data-testid="`connector-picker-google-loading-${row.service}`"
      />
      <span
        v-if="isChoiceLoading"
        class="sr-only"
      >
        Loading
      </span>
      <input
        v-if="row.kind === 'switch'"
        :id="inputId"
        type="checkbox"
        class="toggle toggle-sm toggle-accent shrink-0"
        :class="{ 'opacity-60': isBlocked && !row.reasonNote }"
        role="switch"
        :checked="row.isOn && !row.reasonNote"
        :disabled="isDisabled"
        :aria-disabled="isBlocked || undefined"
        :aria-label="`Use ${row.title} in this chat`"
        :data-testid="`connector-picker-google-toggle-${row.service}`"
        @click="onClick"
        @change="onChange"
      >
      <NuxtLink
        v-else-if="row.link"
        :to="row.link.path"
        class="btn btn-sm shrink-0 pointer-coarse:min-h-12"
        :data-testid="`connector-picker-google-link-${row.service}`"
        @click="emit('navigate')"
      >
        {{ row.link.label }}
      </NuxtLink>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type {
  ComposerGoogleRow,
  GoogleChoiceState,
} from '~/composables/composer-google-tools'

const props = withDefaults(defineProps<{
  row: ComposerGoogleRow
  isSaving: boolean
  choiceState?: GoogleChoiceState
}>(), {
  choiceState: 'ready',
})

const emit = defineEmits<{
  toggle: [service: GoogleService]
  navigate: []
}>()

const inputId = useId()

const isDisabled = computed<boolean>(() => {
  return props.row.reasonNote !== null
})

const isChoiceLoading = computed<boolean>(() => {
  return props.row.kind === 'switch' && props.choiceState === 'loading'
})

const isBlocked = computed<boolean>(() => {
  return props.isSaving
    || (props.row.kind === 'switch' && props.choiceState !== 'ready')
})

const isInert = computed<boolean>(() => {
  return isDisabled.value || isBlocked.value
})

const subLine = computed<string>(() => {
  return isChoiceLoading.value ? 'Checking this chat' : props.row.subLine
})

function onClick(event: Event) {
  if (isBlocked.value) {
    event.preventDefault()
  }
}

function onChange(event: Event) {
  if (isBlocked.value) {
    (event.target as HTMLInputElement).checked = props.row.isOn

    return
  }

  emit('toggle', props.row.service)
}
</script>
