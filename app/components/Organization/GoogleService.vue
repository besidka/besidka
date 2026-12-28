<template>
  <li
    class="grid grid-cols-[minmax(0,1fr)] gap-3 py-4 first:pt-0 last:pb-0"
    :data-testid="`organization-google-service-${service}`"
  >
    <div class="flex items-start gap-3">
      <div
        class="avatar mt-1 shrink-0"
        aria-hidden="true"
      >
        <div class="grid w-8 place-items-center rounded-full bg-base-200">
          <Icon
            :name="ICONS[service]"
            size="20"
          />
        </div>
      </div>
      <label
        class="flex min-w-0 grow cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid min-w-0 gap-1">
          <span class="font-bold">{{ title }}</span>
          <span class="text-sm text-base-content/70">
            {{ DESCRIPTIONS[service] }}
          </span>
          <span
            v-if="!isAvailable"
            class="text-sm text-base-content/70"
            :data-testid="`organization-google-unavailable-${service}`"
          >
            The site admin turned it off, so it does not work now.
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          :aria-label="`Members can use ${title}`"
          :checked="client.services[service]"
          :disabled="isDisabled"
          :data-testid="`organization-google-toggle-${service}`"
          @change="onToggle"
        >
      </label>
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <UiButton
        text="Tools"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop pointer-coarse:min-h-12"
        :aria-expanded="isOpen"
        :aria-label="`Tools of ${title}`"
        :disabled="isDisabled"
        :data-testid="`organization-google-tools-${service}`"
        @click="emit('toggleTools')"
      />
    </div>
    <OrganizationGoogleTools
      v-if="isOpen"
      :service="service"
      :client="client"
      :editor="editor"
      :is-locked="isLocked"
    />
  </li>
</template>
<script setup lang="ts">
import type { OrganizationGoogleClientItem } from '#shared/types/organization-google.d'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type { OrganizationGoogleEditor } from '~/composables/organization-google'
import {
  GOOGLE_CALENDAR_ICON,
  GOOGLE_DRIVE_ICON,
  GOOGLE_GMAIL_ICON,
} from '#shared/utils/google-brand-icons'
import { ORGANIZATION_GOOGLE_SERVICE_TITLES } from '#shared/utils/organization-google'

const ICONS: Readonly<Record<GoogleService, string>> = {
  drive: GOOGLE_DRIVE_ICON,
  gmail: GOOGLE_GMAIL_ICON,
  calendar: GOOGLE_CALENDAR_ICON,
}

const DESCRIPTIONS: Readonly<Record<GoogleService, string>> = {
  drive: 'Search the member\'s Google Drive and read what a search finds. '
    + 'Create files and folders, and rename or move the member\'s own.',
  gmail: 'Search and read the member\'s email, and write drafts. Besidka '
    + 'never sends mail.',
  calendar: 'List the member\'s events, check when they are busy and create '
    + 'one event at a time.',
}

const props = defineProps<{
  service: GoogleService
  client: OrganizationGoogleClientItem
  editor: OrganizationGoogleEditor
  isLocked: boolean
  isAvailable: boolean
  isOpen: boolean
}>()

const emit = defineEmits<{
  toggleTools: []
}>()

const title = computed<string>(() => {
  return ORGANIZATION_GOOGLE_SERVICE_TITLES[props.service]
})

const isDisabled = computed<boolean>(() => {
  return props.isLocked || props.editor.isPending.value
})

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const isOn = input.checked
  const isSaved = await props.editor.change(
    `/services/${props.service}`,
    'PUT',
    `${title.value} was not changed`,
    { isOn },
  )

  input.checked = props.client.services[props.service]

  if (isSaved) {
    useSuccessMessage(isOn
      ? `Members can use ${title.value}`
      : `Members cannot use ${title.value} any more`)
  }
}
</script>
