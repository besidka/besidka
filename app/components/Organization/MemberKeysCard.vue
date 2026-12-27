<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-member-keys"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Keys of members</h2>
      <p class="text-sm text-base-content/70">
        Members see which models work here and that the organization pays.
        They never see a key.
      </p>
    </div>
    <div
      v-if="place.keys.pending.value"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!place.keys.savedKeyProviderIds.value"
      message="The keys did not load."
      @retry="place.keys.refresh()"
    />
    <label
      v-else
      class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
    >
      <span class="grid gap-1">
        <span class="font-bold">Members can use their own keys</span>
        <span class="text-sm text-base-content/70">
          For a provider without a key of the organization, a member's own key
          works in their chats here, and that member pays.
        </span>
      </span>
      <input
        type="checkbox"
        class="toggle mt-1 shrink-0"
        data-testid="organization-member-keys-toggle"
        :checked="place.keys.isMemberKeyAllowed.value"
        :disabled="isPending || !organization.canUse"
        @change="onToggle"
      >
    </label>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { KeyPlace } from '~/composables/key-place'

const props = defineProps<{
  place: KeyPlace
  organization: OrganizationDetail
}>()

const { isPending, run } = useOrganizationChange()

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const isMemberKeyAllowed = input.checked
  const isSaved = await run(() => {
    return props.place.change(() => {
      return $fetch(props.place.apiPath, {
        method: 'PUT',
        body: { isMemberKeyAllowed },
      })
    })
  }, 'The setting was not saved')

  await props.place.keys.refresh()

  input.checked = props.place.keys.isMemberKeyAllowed.value

  if (isSaved) {
    useSuccessMessage(isMemberKeyAllowed
      ? 'Members can use their own keys here'
      : 'Chats here use only the keys of the organization')
  }
}
</script>
