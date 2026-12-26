<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-user-storage-heading"
    data-testid="admin-user-storage-plan"
  >
    <div class="flex items-center justify-between gap-3">
      <h3
        id="admin-user-storage-heading"
        class="font-medium"
      >
        Storage plan
      </h3>
      <span
        class="badge badge-soft"
        :class="{ 'badge-accent': storage.plan.tier === 'vip' }"
      >
        {{ storage.plan.tier === 'vip' ? 'VIP' : 'Free' }}
      </span>
    </div>
    <div class="grid gap-2">
      <div class="flex items-center justify-between gap-3">
        <p
          class="text-sm"
          data-testid="admin-user-storage-usage"
        >
          {{ usageText }}
        </p>
        <span
          class="badge badge-soft badge-sm"
          :class="getStorageBadgeClass(percentage)"
        >
          {{ percentage }}%
        </span>
      </div>
      <progress
        class="progress w-full"
        :class="getStorageProgressClass(percentage)"
        :value="Math.min(percentage, 100)"
        max="100"
        aria-label="Storage used"
      />
      <ul
        v-if="categories.length"
        class="grid gap-1 text-sm"
        data-testid="admin-user-storage-categories"
      >
        <li
          v-for="category in categories"
          :key="category.id"
          class="flex items-center justify-between gap-3"
        >
          <span class="flex items-center gap-2">
            <Icon
              :name="category.icon"
              size="16"
              class="opacity-70"
              aria-hidden="true"
            />
            {{ category.label }}
          </span>
          <span class="tabular-nums text-base-content/70">
            {{ category.summary }}
          </span>
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        Nothing is stored yet.
      </p>
    </div>
    <div class="flex items-center justify-between gap-3 text-sm">
      <span class="font-medium">Image transforms</span>
      <span
        class="tabular-nums text-base-content/70"
        data-testid="admin-user-storage-transforms"
      >
        {{ transformsText }}
      </span>
    </div>
    <form
      class="grid gap-3 @lg:grid-cols-2"
      novalidate
      data-testid="admin-user-storage-form"
      @submit.prevent="save"
    >
      <div class="flex flex-wrap items-center gap-4 @lg:col-span-2">
        <span class="text-sm font-medium">Fill with</span>
        <UiButton
          text="Free defaults"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          data-testid="admin-user-storage-preset-free"
          @click="applyPreset('free')"
        />
        <UiButton
          text="VIP defaults"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          data-testid="admin-user-storage-preset-vip"
          @click="applyPreset('vip')"
        />
      </div>
      <label class="grid gap-1">
        <span class="text-sm font-medium">Plan</span>
        <select
          v-model="form.tier"
          class="select w-full"
          data-testid="admin-user-storage-tier"
        >
          <option value="free">Free</option>
          <option value="vip">VIP</option>
        </select>
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-medium">Storage allowance (MB)</span>
        <input
          v-model.number="form.storageMb"
          type="number"
          inputmode="decimal"
          min="0"
          :max="Math.max(maxStorageMb, storedStorageMb)"
          step="1"
          class="input w-full"
          :class="{ 'input-error': errors.storageMb }"
          :aria-invalid="Boolean(errors.storageMb)"
          aria-describedby="admin-storage-mb-hint"
          data-testid="admin-user-storage-mb"
        >
        <span
          id="admin-storage-mb-hint"
          class="text-xs"
          :class="errors.storageMb ? 'text-error' : 'text-base-content/70'"
        >
          {{ storageHint }}
        </span>
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-medium">Files per message</span>
        <input
          v-model.number="form.maxFilesPerMessage"
          type="number"
          inputmode="numeric"
          :min="STORAGE_PLAN_LIMITS.maxFilesPerMessageMin"
          :max="STORAGE_PLAN_LIMITS.maxFilesPerMessageMax"
          step="1"
          class="input w-full"
          :class="{ 'input-error': errors.maxFilesPerMessage }"
          :aria-invalid="Boolean(errors.maxFilesPerMessage)"
          aria-describedby="admin-storage-files-hint"
          data-testid="admin-user-storage-files"
        >
        <span
          v-if="errors.maxFilesPerMessage"
          id="admin-storage-files-hint"
          class="text-xs text-error"
        >
          {{ errors.maxFilesPerMessage }}
        </span>
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-medium">Attached data per message (MB)</span>
        <input
          v-model.number="form.maxMessageFilesMb"
          type="number"
          inputmode="decimal"
          min="1"
          step="1"
          class="input w-full"
          :class="{ 'input-error': errors.maxMessageFilesMb }"
          :aria-invalid="Boolean(errors.maxMessageFilesMb)"
          aria-describedby="admin-storage-message-hint"
          data-testid="admin-user-storage-message-mb"
        >
        <span
          v-if="errors.maxMessageFilesMb"
          id="admin-storage-message-hint"
          class="text-xs text-error"
        >
          {{ errors.maxMessageFilesMb }}
        </span>
      </label>
      <label class="grid gap-1">
        <span class="text-sm font-medium">File retention (days)</span>
        <input
          v-if="form.tier === 'vip'"
          type="text"
          value="Never"
          class="input w-full"
          disabled
          aria-describedby="admin-storage-retention-hint"
          data-testid="admin-user-storage-retention"
        >
        <input
          v-else
          v-model.number="form.fileRetentionDays"
          type="number"
          inputmode="numeric"
          :min="STORAGE_PLAN_LIMITS.fileRetentionDaysMin"
          :max="STORAGE_PLAN_LIMITS.fileRetentionDaysMax"
          step="1"
          class="input w-full"
          :class="{ 'input-error': errors.fileRetentionDays }"
          :aria-invalid="Boolean(errors.fileRetentionDays)"
          aria-describedby="admin-storage-retention-hint"
          data-testid="admin-user-storage-retention"
        >
        <span
          id="admin-storage-retention-hint"
          class="text-xs"
          :class="errors.fileRetentionDays
            ? 'text-error'
            : 'text-base-content/70'"
        >
          {{ retentionHint }}
        </span>
      </label>
      <div class="grid gap-1">
        <label
          class="text-sm font-medium"
          for="admin-storage-transforms"
        >
          Image transform limit
        </label>
        <input
          id="admin-storage-transforms"
          v-model.number="form.imageTransformLimitTotal"
          type="number"
          inputmode="numeric"
          min="0"
          step="1"
          class="input w-full"
          :class="{ 'input-error': errors.imageTransformLimitTotal }"
          :disabled="form.isImageTransformUnlimited"
          :aria-invalid="Boolean(errors.imageTransformLimitTotal)"
          data-testid="admin-user-storage-transform-limit"
        >
        <label class="flex items-center gap-2 text-sm pointer-coarse:min-h-12">
          <input
            v-model="form.isImageTransformUnlimited"
            type="checkbox"
            class="checkbox checkbox-sm"
            data-testid="admin-user-storage-transform-unlimited"
          >
          Unlimited
        </label>
        <span
          v-if="errors.imageTransformLimitTotal"
          class="text-xs text-error"
        >
          {{ errors.imageTransformLimitTotal }}
        </span>
      </div>
      <div
        v-if="notes.length"
        class="grid gap-2 @lg:col-span-2"
        role="status"
        data-testid="admin-user-storage-notes"
      >
        <div
          v-for="note in notes"
          :key="note"
          class="alert alert-warning alert-soft text-sm"
        >
          <Icon
            name="lucide:info"
            size="16"
            class="shrink-0"
            aria-hidden="true"
          />
          <span>{{ note }}</span>
        </div>
      </div>
      <div class="flex flex-wrap justify-end gap-4 @lg:col-span-2">
        <UiButton
          text="Reset"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop"
          :disabled="!isDirty || isSaving"
          data-testid="admin-user-storage-reset"
          @click="reset"
        />
        <UiButton
          type="submit"
          text="Save plan"
          size="sm"
          normal-case
          class="hitslop"
          :disabled="!isDirty || hasErrors || isSaving"
          data-testid="admin-user-storage-save"
        />
      </div>
    </form>
    <p class="text-xs text-base-content/70">
      Plans are free and set by hand. The account sees its new plan on its
      Storage page within a minute. Lowering a plan never deletes files the
      account already has.
    </p>
  </section>
