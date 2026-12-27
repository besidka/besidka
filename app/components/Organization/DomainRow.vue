<template>
  <li
    class="grid gap-4 py-4"
    :data-testid="`organization-domain-${domain.id}`"
  >
    <div
      class="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap"
    >
      <div class="grid min-w-0 gap-1">
        <span class="flex flex-wrap items-center gap-2">
          <span class="min-w-0 font-medium wrap-anywhere">
            {{ domain.domain }}
          </span>
          <span
            class="badge badge-soft badge-sm"
            :class="STATES[domain.state].badge"
            :data-testid="`organization-domain-state-${domain.id}`"
          >
            {{ STATES[domain.state].label }}
          </span>
        </span>
        <span class="text-xs wrap-anywhere opacity-70">
          <template v-if="domain.state === 'verified'">
            We check the DNS record every day.
          </template>
          <template v-else-if="domain.state === 'missing'">
            The DNS record is gone. Put it back before
            <UiLocalDate
              :value="domain.endsAt!"
              with-time
            />, or people can no longer join.
          </template>
          <template v-else>
            Nobody can join through this domain yet.
          </template>
        </span>
      </div>
      <div
        v-if="canChange"
        class="flex shrink-0 flex-wrap items-center gap-3"
      >
        <UiButton
          v-if="domain.state !== 'verified'"
          text="Check now"
          size="sm"
          mode="default"
          outline
          normal-case
          class="hitslop"
          :disabled="disabled"
          :data-testid="`organization-domain-check-${domain.id}`"
          @click="emit('check')"
        />
        <UiCountdownButton
          text="Delete"
          :action-text="`Deleting ${domain.domain}`"
          size="sm"
          outline
          class="hitslop"
          :disabled="disabled"
          :data-testid="`organization-domain-delete-${domain.id}`"
          @confirm="emit('delete')"
        />
      </div>
    </div>
    <div
      v-if="canChange && domain.state !== 'verified'"
      class="grid gap-3 rounded-box bg-base-200/60 p-4 text-sm"
      :data-testid="`organization-domain-record-${domain.id}`"
    >
      <p>
        Add this <strong>TXT</strong> record where you manage the DNS of the
        domain, then press Check now. A new record can take up to an hour to
        appear.
      </p>
      <div
        v-for="field in recordFields"
        :key="field.label"
        class="grid gap-1"
      >
        <span class="font-bold">{{ field.label }}</span>
        <div class="flex items-center gap-3">
          <code
            class="min-w-0 flex-1 rounded-box bg-base-200 px-3 py-2 text-xs
              break-all"
          >{{ field.value }}</code>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-circle hitslop"
            :aria-label="`Copy the ${field.label.toLowerCase()} of the record`"
            @click="copyField(field)"
          >
            <Icon
              name="lucide:copy"
              size="16"
            />
          </button>
        </div>
      </div>
      <p class="text-xs opacity-70">
        Some DNS services add the domain to the name by themselves. Then leave
        it out of the name.
      </p>
    </div>
    <label
      class="grid gap-1"
      :class="{ 'pointer-events-none': !canChange }"
    >
      <span class="text-sm font-bold">New people</span>
      <select
        :key="selectKey"
        class="select select-sm w-full pointer-coarse:min-h-12 sm:w-80"
        :value="domain.joinMode"
        :disabled="disabled || !canChange"
        :data-testid="`organization-domain-mode-${domain.id}`"
        @change="onModeChange"
      >
        <option
          v-for="joinMode in ORGANIZATION_JOIN_MODES"
          :key="joinMode"
          :value="joinMode"
        >
          {{ MODES[joinMode].label }}
        </option>
      </select>
      <span class="text-xs opacity-70">{{ MODES[domain.joinMode].note }}</span>
    </label>
  </li>
</template>
<script setup lang="ts">
import type {
  OrganizationDomainItem,
  OrganizationDomainState,
} from '#shared/types/organization-domains.d'
import type { OrganizationJoinMode } from '#shared/utils/organization-domains'
import { ORGANIZATION_JOIN_MODES } from '#shared/utils/organization-domains'

const props = defineProps<{
  domain: OrganizationDomainItem
  canChange: boolean
  disabled: boolean
}>()

const emit = defineEmits<{
  check: []
  mode: [joinMode: OrganizationJoinMode]
  delete: []
}>()

interface RecordField {
  label: string
  value: string
}

const STATES: Record<
  OrganizationDomainState,
  { label: string, badge: string }
> = {
  unverified: { label: 'Not verified', badge: 'badge-warning' },
  verified: { label: 'Verified', badge: 'badge-success' },
  missing: { label: 'Record missing', badge: 'badge-warning' },
}

const MODES: Record<OrganizationJoinMode, { label: string, note: string }> = {
  approval: {
    label: 'Wait for an approval',
    note: 'Owners and admins get an email and answer on this page.',
  },
  join: {
    label: 'Join at once',
    note: 'Everybody who once confirmed an address on the domain gets in as '
      + 'a member, while seats are free. We cannot see who has left your '
      + 'company.',
  },
}

const { copy } = useClipboard({ legacy: true })

/** A new key draws the select again with the saved choice. */
const selectKey = shallowRef<number>(0)

const recordFields = computed<RecordField[]>(() => {
  return [
    { label: 'Name', value: props.domain.recordName },
    { label: 'Value', value: props.domain.recordValue },
  ]
})

watch(() => props.disabled, (isDisabled) => {
  if (!isDisabled) {
    selectKey.value++
  }
})

async function copyField(field: RecordField) {
  await copy(field.value)
  useSuccessMessage(`The ${field.label.toLowerCase()} is copied`)
}

function onModeChange(event: Event) {
  emit(
    'mode',
    (event.target as HTMLSelectElement).value as OrganizationJoinMode,
  )
}
</script>
