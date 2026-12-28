<template>
  <li
    class="grid grid-cols-[minmax(0,1fr)] gap-3 py-4 first:pt-0 last:pb-0"
    :data-testid="`organization-connector-request-${request.id}`"
  >
    <div class="flex items-start gap-3">
      <ProfileConnectorsAvatar
        :title="request.title"
        :preset-id="request.presetId"
        class="mt-1 self-start"
      />
      <div class="grid min-w-0 grow gap-1">
        <span class="flex flex-wrap items-center gap-2">
          <span class="min-w-0 font-bold wrap-anywhere">
            {{ request.title }}
          </span>
          <span
            v-if="!request.isFromDirectory"
            class="badge badge-soft badge-warning badge-sm"
            :data-testid="`organization-connector-request-typed-${request.id}`"
          >
            Not in the directory
          </span>
        </span>
        <span
          class="text-sm wrap-anywhere text-base-content/70"
          :data-testid="`organization-connector-request-address-${request.id}`"
        >
          {{ request.address }}
        </span>
        <ul
          class="mt-1 grid gap-3"
          :aria-label="`Who asks for ${request.title}`"
        >
          <li
            v-for="person in visiblePeople"
            :key="person.id"
            class="grid gap-1 text-sm"
            :data-testid="`organization-connector-request-person-${person.id}`"
          >
            <span class="wrap-anywhere whitespace-pre-line">
              {{ person.reason }}
            </span>
            <span class="text-xs wrap-anywhere text-base-content/70">
              {{ person.name }},
              <AdminUserEmail :email="person.email" />,
              <UiLocalDate :value="person.requestedAt" />
            </span>
          </li>
        </ul>
      </div>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <UiButton
        text="Approve"
        size="sm"
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :aria-label="`Approve ${request.title}`"
        :disabled="isLocked"
        :data-testid="`organization-connector-request-approve-${request.id}`"
        @click="emit('approve')"
      />
      <UiButton
        text="Decline"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :aria-label="`Decline ${request.title}`"
        :disabled="isLocked"
        :data-testid="`organization-connector-request-decline-${request.id}`"
        @click="emit('decline')"
      />
      <UiButton
        v-if="hiddenCount > 0"
        :text="`Show ${hiddenCount} more`"
        size="sm"
        mode="default"
        ghost
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :aria-label="`Show ${hiddenCount} more people`"
        :data-testid="`organization-connector-request-more-${request.id}`"
        @click="isExpanded = true"
      />
    </div>
  </li>
</template>
<script setup lang="ts">
import type {
  OrganizationConnectorRequestItem,
  OrganizationConnectorRequestPerson,
} from '#shared/types/organization-connectors.d'

const VISIBLE_PEOPLE = 3

const props = defineProps<{
  request: OrganizationConnectorRequestItem
  isLocked: boolean
}>()

const emit = defineEmits<{
  approve: []
  decline: []
}>()

const isExpanded = shallowRef<boolean>(false)

const visiblePeople = computed<OrganizationConnectorRequestPerson[]>(() => {
  return isExpanded.value
    ? props.request.people
    : props.request.people.slice(0, VISIBLE_PEOPLE)
})

const hiddenCount = computed<number>(() => {
  return props.request.people.length - visiblePeople.value.length
})
</script>
