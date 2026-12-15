<template>
  <section
    class="grid gap-3"
    aria-labelledby="admin-user-account-heading"
    data-testid="admin-user-account"
  >
    <h3
      id="admin-user-account-heading"
      class="font-medium"
    >
      Account
    </h3>
    <dl class="grid gap-x-6 gap-y-3 @lg:grid-cols-2">
      <div
        v-for="row in rows"
        :key="row.label"
        class="grid gap-0.5"
      >
        <dt class="text-xs text-base-content/70">{{ row.label }}</dt>
        <dd
          class="text-sm break-words"
          :data-testid="`admin-user-account-${row.id}`"
        >
          {{ row.value }}
        </dd>
      </div>
    </dl>
    <div
      v-if="milestones.length"
      class="grid gap-2"
    >
      <h4 class="text-xs text-base-content/70">Onboarding</h4>
      <ul
        class="grid gap-1 text-sm"
        data-testid="admin-user-milestones"
      >
        <li
          v-for="milestone in milestones"
          :key="milestone.event"
          class="flex items-center justify-between gap-3"
        >
          <span>{{ getMilestoneLabel(milestone.event) }}</span>
          <span class="tabular-nums text-base-content/70">
            {{ milestone.day }}
          </span>
        </li>
      </ul>
    </div>
  </section>
</template>
<script setup lang="ts">
import type {
  AdminUserAccount,
  AdminUserMilestone,
} from '#shared/types/admin-users.d'

const props = defineProps<{
  account: AdminUserAccount
  milestones: AdminUserMilestone[]
}>()

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No'
}

const rows = computed(() => {
  const { account } = props
  const methods = account.signInMethods.map((method) => {
    return getSignInMethodLabel(method)
  })

  return [
    { id: 'number', label: 'Account number', value: `#${account.id}` },
    { id: 'signed-up', label: 'Signed up', value: account.createdDay },
    {
      id: 'last-active',
      label: 'Last chat activity',
      value: account.lastActiveDay ?? 'No chats yet',
    },
    {
      id: 'email-verified',
      label: 'Email verified',
      value: yesNo(account.emailVerified),
    },
    {
      id: 'sign-in-methods',
      label: 'Sign-in methods',
      value: methods.length ? methods.join(', ') : 'None',
    },
    {
      id: 'last-sign-in-method',
      label: 'Last sign-in method',
      value: getSignInMethodLabel(account.lastLoginMethod),
    },
    {
      id: 'two-factor',
      label: 'Two-factor authentication',
      value: account.twoFactorEnabled ? 'On' : 'Off',
    },
    { id: 'passkey', label: 'Passkey', value: yesNo(account.hasPasskey) },
    {
      id: 'push',
      label: 'Push notifications',
      value: account.hasPushSubscription ? 'On' : 'Off',
    },
  ]
})
</script>
