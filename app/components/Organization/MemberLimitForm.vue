<template>
  <form
    class="grid gap-3 rounded-box bg-base-200/60 p-4"
    novalidate
    data-testid="organization-member-limit-form"
    @submit.prevent="save"
  >
    <div class="grid gap-3 sm:grid-cols-2">
      <label class="grid content-start gap-1">
        <span class="text-sm font-medium">Monthly limit</span>
        <select
          v-model="kind"
          class="select select-sm w-full pointer-coarse:min-h-12"
          :disabled="editor.isPending.value"
          data-testid="organization-member-limit-kind"
        >
          <option value="default">{{ defaultText }}</option>
          <option value="amount">Own limit</option>
          <option value="none">No limit</option>
        </select>
      </label>
      <label
        v-if="kind === 'amount'"
        class="grid content-start gap-1"
      >
        <span class="text-sm font-medium">Amount in USD</span>
        <input
          v-model="amount"
          type="number"
          inputmode="decimal"
          step="0.01"
          class="input input-sm w-full pointer-coarse:min-h-12"
          :class="{ 'input-error': isAmountWrong }"
          :aria-invalid="isAmountWrong"
          aria-describedby="organization-member-limit-hint"
          :disabled="editor.isPending.value"
          data-testid="organization-member-limit-amount"
        >
        <span
          id="organization-member-limit-hint"
          class="text-xs"
          :class="isAmountWrong ? 'text-error' : 'text-base-content/70'"
        >
          {{ LIMIT_HINT }}
        </span>
      </label>
    </div>
    <div class="flex flex-wrap justify-end gap-4">
      <UiButton
        text="Cancel"
        size="sm"
        mode="default"
        ghost
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="editor.isPending.value"
        @click="emit('close')"
      />
      <UiButton
        type="submit"
        text="Save limit"
        size="sm"
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :disabled="!canSave || editor.isPending.value"
        data-testid="organization-member-limit-save"
      />
    </div>
  </form>
</template>
<script setup lang="ts">
import type { OrganizationUsageMember } from '#shared/types/organization-usage.d'
import type { OrganizationUsageEditor } from '~/composables/organization-usage'
import { formatLimitAmount } from '#shared/utils/organization-usage'

type LimitKind = 'default' | 'amount' | 'none'

const props = defineProps<{
  member: OrganizationUsageMember
  defaultLimit: number | null
  editor: OrganizationUsageEditor
}>()

const emit = defineEmits<{
  close: []
}>()

function getSavedKind({ hasOwnLimit, monthlyLimit }: OrganizationUsageMember) {
  if (!hasOwnLimit) {
    return 'default'
  }

  return monthlyLimit === null ? 'none' : 'amount'
}

const kind = shallowRef<LimitKind>(getSavedKind(props.member))
const amount = shallowRef<number | string>(
  props.member.hasOwnLimit ? props.member.monthlyLimit ?? '' : '',
)

const defaultText = computed<string>(() => {
  return props.defaultLimit === null
    ? 'Same as everybody (no limit)'
    : `Same as everybody (${formatLimitAmount(props.defaultLimit)})`
})

const limit = computed<OwnMonthlyLimitInput>(() => {
  if (kind.value === 'default') {
    return 'default'
  }

  return kind.value === 'none' ? null : parseLimitAmount(amount.value)
})

const isAmountWrong = computed<boolean>(() => {
  return amount.value !== '' && parseLimitAmount(amount.value) === null
})

const canSave = computed<boolean>(() => {
  return kind.value !== 'amount' || limit.value !== null
})

async function save() {
  if (!canSave.value || props.editor.isPending.value) {
    return
  }

  const { name, userId } = props.member

  if (await props.editor.saveMemberLimit(userId, limit.value)) {
    useSuccessMessage(`The limit of ${name} is saved`)
    emit('close')
  }
}
</script>
