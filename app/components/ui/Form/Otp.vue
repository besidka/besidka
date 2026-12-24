<template>
  <div class="flex justify-center">
  <label
    v-if="variant === 'totp'"
    class="otp otp-lg [--radius-field:0.5rem]"
  >
    <span />
    <span />
    <span />
    <span />
    <span />
    <span />
    <input
      ref="field"
      v-early-input="syncValue"
      :value="value"
      type="text"
      :autocomplete="autocomplete"
      :inputmode="inputmode"
      :maxlength="maxlength"
      :pattern="pattern"
      :disabled="disabled"
      @input="onInput"
    >
  </label>
  <input
    v-else
    ref="field"
    v-early-input="syncValue"
    :value="value"
    type="text"
    class="input input-lg w-full text-center font-mono tracking-widest"
    :autocomplete="autocomplete"
    :inputmode="inputmode"
    :maxlength="maxlength"
    :pattern="pattern"
    :disabled="disabled"
    @input="onInput"
  >
  </div>
</template>

<script setup lang="ts">
import { vEarlyInput } from '~/utils/early-input-directive'

type OtpVariant = 'totp' | 'backup-code'

const props = withDefaults(defineProps<{
  variant?: OtpVariant
  disabled?: boolean
}>(), {
  variant: 'totp',
  disabled: false,
})

const emit = defineEmits<{
  complete: [value: string]
}>()

const field = ref<HTMLInputElement | null>(null)
const value = defineModel<string>({ default: '' })

const autocomplete = 'one-time-code'

const maxlength = computed<number>(() => {
  return props.variant === 'backup-code' ? 11 : 6
})

const inputmode = computed<'numeric' | 'text'>(() => {
  return props.variant === 'backup-code' ? 'text' : 'numeric'
})

const pattern = computed<string>(() => {
  return props.variant === 'backup-code'
    ? '[A-Za-z0-9]{5}-[A-Za-z0-9]{5}'
    : '[0-9]{6}'
})

function sanitize(raw: string): string {
  if (props.variant === 'backup-code') {
    return raw.slice(0, maxlength.value)
  }

  return raw.replace(/\D/g, '').slice(0, maxlength.value)
}

/**
 * Also runs for a code entered before hydration. That code is never sent by
 * itself, because a browser can restore an old one on reload and each wrong
 * code counts toward the account lock. The person presses the button instead.
 */
function syncValue(): string {
  if (!field.value) {
    return ''
  }

  const sanitized = sanitize(field.value.value)

  field.value.value = sanitized
  value.value = sanitized

  return sanitized
}

function onInput() {
  const sanitized = syncValue()

  if (sanitized.length === maxlength.value) {
    emit('complete', sanitized)
  }
}

function focus() {
  field.value?.focus()
}

defineExpose({ field, focus })
</script>
