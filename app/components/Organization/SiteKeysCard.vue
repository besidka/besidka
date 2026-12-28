<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-site-keys"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Free access</h2>
      <p class="text-sm text-base-content/70">
        This site can pay for some models. A key of the organization, or a
        member's own key, always comes first.
      </p>
    </div>
    <label
      class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
    >
      <span class="grid gap-1">
        <span class="font-bold">Chats can use the free models</span>
        <span class="text-sm text-base-content/70">
          Messages on a free model then go to its provider through the account
          of this site, not through an account of the organization.
        </span>
      </span>
      <input
        type="checkbox"
        class="toggle mt-1 shrink-0"
        data-testid="organization-site-keys-toggle"
        :checked="place.keys.isSiteKeyAllowed.value === true"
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
  const isSiteKeyAllowed = input.checked
  const isSaved = await run(() => {
    return props.place.change(() => {
      return $fetch(props.place.apiPath, {
        method: 'PUT',
        body: { isSiteKeyAllowed },
      })
    })
  }, 'The setting was not saved')

  await props.place.keys.refresh()

  input.checked = props.place.keys.isSiteKeyAllowed.value === true

  if (isSaved) {
    useSuccessMessage(isSiteKeyAllowed
      ? 'Chats here can use the free models'
      : 'Chats here no longer use the free models')
  }
}
</script>
