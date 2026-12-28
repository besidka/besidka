<template>
  <label class="grid gap-1">
    <span class="text-sm font-bold">Who can use it</span>
    <select
      :key="selectKey"
      class="select select-sm w-full pointer-coarse:min-h-12 sm:w-80"
      :value="connector.access"
      :disabled="editor.isPending.value"
      data-testid="organization-connector-access"
      @change="onAccessChange"
    >
      <option value="everyone">Everyone</option>
      <option value="chosen">Chosen people</option>
    </select>
    <span class="text-xs opacity-70">
      {{ connector.access === 'everyone'
        ? 'Every member, also people who join later.'
        : `Only the people ${listPlace}. Owners and admins need a place on `
          + 'the list too.' }}
    </span>
  </label>
</template>

<script setup lang="ts">
import type { OrganizationConnectorItem } from '#shared/types/organization-connectors.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
  /** Where the list of the chosen people is, such as "below". */
  listPlace: string
}>()

/** A new key draws the select again with the saved choice. */
const selectKey = shallowRef<number>(0)

async function onAccessChange(event: Event) {
  const access = (event.target as HTMLSelectElement).value
  const isSaved = await props.editor.change(
    `/${props.connector.id}`,
    'PUT',
    'The setting was not saved',
    { access },
  )

  selectKey.value++

  if (isSaved) {
    useSuccessMessage(access === 'everyone'
      ? `Everyone can use ${props.connector.title}`
      : `Only chosen people can use ${props.connector.title}`)
  }
}
</script>