</template>
<script setup lang="ts">
import type { AdminUserStorage } from '#shared/types/admin-users.d'
import type { StoragePlanTier } from '#shared/utils/storage-plan'
import type { StoragePlanFormState } from '~/utils/admin-users'
import { parseError } from 'evlog'
import { formatFileSize } from '#shared/utils/files'
import {
  STORAGE_PLAN_LIMITS,
  STORAGE_PLAN_PRESETS,
  getStoragePlanRetentionDays,
  isSameStoragePlan,
} from '#shared/utils/storage-plan'

const props = defineProps<{
  userId: number
  storage: AdminUserStorage
}>()

const emit = defineEmits<{
  saved: []
}>()

const form = ref<StoragePlanFormState>(toStoragePlanForm(props.storage.plan))
const isSaving = shallowRef<boolean>(false)

watch(() => {
  return props.storage
}, (storage) => {
  form.value = toStoragePlanForm(storage.plan)
})

const maxStorageMb = computed<number>(() => {
  return Math.floor(bytesToMebibytes(props.storage.hardMaxStorageBytes))
})

const percentage = computed<number>(() => {
  const total = Math.min(
    props.storage.plan.storageBytes,
    props.storage.hardMaxStorageBytes,
  )

  return total > 0
    ? Math.round((props.storage.usedBytes / total) * 100)
    : 0
})

