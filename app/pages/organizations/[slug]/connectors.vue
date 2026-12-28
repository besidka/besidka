<template>
  <OrganizationConnectorRuleCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationConnectorRequestsCard
    :editor="editor"
    :organization="organization"
    @added="showTools"
  />
  <OrganizationConnectorsCard
    ref="connectorsCard"
    v-model:open-panel="openPanel"
    :editor="editor"
    :organization="organization"
  />
  <OrganizationGoogleCard
    :editor="googleEditor"
    :organization="organization"
  />
  <OrganizationBlockedHostsCard
    :editor="editor"
    :organization="organization"
  />
  <OrganizationConnectorHistoryCard :organization="organization" />
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationConnectorOpenPanel } from '~/components/Organization/ConnectorsCard.vue'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const editor = useOrganizationConnectors(props.organization.slug)
const googleEditor = useOrganizationGoogle(props.organization.slug)
const connectorsCard = useTemplateRef<{ $el: HTMLElement }>('connectorsCard')
const openPanel = shallowRef<OrganizationConnectorOpenPanel | null>(null)

/** An approved connector goes on with the review of its tools. */
async function showTools(connectorId: string) {
  openPanel.value = { id: connectorId, panel: 'tools' }

  await nextTick()
  connectorsCard.value?.$el.scrollIntoView({ block: 'start' })
}
</script>
