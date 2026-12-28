<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-connectors"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Connectors</h2>
      <p class="text-sm text-base-content/70">
        Each member signs in to a connector once, with their own account. The
        tools of a new connector stay off until you review them. The same goes
        for a tool that its server adds or changes later.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!data"
      message="The connectors did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <p
        v-if="!data.connectors.length"
        class="text-sm text-base-content/70"
        data-testid="organization-connectors-empty"
      >
        {{ data.rule === 'listed'
          ? 'No connector yet, so members cannot use any here.'
          : 'No connector yet. Add one to set rules for its tools.' }}
      </p>
      <ul
        v-else
        class="grid divide-y divide-base-300"
      >
        <OrganizationConnectorRow
          v-for="connector in data.connectors"
          :key="connector.id"
          :connector="connector"
          :editor="editor"
          :organization="organization"
          :can-change="organization.canUse"
          :open-panel="openPanel?.id === connector.id
            ? openPanel.panel
            : null"
          @panel="togglePanel(connector.id, $event)"
        />
      </ul>
      <div v-if="data.connectors.length < MAX_ORGANIZATION_CONNECTORS">
        <UiButton
          text="Add connector"
          icon-name="lucide:plus"
          class="max-sm:btn-block"
          :disabled="editor.isPending.value || !organization.canUse"
          data-testid="organization-connector-add"
          @click="isAdding = true"
        />
      </div>
    </template>
    <LazyOrganizationConnectorAddDialog
      v-if="isAdding"
      :added-preset-ids="addedPresetIds"
      :is-busy="editor.isPending.value"
      @picked="add"
      @close="isAdding = false"
    />
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import { MAX_ORGANIZATION_CONNECTORS } from '#shared/utils/organization-connectors'

export type OrganizationConnectorPanel = 'tools' | 'people'

const props = defineProps<{
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const isAdding = shallowRef<boolean>(false)
const openPanel = shallowRef<{
  id: string
  panel: OrganizationConnectorPanel
} | null>(null)

const data = computed(() => props.editor.data.value)

const addedPresetIds = computed<ReadonlySet<string>>(() => {
  return new Set((data.value?.connectors ?? []).flatMap(({ presetId }) => {
    return presetId ? [presetId] : []
  }))
})

function togglePanel(id: string, panel: OrganizationConnectorPanel) {
  const isOpen = openPanel.value?.id === id && openPanel.value.panel === panel

  openPanel.value = isOpen ? null : { id, panel }
}

/** The tools of the new connector open at once, because they are all off. */
async function add(draft: ConnectorDraft) {
  const knownIds = new Set(data.value?.connectors.map(({ id }) => id))
  const isAdded = await props.editor.change(
    '',
    'POST',
    'The connector was not added',
    { ...draft },
  )

  if (!isAdded) {
    return
  }

  isAdding.value = false

  const added = data.value?.connectors.find(({ id }) => !knownIds.has(id))

  if (added) {
    openPanel.value = { id: added.id, panel: 'tools' }
    useSuccessMessage(
      `${added.title} is on the list`,
      'Review its tools, they are off until then.',
    )
  }
}
</script>
