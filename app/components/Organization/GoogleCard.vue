<template>
  <section
    class="bubble grid grid-cols-[minmax(0,1fr)] gap-4 p-6"
    data-testid="organization-google"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Google</h2>
      <p class="text-sm text-base-content/70">
        Set up Google once. Each member then connects their own work account
        and reaches only what that account can open. Nobody here can read the
        mail or files of another member through Besidka.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="grid gap-2"
      aria-hidden="true"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!data"
      message="The Google client did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <div
        v-if="data.isGoogleOff"
        role="status"
        class="alert alert-warning alert-soft"
        data-testid="organization-google-off"
      >
        <Icon
          name="lucide:triangle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          Google is off in this organization, so nobody can use it here. The
          <NuxtLink
            :to="`/organizations/${organization.slug}/features`"
            class="link"
          >
            Features page</NuxtLink>
          has the switch.
        </span>
      </div>
      <div
        v-else-if="problem"
        role="status"
        class="alert alert-warning alert-soft"
        data-testid="organization-google-problem"
      >
        <Icon
          name="lucide:triangle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>{{ problem }}</span>
      </div>
      <OrganizationGoogleClient
        :editor="editor"
        :google="data"
        :is-locked="!organization.canUse"
      />
      <ul
        v-if="data.client"
        class="grid grid-cols-[minmax(0,1fr)] divide-y divide-base-300 border-t border-base-300 pt-4"
        data-testid="organization-google-services"
      >
        <OrganizationGoogleService
          v-for="service in GOOGLE_SERVICES"
          :key="service"
          :service="service"
          :client="data.client"
          :editor="editor"
          :is-locked="!organization.canUse"
          :is-available="data.isGoogleOff || data.available[service]"
          :is-open="openService === service"
          @toggle-tools="toggleTools(service)"
        />
      </ul>
      <div
        v-if="data.client"
        class="grid gap-1 text-sm text-base-content/70"
        data-testid="organization-google-notes"
      >
        <p v-if="asked">
          Google asks each member for: {{ asked }}. A member who is connected
          already sees "Add access" when you turn on more.
        </p>
        <p>{{ ORGANIZATION_GOOGLE_DRIVE_LIMIT }}</p>
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type { OrganizationGoogleEditor } from '~/composables/organization-google'
import { getGoogleByoGuideScopeGroups } from '#shared/utils/google-byo-guide'
import { GOOGLE_SERVICES } from '#shared/utils/google-tool-catalog'
import {
  ORGANIZATION_GOOGLE_DRIVE_LIMIT,
  getOrganizationGoogleCapabilities,
} from '#shared/utils/organization-google'

const props = defineProps<{
  editor: OrganizationGoogleEditor
  organization: OrganizationDetail
}>()

const openService = shallowRef<GoogleService | null>(null)

const data = computed(() => props.editor.data.value)

const problem = computed<string>(() => {
  if (data.value?.client?.isRejected) {
    return 'Google does not accept this client any more, so members cannot '
      + 'use Google here. Check it in Google Cloud, then replace it.'
  }

  return data.value && !data.value.available.drive
    ? 'The site admin turned Google off, so nobody can use it now. Your '
    + 'settings stay.'
    : ''
})

/** What the consent page of Google lists for a member. */
const asked = computed<string>(() => {
  const capabilities = data.value?.client
    ? getOrganizationGoogleCapabilities(data.value.client)
    : []

  return getGoogleByoGuideScopeGroups()
    .filter(({ capability }) => capabilities.includes(capability))
    .map(({ label }) => label)
    .join('; ')
})

function toggleTools(service: GoogleService) {
  openService.value = openService.value === service ? null : service
}
</script>
