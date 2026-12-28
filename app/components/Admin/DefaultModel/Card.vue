<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    :aria-labelledby="headingId"
    :data-testid="`admin-default-model-${task}`"
  >
    <div class="grid gap-1">
      <h2
        :id="headingId"
        class="text-lg font-bold"
      >
        {{ text.title }}
      </h2>
      <p class="text-sm text-base-content/70">
        {{ text.description }}
      </p>
    </div>
    <div class="grid gap-1">
      <label
        :for="controlId"
        class="text-sm font-medium"
      >
        Default model
      </label>
      <button
        v-if="isTextTask"
        :id="controlId"
        type="button"
        class="select w-full"
        :disabled="isPending"
        :aria-describedby="hintId"
        :data-testid="`admin-default-model-${task}-trigger`"
        @click="modal?.open()"
      >
        <ProviderIcon
          v-if="shownModel"
          :provider-id="shownModel.providerId"
          class="!size-4 shrink-0"
        />
        <span class="truncate">{{ triggerText }}</span>
      </button>
      <select
        v-else
        :id="controlId"
        class="select w-full overflow-clip [overflow-clip-margin:content-box]"
        :value="modelId ?? ''"
        :disabled="isPending"
        :aria-describedby="hintId"
        :data-testid="`admin-default-model-${task}-select`"
        @change="onSelectChange"
      >
        <option value="">{{ text.builtIn }}</option>
        <option
          v-if="modelId && !isListed"
          :value="modelId"
          disabled
        >
          {{ shownModel?.name ?? modelId }}
        </option>
        <optgroup
          v-for="group in voiceGroups"
          :key="group.label"
          :label="group.label"
        >
          <option
            v-for="option in group.options"
            :key="option.id"
            :value="option.id"
          >
            {{ option.label }}
          </option>
        </optgroup>
      </select>
      <p
        :id="hintId"
        class="text-xs text-base-content/70"
        :data-testid="`admin-default-model-${task}-hint`"
      >
        {{ hint }}
      </p>
    </div>
    <div
      v-if="warning"
      role="status"
      class="alert alert-warning alert-soft"
      :data-testid="`admin-default-model-${task}-warning`"
    >
      <Icon
        name="lucide:triangle-alert"
        size="20"
        aria-hidden="true"
      />
      <span>{{ warning }}</span>
    </div>
    <div
      v-if="modelId"
      class="flex flex-wrap justify-end gap-4"
    >
      <UiButton
        text="Reset to the built-in default"
        size="sm"
        mode="default"
        ghost
        normal-case
        class="hitslop"
        :disabled="isPending"
        :data-testid="`admin-default-model-${task}-reset`"
        @click="change(null)"
      />
    </div>
    <ChatInputModelsTriggerPickerModal
      v-if="isTextTask"
      ref="modal"
      :heading="`Default model: ${text.title}`"
      :selected-model-id="shownModelId"
      :selected-gateway-id="null"
      :filter-model="isUsableTextModel"
      is-catalog-only
      @select="change($event.modelId)"
    />
  </section>
</template>
<script setup lang="ts">
import type { DefaultModelTask } from '#shared/utils/default-models'
import { isUsableTextModel } from '#shared/utils/default-models'

const props = defineProps<{
  task: DefaultModelTask
  /** What an admin saved. Null means the default in the code. */
  modelId: string | null
}>()

const emit = defineEmits<{
  changed: []
}>()

const headingId = useId()
const controlId = useId()
const hintId = useId()
const modal = useTemplateRef<{ open: () => Promise<void> }>('modal')
const { isPending, run } = useOrganizationChange()
const { builtInChatModelId } = useDefaultModels()

const text = computed(() => DEFAULT_MODEL_TASK_TEXTS[props.task])

const voiceGroups = computed<DefaultModelOptionGroup[]>(() => {
  return props.task === 'chat' || props.task === 'background'
    ? []
    : listDefaultVoiceModels(props.task)
})

const isTextTask = computed<boolean>(() => {
  return props.task === 'chat' || props.task === 'background'
})

const isListed = computed<boolean>(() => {
  return voiceGroups.value.some(({ options }) => {
    return options.some(({ id }) => id === props.modelId)
  })
})

const shownModelId = computed<string | null>(() => {
  return props.modelId ?? (props.task === 'chat' ? builtInChatModelId : null)
})

const shownModel = computed<DefaultModelInfo | null>(() => {
  return shownModelId.value
    ? getDefaultModelInfo(props.task, shownModelId.value)
    : null
})

const triggerText = computed<string>(() => {
  if (props.modelId) {
    return shownModel.value?.name ?? props.modelId
  }

  return shownModel.value
    ? `${text.value.builtIn}: ${shownModel.value.name}`
    : text.value.builtIn
})

const warning = computed<string | null>(() => {
  return props.modelId
    ? getDefaultModelWarning(props.task, props.modelId)
    : null
})

const hint = computed<string>(() => {
  const people = shownModel.value
    ? `People without a key for ${shownModel.value.providerName}`
    : 'Once a model is set, people without a key for its provider'

  const withoutKey = props.modelId
    ? text.value.withoutKey
    : text.value.withoutKeyBuiltIn ?? text.value.withoutKey

  return `${people} ${withoutKey}`
})

async function onSelectChange(event: Event) {
  const select = event.target as HTMLSelectElement

  await change(select.value || null)

  select.value = props.modelId ?? ''
}

async function change(next: string | null) {
  if (next === props.modelId || isPending.value) {
    return
  }

  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(`/api/v1/admin/default-models/${props.task}`, {
        method: 'PUT',
        body: { modelId: next },
      })
    })
  }, 'Failed to save the default model')

  if (isSaved) {
    useSuccessMessage(next ? 'Default model saved' : 'Back to the built-in one')
    emit('changed')
  }
}
</script>