const usageText = computed<string>(() => {
  const total = Math.min(
    props.storage.plan.storageBytes,
    props.storage.hardMaxStorageBytes,
  )

  return `${formatFileSize(props.storage.usedBytes)} of `
    + `${formatFileSize(total)} used`
})

const categories = computed(() => {
  return props.storage.breakdown.categories
    .filter((row) => {
      return isKnownStorageCategory(row.id)
        && (row.count > 0 || row.bytes > 0)
    })
    .map((row) => {
      const meta = STORAGE_CATEGORY_META[row.id]

      return {
        id: row.id,
        icon: meta.icon,
        label: meta.label,
        summary: `${formatFileSize(row.bytes)} · ${row.count}`,
      }
    })
})

const transformsText = computed<string>(() => {
  const limit = props.storage.plan.imageTransformLimitTotal
  const used = props.storage.imageTransformUsedTotal

  if (limit === null) {
    return `${used} used, no limit`
  }

  if (limit === 0) {
    return used ? `${used} used, none included` : 'None included'
  }

  return `${used} of ${limit} used`
})

function isWholeNumberInRange(value: unknown, min: number, max: number) {
  return typeof value === 'number'
    && Number.isInteger(value)
    && value >= min
    && value <= max
}

const storedStorageMb = computed<number>(() => {
  return bytesToMebibytes(props.storage.plan.storageBytes)
})

const isStoredAboveCap = computed<boolean>(() => {
  return props.storage.plan.storageBytes > props.storage.hardMaxStorageBytes
})

const storageHint = computed<string>(() => {
  if (errors.value.storageMb) {
    return errors.value.storageMb
  }

  if (isStoredAboveCap.value) {
    return `This plan is above the ${maxStorageMb.value} MB maximum. `
      + 'It was set by hand and can stay, or go down to the maximum.'
  }

  return `Maximum ${maxStorageMb.value} MB`
})

