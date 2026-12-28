<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-connector-rule"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">What members can use</h2>
      <p class="text-sm text-base-content/70">
        Members connect their own accounts. These rules count in the chats,
        voice chats and background tasks of this organization, never in the
        personal space.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The rule did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <div
        v-if="data.areConnectorsOff"
        role="status"
        class="alert alert-warning alert-soft"
        data-testid="organization-connectors-off"
      >
        <Icon
          name="lucide:triangle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          Connectors are off in this organization, so nobody can use one here.
          The
          <NuxtLink
            :to="`/organizations/${organization.slug}/features`"
            class="link"
          >
            Features page</NuxtLink>
          has the switch.
        </span>
      </div>
      <label
        class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid gap-1">
          <span class="font-bold">Only connectors from the list</span>
          <span class="text-sm text-base-content/70">
            Turn it off to allow every connector except blocked addresses.
            The rules of a connector on the list count in both cases.
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          data-testid="organization-connector-rule-toggle"
          :checked="data.rule === 'listed'"
          :disabled="editor.isPending.value || !organization.canUse"
          @change="onToggle"
        >
      </label>
      <p class="text-sm text-base-content/70">
        Gmail, Calendar and Drive have their own switch on the
        <NuxtLink
          :to="`/organizations/${organization.slug}/features`"
          class="link"
        >
          Features page</NuxtLink>.
      </p>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'

const props = defineProps<{
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const data = computed(() => props.editor.data.value)

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const rule = input.checked ? 'listed' : 'open'
  const isSaved = await props.editor.change(
    '/rule',
    'PUT',
    'The rule was not saved',
    { rule },
  )

  input.checked = data.value?.rule !== 'open'

  if (isSaved) {
    useSuccessMessage(rule === 'listed'
      ? 'Members can use only connectors from the list'
      : 'Members can use every connector except blocked ones')
  }
}
</script>
