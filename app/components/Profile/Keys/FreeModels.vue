<template>
  <div
    v-if="models.length && status !== 'unknown'"
    data-testid="key-free-models"
    class="mb-4 rounded-box bg-base-200/60 p-3"
  >
    <h3 class="flex items-center gap-2 text-sm font-medium">
      <Icon
        :name="status === 'saved' ? 'lucide:key-round' : 'lucide:banknote-x'"
        size="14"
        class="shrink-0"
        :class="{ 'text-success': status === 'missing' }"
      />
      {{ title }}
    </h3>
    <p
      data-testid="key-free-models-note"
      class="mt-1 text-xs opacity-70"
    >
      {{ note }}
    </p>
    <ul
      v-if="status === 'missing'"
      class="mt-3 grid gap-2 text-sm"
    >
      <li
        v-for="model in models"
        :key="model.key"
        class="flex items-baseline justify-between gap-3"
        data-testid="key-free-model"
      >
        <span class="min-w-0 wrap-anywhere">{{ model.name }}</span>
        <span
          class="shrink-0 text-xs"
          :class="model.isUsedUp ? 'text-warning' : 'opacity-70'"
        >
          {{ describeFreeTime(model) }}
        </span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { UserKeyStatus } from '~/composables/user-keys'
import type { FreeModelOfProvider } from '~/utils/free-models'

const props = defineProps<{
  models: FreeModelOfProvider[]
  status: UserKeyStatus
}>()

const { owner } = useKeyPlace()

const title = computed<string>(() => {
  if (props.status === 'missing') {
    return 'Free without a key'
  }

  return owner === 'organization'
    ? 'The organization\'s key pays now'
    : 'Your key pays now'
})

function joinNames(names: string[]): string {
  return new Intl.ListFormat('en-US', { type: 'conjunction' }).format(names)
}

const note = computed<string>(() => {
  const names = joinNames(props.models.map(({ name }) => name))

  if (props.status === 'saved') {
    return `Without a key here, Besidka pays for ${names}.`
  }

  if (props.models.every(({ isUsedUp }) => isUsedUp)) {
    return 'The free use of today is over. A key works right away.'
  }

  return owner === 'organization'
    ? 'Besidka pays for these models in chats of the organization. After you '
    + 'add a key, the key pays for them.'
    : 'Besidka pays for these models. After you add a key, your key pays '
      + 'for them.'
})
</script>
