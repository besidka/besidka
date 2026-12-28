<template>
  <section
    class="grid gap-2"
    aria-labelledby="connector-header-kind-heading"
    data-testid="connector-header-kind"
  >
    <h3
      id="connector-header-kind-heading"
      class="text-sm"
      :class="titleClass"
    >
      How to send it
    </h3>
    <div
      class="join w-full"
      role="radiogroup"
      aria-labelledby="connector-header-kind-heading"
    >
      <input
        v-for="option in CONNECTOR_HEADER_AUTH_KINDS"
        :key="option"
        v-model="kind"
        type="radio"
        name="connector-header-kind"
        class="join-item btn btn-sm min-h-11 flex-1 sm:min-h-8 pointer-coarse:min-h-12"
        :class="{ [SELECTED_KIND_CLASS]: kind === option }"
        :value="option"
        :aria-label="KIND_LABELS[option]"
        :disabled="isDisabled"
        :data-testid="`connector-header-kind-${option}`"
      >
    </div>
  </section>
  <div
    v-if="kind === 'header'"
    class="grid gap-1"
  >
    <label
      for="connector-header-name"
      class="text-sm"
      :class="titleClass"
    >
      Header name
    </label>
    <input
      id="connector-header-name"
      v-model="name"
      type="text"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      maxlength="64"
      class="input w-full"
      :class="inputClass"
      :disabled="isDisabled"
      data-testid="connector-header-name"
    >
  </div>
  <div class="grid gap-1">
    <label
      for="connector-header-value"
      class="text-sm"
      :class="titleClass"
    >
      {{ kind === 'bearer' ? 'API key or token' : 'Value' }}
    </label>
    <label
      class="input w-full"
      :class="inputClass"
    >
      <input
        id="connector-header-value"
        v-model="value"
        type="password"
        autocomplete="off"
        class="grow"
        :placeholder="placeholder"
        :aria-invalid="!!error"
        :aria-describedby="error
          ? 'connector-header-error'
          : 'connector-header-help'"
        :disabled="isDisabled"
        data-testid="connector-header-value"
      >
      <UiFormPasteButton
        :disabled="isDisabled"
        data-testid="connector-header-paste"
        @paste="paste"
      />
    </label>
    <p
      v-if="error"
      id="connector-header-error"
      class="text-sm text-error"
      role="alert"
      data-testid="connector-header-error"
    >
      {{ error }}
    </p>
    <template v-else>
      <p
        id="connector-header-help"
        class="text-xs text-base-content/70"
        data-testid="connector-header-hint"
      >
        {{ kind === 'bearer' ? BEARER_HINT : CUSTOM_HEADER_HINT }}
      </p>
      <p class="text-xs text-base-content/70">
        Stored encrypted and sent only to {{ host }}. Besidka never shows it
        again.
      </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { CONNECTOR_HEADER_AUTH_KINDS } from '#shared/utils/connectors-auth'
import type { ConnectorHeaderAuthKind } from '#shared/utils/connectors-auth'

const SELECTED_KIND_CLASS = 'btn-soft btn-soft-selected font-semibold '
  + '[--btn-color:var(--color-base-content)]'

const KIND_LABELS: Record<ConnectorHeaderAuthKind, string> = {
  bearer: 'API key or token',
  header: 'Custom header',
}

const BEARER_HINT = 'Besidka sends it as Authorization: Bearer followed by '
  + 'your key. A leading "Bearer " in what you paste is removed.'

const CUSTOM_HEADER_HINT = 'Sent exactly as typed. For Authorization, '
  + 'include the scheme, for example Bearer <token>.'

const props = defineProps<{
  host: string
  isDisabled?: boolean
  /** The size of the fields and titles on a settings card. */
  isCompact?: boolean
}>()

const kind = defineModel<ConnectorHeaderAuthKind>('kind', { required: true })
const name = defineModel<string>('name', { required: true })
const value = defineModel<string>('value', { required: true })
const error = defineModel<string>('error', { default: '' })

const inputClass = computed<string>(() => {
  return props.isCompact ? 'input-sm pointer-coarse:min-h-12' : ''
})

const titleClass = computed<string>(() => {
  return props.isCompact ? 'font-bold' : 'font-medium'
})

const placeholder = computed<string>(() => {
  if (kind.value === 'bearer') {
    return 'Paste the key'
  }

  return name.value.trim().toLowerCase() === 'authorization'
    ? 'Bearer your-token'
    : ''
})

function paste(text: string) {
  value.value = text
  error.value = ''
}

watch(kind, () => {
  value.value = ''
  error.value = ''
})
</script>
