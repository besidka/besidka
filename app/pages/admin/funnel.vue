<template>
  <div class="grid gap-6">
    <label class="grid gap-1 sm:max-w-xs">
      <span class="text-sm font-medium">Period</span>
      <select
        v-model="days"
        class="select w-full"
        data-testid="admin-funnel-window"
      >
        <option
          v-for="option in windowOptions"
          :key="option.days"
          :value="option.days"
        >
          {{ option.label }}
        </option>
      </select>
    </label>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div
        v-for="index in 5"
        :key="index"
        class="skeleton skeleton--default h-12 w-full"
      />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
    >
      <span>The funnel did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        @click="refresh()"
      />
    </div>
    <template v-else>
      <section
        class="bubble rounded-box grid gap-4 p-6"
        data-testid="admin-funnel"
      >
        <h2 class="text-lg font-bold">New users</h2>
        <ul
          class="grid gap-4"
          data-testid="admin-funnel-steps"
        >
          <li
            v-for="step in funnelSteps"
            :key="step.id"
            class="grid gap-2"
            :data-testid="`admin-funnel-step-${step.id}`"
          >
            <div class="flex items-center gap-2 text-sm">
              <Icon
                :name="step.icon"
                size="16"
                aria-hidden="true"
              />
              <span class="font-medium">{{ step.label }}</span>
              <span class="ml-auto tabular-nums">
                {{ step.count }}
                <span class="text-base-content/70">
                  · {{ step.percent }}%
                </span>
              </span>
            </div>
            <progress
              class="progress w-full"
              :class="step.tone"
              :value="step.percent"
              max="100"
              :aria-label="`${step.label}: ${step.percent}%`"
            />
          </li>
        </ul>
        <p class="text-xs text-base-content/70">
          People who signed up in this period, and how many of them reached
          each step at any time since. "Tried to send" counts everyone with
          a sent message, a reply or a recorded attempt. "Added a key"
          includes keys the provider rejected. The two failure rows are not
          funnel steps, and they are recorded from December 9, 2026.
        </p>
      </section>
      <section
        class="bubble rounded-box grid gap-4 p-6"
        data-testid="admin-funnel-failures"
      >
        <h2 class="text-lg font-bold">
          Why first sends and key checks failed
        </h2>
        <p
          v-if="!data.failureReasons.length"
          class="text-sm text-base-content/70"
          data-testid="admin-funnel-reasons-empty"
        >
          No failures recorded in this period.
        </p>
        <div
          v-else
          class="overflow-x-auto"
        >
          <table
            class="table table-sm"
            data-testid="admin-funnel-reasons"
          >
            <thead>
              <tr>
                <th>Step</th>
                <th>Provider</th>
                <th>Reason</th>
                <th class="text-right">
                  People
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="reason in data.failureReasons"
                :key="`${reason.event}-${reason.provider}-${reason.reason}`"
              >
                <td>
                  {{ reason.event === 'key_check_failed'
                    ? 'Key check'
                    : 'First send' }}
                </td>
                <td>{{ reason.provider }}</td>
                <td><code class="text-xs">{{ reason.reason }}</code></td>
                <td class="text-right tabular-nums">
                  {{ reason.count }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
<script setup lang="ts">
type FunnelDays = 7 | 30

interface FunnelStepView {
  id: string
  label: string
  icon: string
  tone: string
  count: number
  percent: number
}

definePageMeta({
  layout: 'admin',
  middleware: ['admin'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Funnel · Admin',
  robots: 'noindex, nofollow',
})

const windowOptions: { days: FunnelDays, label: string }[] = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
]

const stepMeta: Record<string, Omit<FunnelStepView, 'id' | 'count' | 'percent'>> = {
  signed_up: {
    label: 'Signed up',
    icon: 'lucide:user-plus',
    tone: 'progress-primary',
  },
  key_added: {
    label: 'Added a key',
    icon: 'lucide:key-round',
    tone: 'progress-primary',
  },
  send_attempted: {
    label: 'Tried to send',
    icon: 'lucide:send',
    tone: 'progress-primary',
  },
  replied: {
    label: 'Got a reply',
    icon: 'lucide:message-circle-check',
    tone: 'progress-success',
  },
  send_failed: {
    label: 'First send failed',
    icon: 'lucide:message-circle-x',
    tone: 'progress-error',
  },
  key_check_failed: {
    label: 'Key check failed',
    icon: 'lucide:key-square',
    tone: 'progress-error',
  },
}

const days = shallowRef<FunnelDays>(30)

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/funnel',
  { query: { days } },
)

const funnelSteps = computed<FunnelStepView[]>(() => {
  const steps = data.value?.steps ?? []
  const signedUp = steps.find((step) => {
    return step.id === 'signed_up'
  })?.count ?? 0

  return steps.map((step) => {
    const meta = stepMeta[step.id]

    return {
      id: step.id,
      label: meta?.label ?? step.id,
      icon: meta?.icon ?? 'lucide:circle',
      tone: meta?.tone ?? 'progress-primary',
      count: step.count,
      percent: signedUp ? Math.round(step.count / signedUp * 100) : 0,
    }
  })
})
</script>
