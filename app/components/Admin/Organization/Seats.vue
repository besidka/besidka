<template>
  <section
    class="grid gap-4"
    aria-labelledby="admin-organization-seats-heading"
    data-testid="admin-organization-seats"
  >
    <div class="flex items-center justify-between gap-3">
      <h3
        id="admin-organization-seats-heading"
        class="font-medium"
      >
        Seats
      </h3>
      <span
        class="text-sm text-base-content/70 tabular-nums"
        data-testid="admin-organization-seats-usage"
      >
        {{ organization.members }} of {{ organization.seats }} used
      </span>
    </div>
    <form
      class="grid gap-3"
      novalidate
      @submit.prevent="save"
    >
      <label class="grid gap-1">
        <span class="text-sm font-medium">Number of seats</span>
        <input
          v-model.number="seats"
          type="number"
          inputmode="numeric"
          min="1"
          :max="MAX_ORGANIZATION_SEATS"
          step="1"
          class="input w-full"
          :class="{ 'input-error': !isValid }"
          :aria-invalid="!isValid"
          aria-describedby="admin-organization-seats-hint"
          data-testid="admin-organization-seats-input"
        >
        <span
          id="admin-organization-seats-hint"
          class="text-xs"
          :class="isValid ? 'text-base-content/70' : 'text-error'"
          data-testid="admin-organization-seats-hint"
        >
          {{ hint }}
        </span>
      </label>
      <div class="flex flex-wrap justify-end gap-4">
        <UiButton
          v-if="!organization.isDefaultSeats"
          text="Use the default"
          size="sm"
          mode="default"
          ghost
          normal-case
          class="hitslop"
          :disabled="isPending"
          data-testid="admin-organization-seats-default"
          @click="change(null)"
        />
        <UiButton
          type="submit"
          text="Save seats"
          size="sm"
          normal-case
          class="hitslop"
          :disabled="!isDirty || !isValid || isPending"
          data-testid="admin-organization-seats-save"
        />
      </div>
    </form>
  </section>
</template>
<script setup lang="ts">
import type { AdminOrganizationDetail } from '#shared/types/admin-organizations.d'
import {
  DEFAULT_ORGANIZATION_SEATS,
  MAX_ORGANIZATION_SEATS,
} from '#shared/utils/organizations'

const props = defineProps<{
  organization: AdminOrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()
const seats = shallowRef<number | string>(props.organization.seats)

/** Another change reloads the organization, a typed number has to stay. */
watch(
  [() => props.organization.id, () => props.organization.seats],
  () => {
    seats.value = props.organization.seats
  },
)

const isDirty = computed<boolean>(() => {
  return seats.value !== props.organization.seats
})

const isValid = computed<boolean>(() => {
  return typeof seats.value === 'number'
    && Number.isInteger(seats.value)
    && seats.value >= 1
    && seats.value <= MAX_ORGANIZATION_SEATS
})

const hint = computed<string>(() => {
  if (!isValid.value) {
    return `Enter a whole number from 1 to ${MAX_ORGANIZATION_SEATS}`
  }

  if (Number(seats.value) < props.organization.members) {
    return 'Nobody is removed. New people can join once there is a free seat.'
  }

  return `The default is ${DEFAULT_ORGANIZATION_SEATS}`
})

async function save() {
  if (!isDirty.value || !isValid.value || isPending.value) {
    return
  }

  await change(Number(seats.value))
}

async function change(next: number | null) {
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(
        `/api/v1/admin/organizations/${props.organization.id}/seats`,
        { method: 'PUT', body: { seats: next } },
      )
    })
  }, 'Failed to save the seats')

  if (isSaved) {
    seats.value = next ?? DEFAULT_ORGANIZATION_SEATS
    useSuccessMessage('Seats saved')
    emit('changed')
  }
}
</script>
