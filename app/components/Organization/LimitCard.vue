<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-limit"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Monthly limit for each member</h2>
      <p class="text-sm text-base-content/70">
        At the limit, new requests of this person in the organization stop
        until the first day of the next month. A request that already runs
        ends normally, so the cost can go a little over. Owners and admins
        have the limit too.
      </p>
    </div>
    <div
      v-if="!usage && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!usage"
      message="The limit did not load."
      @retry="editor.refresh()"
    />
    <form
      v-else
      class="grid gap-4"
      novalidate
      @submit.prevent="save"
    >
      <label class="grid gap-1">
        <span class="text-sm font-medium">Limit in USD</span>
        <input
          v-model="amount"
          type="number"
          inputmode="decimal"
          step="0.01"
          placeholder="No limit"
          class="input w-full"
          :class="{ 'input-error': isAmountWrong }"
          :aria-invalid="isAmountWrong"
          aria-describedby="organization-limit-hint"
          :disabled="isLocked"
          data-testid="organization-limit-amount"
        >
        <span
          id="organization-limit-hint"
          class="text-xs"
          :class="isAmountWrong ? 'text-error' : 'text-base-content/70'"
        >
          {{ LIMIT_HINT }}
        </span>
      </label>
      <div class="flex flex-wrap items-center gap-4">
        <UiButton
          type="submit"
          text="Save limit"
          class="max-sm:btn-block"
          :disabled="!canSave || isLocked"
          data-testid="organization-limit-save"
        />
        <UiCountdownButton
          v-if="usage.memberMonthlyLimit !== null"
          text="Remove limit"
          action-text="Removing the limit"
          outline
          class="max-sm:btn-block"
          :disabled="isLocked"
          data-testid="organization-limit-remove"
          @confirm="remove"
        />
      </div>
    </form>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationUsageEditor } from '~/composables/organization-usage'
import { formatLimitAmount } from '#shared/utils/organization-usage'

const props = defineProps<{
  editor: OrganizationUsageEditor
  organization: OrganizationDetail
}>()

const usage = computed(() => props.editor.usage.value)
const savedLimit = computed<number | null>(() => {
  return usage.value?.memberMonthlyLimit ?? null
})
const amount = shallowRef<number | string>('')

/** Another change loads the usage again, a typed amount has to stay. */
watch(savedLimit, (limit) => {
  amount.value = limit ?? ''
}, { immediate: true })

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

const isAmountWrong = computed<boolean>(() => {
  return amount.value !== '' && parseLimitAmount(amount.value) === null
})

const canSave = computed<boolean>(() => {
  const limit = parseLimitAmount(amount.value)

  return limit !== null && limit !== savedLimit.value
})

async function save() {
  const limit = parseLimitAmount(amount.value)

  if (!canSave.value || limit === null) {
    return
  }

  if (await props.editor.saveDefaultLimit(limit)) {
    useSuccessMessage(`Each member has ${formatLimitAmount(limit)} a month`)
  }
}

async function remove() {
  if (await props.editor.saveDefaultLimit(null)) {
    useSuccessMessage('The limit is removed')
  }
}
</script>
