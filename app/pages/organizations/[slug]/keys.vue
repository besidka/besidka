<template>
  <section
    aria-labelledby="organization-keys-heading"
    data-testid="organization-keys"
  >
    <div class="mb-4 grid gap-1 px-6">
      <h2
        id="organization-keys-heading"
        class="text-lg font-bold"
      >
        Keys of the organization
      </h2>
      <p class="text-sm text-base-content/70">
        Every member chats on these keys, and the organization pays the
        providers. Keys are encrypted and never shown again, not even to you.
      </p>
    </div>
    <ProfileKeysSections />
  </section>
  <OrganizationMemberKeysCard
    :place="place"
    :organization="organization"
  />
  <OrganizationSiteKeysCard
    v-if="place.keys.isSiteKeyAllowed.value !== null"
    :place="place"
    :organization="organization"
  />
  <OrganizationKeyHistoryCard :organization="organization" />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const place = provideOrganizationKeyPlace(props.organization.slug)
</script>
