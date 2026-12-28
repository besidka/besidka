<template>
  <span
    v-if="action === 'added' || action === 'requested'"
    class="badge badge-soft badge-sm relative z-10 shrink-0 gap-1"
    :class="action === 'added' ? 'badge-success' : 'badge-warning'"
    :data-testid="`connector-directory-${action}`"
  >
    <Icon
      :name="action === 'added' ? 'lucide:check' : 'lucide:clock'"
      size="12"
      aria-hidden="true"
    />
    {{ action === 'added' ? 'Added' : 'Requested' }}
  </span>
  <button
    v-else-if="action === 'request' || action === 'sign-in'"
    type="button"
    class="btn btn-primary btn-sm hitslop relative z-10 shrink-0 min-h-11 sm:min-h-8"
    :aria-label="action === 'request'
      ? `Request ${item.title}`
      : `Sign in to ${item.title}`"
    :data-testid="`connector-directory-${action}`"
    @click="run"
  >
    {{ action === 'request' ? 'Request' : 'Sign in' }}
  </button>
</template>

<script setup lang="ts">
import type { ConnectorDirectoryItem } from '#shared/types/connectors.d'

/**
 * The button or the state of a directory entry in the space of an
 * organization, on its card and in its panel.
 */
const props = defineProps<{
  item: ConnectorDirectoryItem
  action: DirectoryAction
}>()

const actions = useConnectorDirectoryActions()

function run() {
  if (props.action === 'request') {
    actions.ask(props.item)

    return
  }

  actions.signIn(props.item)
}
</script>
