<template>
  <section
    class="grid gap-3"
    aria-labelledby="admin-user-legal-heading"
    data-testid="admin-user-legal"
  >
    <h3
      id="admin-user-legal-heading"
      class="font-medium"
    >
      Legal
    </h3>
    <dl class="grid gap-x-6 gap-y-3 @lg:grid-cols-2">
      <div
        v-for="row in rows"
        :key="row.id"
        class="grid gap-0.5"
      >
        <dt class="text-xs text-base-content/70">{{ row.label }}</dt>
        <dd
          class="text-sm break-words"
          :data-testid="`admin-user-legal-${row.id}`"
        >
          {{ row.value }}
        </dd>
      </div>
    </dl>
    <label class="flex items-center justify-between gap-3 pointer-coarse:min-h-12">
      <span class="grid gap-0.5">
        <span class="text-sm font-medium">Legal notice emails</span>
        <span class="text-xs text-base-content/70">
          {{ optOutHint }}
        </span>
      </span>
      <input
        type="checkbox"
        class="toggle"
        :checked="!legal.emailOptOutDay"
        :disabled="isSaving"
        aria-label="Send legal notice emails to this account"
        data-testid="admin-user-legal-emails"
        @change="toggleEmails"
      >
    </label>
    <div class="grid gap-1">
      <h4 class="text-xs text-base-content/70">Notice emails sent</h4>
      <ul
        v-if="legal.noticeEmails.length"
        class="grid gap-1 text-sm"
        data-testid="admin-user-legal-notice-emails"
      >
        <li
          v-for="email in legal.noticeEmails"
          :key="email.noticeId"
          class="flex flex-wrap items-center justify-between gap-2"
        >
          <code class="text-xs break-all">{{ email.noticeId }}</code>
          <span class="flex items-center gap-2">
            <span
              class="badge badge-soft badge-sm"
              :class="DELIVERY_BADGE_CLASS[email.status]"
            >
              {{ email.status }}
            </span>
            <span class="tabular-nums text-base-content/70">
              {{ email.day ?? '' }}
            </span>
          </span>
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        No notice email was sent to this account.
      </p>
    </div>
    <div class="grid gap-1">
      <h4 class="text-xs text-base-content/70">Notice banners closed</h4>
      <ul
        v-if="legal.dismissedNoticeIds.length"
        class="flex flex-wrap gap-2"
        data-testid="admin-user-legal-dismissed"
      >
        <li
          v-for="noticeId in legal.dismissedNoticeIds"
          :key="noticeId"
          class="badge badge-soft badge-sm"
        >
          {{ noticeId }}
        </li>
      </ul>
      <p
        v-else
        class="text-sm text-base-content/70"
      >
        None closed yet.
      </p>
    </div>
  </section>
</template>
<script setup lang="ts">
import type {
  AdminUserConsents,
  AdminUserLegal,
} from '#shared/types/admin-users.d'
import { parseError } from 'evlog'

const props = defineProps<{
  userId: number
  consents: AdminUserConsents
  legal: AdminUserLegal
}>()

const emit = defineEmits<{
  changed: []
}>()

const SENSITIVE_CONSENT_LABELS = {
  given: 'Given',
  withdrawn: 'Withdrawn',
  none: 'Not asked',
} as const

const DELIVERY_BADGE_CLASS = {
  sent: 'badge-success',
  sending: 'badge-info',
  failed: 'badge-error',
  skipped: '',
} as const

const isSaving = shallowRef<boolean>(false)

const rows = computed(() => {
  const { consents } = props

  return [
    {
      id: 'terms',
      label: 'Terms and Privacy Policy accepted',
      value: consents.termsVersion
        ? `Version ${consents.termsVersion}, `
        + `${consents.termsAcceptedDay ?? 'day unknown'}`
        : 'Not yet',
    },
    {
      id: 'age',
      label: 'Age confirmed',
      value: consents.ageConfirmed ? 'Yes' : 'No',
    },
    {
      id: 'sensitive-consent',
      label: 'Sensitive information consent',
      value: SENSITIVE_CONSENT_LABELS[consents.sensitiveConsent],
    },
  ]
})

const optOutHint = computed<string>(() => {
  if (props.legal.emailOptOutDay) {
    return `Off since ${props.legal.emailOptOutDay}. The account still sees `
      + 'the notice banner in the app.'
  }

  return 'Gets an email for every legal notice you approve.'
})

async function toggleEmails() {
  isSaving.value = true

  try {
    if (props.legal.emailOptOutDay) {
      await withAdminStepUp(() => {
        return $fetch(`/api/v1/admin/legal/opt-outs/${props.userId}/remove`, {
          method: 'POST',
        })
      })
      useSuccessMessage('Legal notice emails are on for this account')
    } else {
      await withAdminStepUp(() => {
        return $fetch('/api/v1/admin/legal/opt-outs', {
          method: 'POST',
          body: { userId: props.userId },
        })
      })
      useSuccessMessage('Legal notice emails are off for this account')
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to change legal notice emails',
      parsedException.why,
    )
  } finally {
    isSaving.value = false
    emit('changed')
  }
}
</script>
