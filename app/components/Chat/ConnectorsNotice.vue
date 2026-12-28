<template>
  <ul
    v-if="lines.length || consentConnectors.length || signInItems.length"
    class="
      flex flex-col gap-0.5 text-xs text-base-content/60
      [--block-trim-bottom:0.125rem] [--block-trim-top:0.125rem]
      has-[a]:[--block-trim-bottom:0.25rem]
      pointer-coarse:has-[a]:[--block-trim-bottom:0.5rem]
    "
    data-testid="connectors-notice"
  >
    <li
      v-for="line in lines"
      :key="line"
      class="flex items-start gap-1"
      data-testid="connectors-notice-line"
    >
      <Icon
        name="lucide:cable"
        size="12"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <span class="min-w-0 break-words">{{ line }}</span>
    </li>
    <li
      v-if="consentConnectors.length > 0"
      class="flex items-start gap-1"
      data-testid="connectors-notice-consent"
    >
      <Icon
        name="lucide:cable"
        size="12"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <div class="min-w-0">
        <p
          class="break-words"
          data-testid="connectors-notice-consent-text"
        >
          {{ buildConnectorConsentNotice(consentTitles) }}
        </p>
        <NuxtLink
          :to="buildConnectorConsentPath(consentIds)"
          class="
            btn btn-link btn-xs min-h-6 px-0 text-base-content/70
            pointer-coarse:-mt-2 pointer-coarse:min-h-12
            pointer-coarse:items-end pointer-coarse:pb-2
          "
          data-testid="connectors-notice-consent-link"
        >
          {{ CONNECTOR_CONSENT_ACTION_LABEL }}
        </NuxtLink>
      </div>
    </li>
    <li
      v-for="item in signInItems"
      :key="item.id"
      class="flex items-start gap-1"
      data-testid="connectors-notice-sign-in"
    >
      <Icon
        name="lucide:cable"
        size="12"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <div class="min-w-0">
        <p class="break-words">
          {{ item.title }} needs your sign-in before the model can use it.
        </p>
        <NuxtLink
          :to="buildConnectorSignInPath(item.id, { returnTo: route.path })"
          class="
            btn btn-link btn-xs min-h-6 px-0 text-base-content/70
            pointer-coarse:-mt-2 pointer-coarse:min-h-12
            pointer-coarse:items-end pointer-coarse:pb-2
          "
          :aria-label="`${CONNECTOR_SIGN_IN_ACTION_LABEL} to ${item.title}`"
          data-testid="connectors-notice-sign-in-link"
        >
          {{ CONNECTOR_SIGN_IN_ACTION_LABEL }}
        </NuxtLink>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { UIMessage } from 'ai'
import type { ConnectorPageItem } from '#shared/types/connectors.d'
import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'
import {
  CONNECTOR_CONSENT_ACTION_LABEL,
  buildConnectorConsentNotice,
  buildConnectorConsentPath,
} from '#shared/utils/connectors-consent'
import type { ConnectorSignInItem } from '#shared/utils/connector-sign-in'
import {
  CONNECTOR_SIGN_IN_ACTION_LABEL,
  getConnectorSignInItems,
} from '#shared/utils/connector-sign-in'
import type { ConnectorConsentItem } from '#shared/utils/connectors-consent'
import { getConnectorNoticeLines } from '#shared/utils/connectors-parts'

const {
  message,
  consentConnectors = [],
} = defineProps<{
  message: UIMessage
  consentConnectors?: ConnectorConsentItem[]
}>()

const route = useRoute()

const { data: library } = useNuxtData<{
  connectors: ConnectorPageItem[]
  organization: OrganizationConnectorNotice | null
}>(CONNECTORS_LIBRARY_KEY)

/** An old answer does not ask for a sign-in that is already there. */
const signInItems = computed<ConnectorSignInItem[]>(() => {
  const items = getConnectorSignInItems(message)

  if (!items.length || !library.value) {
    return items
  }

  const waitingIds = new Set(getWaitingConnectors(
    library.value.organization,
    library.value.connectors,
  ).map(({ id }) => id))

  return items.filter(({ id }) => waitingIds.has(id))
})

const lines = computed<string[]>(() => {
  return getConnectorNoticeLines(message)
})

const consentIds = computed<string[]>(() => {
  return consentConnectors.map(connector => connector.id)
})

const consentTitles = computed<string[]>(() => {
  return consentConnectors.map(connector => connector.title)
})
</script>
