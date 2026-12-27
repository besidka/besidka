<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-usage-members"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Members</h2>
      <p class="text-sm text-base-content/70">
        What everybody cost in {{ monthText }}, and their monthly limits.
      </p>
    </div>
    <div
      v-if="!usage && editor.status.value === 'pending'"
      class="grid gap-2"
    >
      <div
        v-for="index in 3"
        :key="index"
        class="skeleton skeleton--default h-12 w-full"
      />
    </div>
    <OrganizationLoadError
      v-else-if="!usage"
      message="The members did not load."
      @retry="editor.refresh()"
    />
    <ul
      v-else
      class="grid divide-y divide-base-300"
    >
      <li
        v-for="member in usage.members"
        :key="member.userId"
        class="grid gap-3 py-3"
        :data-testid="`organization-usage-member-${member.userId}`"
      >
        <div
          class="flex items-center justify-between gap-3 max-sm:flex-wrap"
        >
          <div class="grid min-w-0">
            <span class="font-medium wrap-anywhere">
              {{ member.name ?? 'Deleted accounts' }}
              <span
                v-if="member.isYou"
                class="font-normal opacity-70"
              >(you)</span>
              <span
                v-else-if="!member.role && member.name"
                class="font-normal opacity-70"
              >(left)</span>
            </span>
            <span
              v-if="member.email"
              class="text-xs opacity-70"
            >
              <AdminUserEmail :email="member.email" />
            </span>
            <span class="text-xs opacity-70 tabular-nums">
              {{ describeRequests(member.requests) }}
            </span>
          </div>
          <div
            class="flex flex-wrap items-center justify-between gap-3
              max-sm:w-full sm:shrink-0"
          >
            <span class="flex flex-wrap gap-x-1 text-sm tabular-nums">
              <span class="font-medium">
                {{ formatUsageCost(member.cost) }}
              </span>
              <span
                v-if="member.role"
                class="opacity-70"
              >
                {{ describeLimit(member) }}
              </span>
            </span>
            <UiButton
              v-if="canChangeLimit(member)"
              text="Change limit"
              size="sm"
              mode="default"
              outline
              normal-case
              class="hitslop pointer-coarse:min-h-12"
              :aria-expanded="openUserId === member.userId"
              :aria-label="`Change the limit of ${member.name}`"
              :disabled="editor.isPending.value"
              :data-testid="`organization-usage-limit-${member.userId}`"
              @click="toggle(member.userId)"
            />
          </div>
        </div>
        <progress
          v-if="isCurrentMonth && member.monthlyLimit"
          class="progress w-full"
          :class="member.cost >= member.monthlyLimit
            ? 'progress-warning'
            : 'progress-accent'"
          :value="Math.min(member.cost, member.monthlyLimit)"
          :max="member.monthlyLimit"
          :aria-label="`Used of the limit of ${member.name}`"
          :aria-valuetext="`${formatUsageCost(member.cost)} of `
            + formatLimitAmount(member.monthlyLimit)"
        />
        <p
          v-if="isCurrentMonth && isLimitReached(member)"
          class="text-sm"
          :data-testid="`organization-usage-reached-${member.userId}`"
        >
          The limit is reached. New requests stop until
          {{ formatUsageResetDay(new Date()) }}.
        </p>
        <OrganizationMemberLimitForm
          v-if="openUserId === member.userId"
          :member="member"
          :default-limit="usage.memberMonthlyLimit"
          :editor="editor"
          @close="openUserId = null"
        />
      </li>
    </ul>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationUsageMember } from '#shared/types/organization-usage.d'
import type { OrganizationUsageEditor } from '~/composables/organization-usage'
import {
  formatUsageMonth,
  formatUsageResetDay,
  toUsageMonth,
} from '#shared/utils/key-usage'
import {
  formatLimitAmount,
  formatUsageCost,
} from '#shared/utils/organization-usage'

const props = defineProps<{
  editor: OrganizationUsageEditor
  organization: OrganizationDetail
}>()

const usage = computed(() => props.editor.usage.value)
const openUserId = shallowRef<string | null>(null)

const monthText = computed<string>(() => {
  return usage.value ? formatUsageMonth(usage.value.month) : 'this month'
})

/** The limits are the ones of now, so an older month shows no bar. */
const isCurrentMonth = computed<boolean>(() => {
  return usage.value?.month === toUsageMonth(new Date())
})

function describeLimit(member: OrganizationUsageMember): string {
  if (member.monthlyLimit === null) {
    return member.hasOwnLimit ? 'no limit (own setting)' : 'no limit'
  }

  const amount = formatLimitAmount(member.monthlyLimit)

  return isCurrentMonth.value ? `of ${amount}` : `limit now ${amount}`
}

function isLimitReached(member: OrganizationUsageMember): boolean {
  return member.monthlyLimit !== null && member.cost >= member.monthlyLimit
}

/** Only an owner changes the limit of an owner. */
function canChangeLimit(member: OrganizationUsageMember): boolean {
  return member.role !== null
    && props.organization.canUse
    && (member.role !== 'owner' || props.organization.role === 'owner')
}

function toggle(userId: string) {
  openUserId.value = openUserId.value === userId ? null : userId
}
</script>