const errors = computed(() => {
  const result: Partial<Record<keyof StoragePlanFormState, string>> = {}
  const value = form.value

  if (
    typeof value.storageMb !== 'number'
    || Number.isNaN(value.storageMb)
    || value.storageMb < 0
    || (
      value.storageMb > maxStorageMb.value
      && value.storageMb > storedStorageMb.value
    )
  ) {
    result.storageMb = `Enter 0 to ${
      Math.max(maxStorageMb.value, storedStorageMb.value)
    } MB`
  }

  if (!isWholeNumberInRange(
    value.maxFilesPerMessage,
    STORAGE_PLAN_LIMITS.maxFilesPerMessageMin,
    STORAGE_PLAN_LIMITS.maxFilesPerMessageMax,
  )) {
    result.maxFilesPerMessage = `Enter a whole number from `
      + `${STORAGE_PLAN_LIMITS.maxFilesPerMessageMin} to `
      + `${STORAGE_PLAN_LIMITS.maxFilesPerMessageMax}`
  }

  const messageBytes = mebibytesToBytes(value.maxMessageFilesMb)

  if (
    typeof value.maxMessageFilesMb !== 'number'
    || Number.isNaN(value.maxMessageFilesMb)
    || messageBytes < STORAGE_PLAN_LIMITS.maxMessageFilesBytesMin
    || messageBytes > STORAGE_PLAN_LIMITS.maxMessageFilesBytesMax
  ) {
    result.maxMessageFilesMb = 'Enter 1 to 10240 MB'
  }

  if (value.tier === 'free' && !isWholeNumberInRange(
    value.fileRetentionDays,
    STORAGE_PLAN_LIMITS.fileRetentionDaysMin,
    STORAGE_PLAN_LIMITS.fileRetentionDaysMax,
  )) {
    result.fileRetentionDays = `Enter a whole number from `
      + `${STORAGE_PLAN_LIMITS.fileRetentionDaysMin} to `
      + `${STORAGE_PLAN_LIMITS.fileRetentionDaysMax}`
  }

  if (!value.isImageTransformUnlimited && !isWholeNumberInRange(
    value.imageTransformLimitTotal,
    0,
    STORAGE_PLAN_LIMITS.imageTransformLimitMax,
  )) {
    result.imageTransformLimitTotal = 'Enter a whole number, 0 or more'
  }

  return result
})

const hasErrors = computed<boolean>(() => {
  return Object.keys(errors.value).length > 0
})

const nextPlan = computed(() => {
  return fromStoragePlanForm(form.value)
})

const isDirty = computed<boolean>(() => {
  return !props.storage.hasRow
    || !isSameStoragePlan(props.storage.plan, nextPlan.value)
})

const retentionHint = computed<string>(() => {
  if (errors.value.fileRetentionDays) {
    return errors.value.fileRetentionDays
  }

  return form.value.tier === 'vip'
    ? 'Files on the VIP plan do not expire'
    : 'New files are deleted after this many days'
})

const notes = computed<string[]>(() => {
  const result: string[] = []

  if (hasErrors.value) {
    return result
  }

  const next = nextPlan.value

  if (next.storageBytes < props.storage.usedBytes) {
    result.push(
      `This account uses ${formatFileSize(props.storage.usedBytes)}. It `
      + 'cannot add files until it is under the new allowance. Nothing is '
      + 'deleted.',
    )
  }

  const currentDays = getStoragePlanRetentionDays(props.storage.plan)
  const nextDays = getStoragePlanRetentionDays(next)
  const isShorter = nextDays !== null
    && (currentDays === null || nextDays < currentDays)

  if (isShorter) {
    result.push(
      'Files the account already has keep their current expiry. Only new '
      + 'files follow the new retention.',
    )
  }

  return result
})

function applyPreset(tier: StoragePlanTier) {
  form.value = toStoragePlanForm(STORAGE_PLAN_PRESETS[tier])
}

function reset() {
  form.value = toStoragePlanForm(props.storage.plan)
}

async function save() {
  if (!isDirty.value || hasErrors.value || isSaving.value) {
    return
  }

  isSaving.value = true

  try {
    const result = await withAdminStepUp(() => {
      return $fetch(
        `/api/v1/admin/users/${props.userId}/storage-plan`,
        {
          method: 'PUT',
          body: {
            ...nextPlan.value,
            expectedUpdatedAt: props.storage.updatedAt,
          },
        },
      )
    })

    useSuccessMessage(result.changed ? 'Plan saved' : 'Nothing changed')
    emit('saved')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to save the plan',
      parsedException.why,
    )

    if (parsedException.status === 409) {
      emit('saved')
    }
  } finally {
    isSaving.value = false
  }
}
</script>
