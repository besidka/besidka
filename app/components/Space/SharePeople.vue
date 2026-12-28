<template>
  <div class="space-y-3">
    <ul
      v-if="people.length"
      class="grid gap-2"
      :aria-label="`People who can open this ${noun}`"
      data-testid="space-share-people"
    >
      <li
        v-for="person in people"
        :key="person.id"
        class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-box bg-base-200/60 px-3 py-2"
        :data-testid="`space-share-person-${person.id}`"
      >
        <div class="flex min-w-0 grow basis-40 flex-col">
          <span class="text-sm font-medium wrap-anywhere">
            {{ person.name }}
          </span>
          <span class="text-xs text-base-content/70">
            <AdminUserEmail :email="person.email" />
          </span>
        </div>
        <UiCountdownButton
          text="Remove"
          :action-text="`Removing ${person.name}`"
          size="sm"
          outline
          class="hitslop pointer-coarse:min-h-12"
          :disabled="isPending"
          :data-testid="`space-share-person-remove-${person.id}`"
          @confirm="emit('remove', person)"
        />
      </li>
    </ul>
    <form
      class="flex flex-wrap items-center gap-3"
      data-testid="space-share-add"
      @submit.prevent="emit('add')"
    >
      <input
        v-model="email"
        type="email"
        class="input input-sm w-full pointer-coarse:min-h-12 sm:w-72"
        aria-label="Email address of a member"
        placeholder="Email of a member"
        autocomplete="off"
        required
        :disabled="isPending || isOff"
        data-testid="space-share-add-email"
      >
      <button
        type="submit"
        class="btn btn-primary btn-sm hitslop normal-case pointer-coarse:min-h-12"
        :disabled="isPending || isAddDisabled || !email.trim()"
        data-testid="space-share-add-submit"
      >
        Add person
      </button>
    </form>
  </div>
</template>

<script setup lang="ts">
import type { SpaceSharePerson } from '#shared/types/space-sharing.d'
import type { SpaceShareKind } from '#shared/utils/space-sharing'

/** The chosen people of a share inside an organization. */
defineProps<{
  people: SpaceSharePerson[]
  noun: SpaceShareKind
  isPending: boolean
  isOff: boolean
  isAddDisabled: boolean
}>()

const email = defineModel<string>('email', { required: true })

const emit = defineEmits<{
  add: []
  remove: [person: SpaceSharePerson]
}>()
</script>
