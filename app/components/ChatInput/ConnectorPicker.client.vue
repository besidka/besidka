<template>
  <Teleport to="body">
    <dialog
      ref="dialogRef"
      class="js-connector-picker modal modal-bottom sm:modal-middle"
      :aria-labelledby="headingId"
      data-testid="connector-picker-dialog"
      @close="onDialogClose"
    >
      <div
        ref="boxRef"
        tabindex="-1"
        autofocus
        class="modal-box sheet-safe-padding flex max-w-2xl flex-col outline-none max-sm:h-[85dvh] sm:max-h-[80dvh]"
      >
        <div class="mb-4 flex shrink-0 items-start justify-between gap-3">
          <div>
            <h3
              :id="headingId"
              class="text-lg font-bold"
            >
              Connectors
            </h3>
            <p class="mt-1 text-sm text-base-content/70">
              Choose which connected services the model can use in this
              chat
            </p>
          </div>
          <button
            type="button"
            class="btn btn-sm btn-circle btn-ghost"
            aria-label="Close"
            data-testid="connector-picker-close"
            @click="close"
          >
            <Icon
              name="lucide:x"
              size="18"
            />
          </button>
        </div>

        <div
          class="mb-3 flex shrink-0 flex-wrap gap-2"
          data-testid="connector-picker-actions"
        >
          <NuxtLink
            v-if="isRegistryAvailable"
            to="/chats/connectors?tab=discover"
            class="btn btn-sm min-h-11 sm:min-h-8"
            data-testid="connector-picker-browse"
            @click="close"
          >
            <Icon
              name="lucide:search"
              size="16"
              aria-hidden="true"
            />
            Browse connectors
          </NuxtLink>
          <NuxtLink
            to="/chats/connectors"
            class="btn btn-sm min-h-11 sm:min-h-8"
            data-testid="connector-picker-manage"
            @click="close"
          >
            <Icon
              name="lucide:settings-2"
              size="16"
              aria-hidden="true"
            />
            Manage connectors
          </NuxtLink>
        </div>

        <div
          v-if="manualItems.length >= 2"
          class="mb-3 flex shrink-0 flex-wrap items-center gap-2"
          data-testid="connector-picker-bulk"
        >
          <button
            type="button"
            class="btn btn-sm min-h-11 sm:min-h-8"
            :disabled="isSaving || !canTurnAllOn"
            data-testid="connector-picker-turn-all-on"
            @click="turnAllOn"
          >
            Turn all on
          </button>
          <button
            type="button"
            class="btn btn-sm min-h-11 sm:min-h-8"
            :disabled="isSaving || !canTurnAllOff"
            data-testid="connector-picker-turn-all-off"
            @click="turnAllOff"
          >
            Turn all off
          </button>
          <p
            class="sr-only"
            role="status"
            aria-live="polite"
          >
            {{ bulkNotice }}
          </p>
          <p
            v-if="bulkNotice"
            class="w-full text-xs text-warning"
            aria-hidden="true"
            data-testid="connector-picker-bulk-notice"
          >
            {{ bulkNotice }}
          </p>
        </div>

        <div class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-box border border-base-200">
          <div
            class="scroll-list min-h-0 flex-1"
            data-testid="connector-picker-list-scroll"
          >
            <label
              v-if="besidka"
              class="flex w-full items-center gap-3 rounded-box px-3 py-2 hover:bg-base-200 max-sm:min-h-11"
              :class="besidka.isSaving ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'"
              data-testid="connector-picker-besidka"
            >
              <span
                class="bubble grid size-8 shrink-0 place-items-center rounded-full bg-base-100 dark:bg-base-content/50 text-text dark:text-base-100 shadow-none"
                data-testid="connector-picker-besidka-logo"
                aria-hidden="true"
              >
                <Logo
                  short
                  class="size-5"
                />
              </span>
              <span class="flex min-w-0 grow flex-col">
                <span class="truncate text-sm font-medium">
                  Besidka
                </span>
                <span class="truncate text-xs text-base-content/60">
                  Your chats, projects, files and settings
                </span>
              </span>
              <input
                type="checkbox"
                class="toggle toggle-sm toggle-accent shrink-0"
                role="switch"
                :checked="besidka.enabled"
                :disabled="besidka.isSaving"
                aria-label="Use Besidka tools in this chat"
                data-testid="connector-picker-toggle-besidka"
                @change="emit('toggle-besidka')"
              >
            </label>
            <div
              v-if="googleRows.length"
              role="group"
              aria-label="Google"
              data-testid="connector-picker-google"
            >
              <ChatInputToolsMenuInfoNote
                v-if="googleChoiceState === 'error'"
                class="mx-3 mb-1 flex items-center gap-2"
                data-testid="connector-picker-google-error"
              >
                <span class="grow">
                  Could not load this chat's Google choice.
                </span>
                <button
                  type="button"
                  class="btn btn-xs shrink-0 pointer-coarse:min-h-12"
                  data-testid="connector-picker-google-retry"
                  @click="emit('retry-google')"
                >
                  Try again
                </button>
              </ChatInputToolsMenuInfoNote>
              <ChatInputConnectorPickerGoogleNotice
                v-if="googleNoticeRow?.reasonNote"
                :note="googleNoticeRow.reasonNote"
                :actions="googleNoticeRow.reasonActions"
                @navigate="close"
                @choose-model="emit('choose-model')"
              />
              <ChatInputConnectorPickerGoogleRow
                v-for="row in googleRows"
                :key="row.entryId"
                :row="row"
                :is-saving="googleSavingServices.includes(row.service)"
                :choice-state="googleChoiceState"
                @toggle="emit('toggle-google', $event)"
                @navigate="close"
              />
              <p
                class="sr-only"
                role="status"
                aria-live="polite"
                data-testid="connector-picker-google-status"
              >
                {{ googleAnnouncement }}
              </p>
            </div>
            <ul
              v-if="items.length"
              class="grid grid-cols-[minmax(0,1fr)] gap-0.5"
              data-testid="connector-picker-list"
            >
              <li
                v-for="item in items"
                :key="item.id"
              >
                <label
                  class="flex w-full items-center gap-3 rounded-box px-3 py-2 hover:bg-base-200 max-sm:min-h-11"
                  :class="getRowClass(item)"
                >
                  <ProfileConnectorsAvatar
                    :title="item.title"
                    :connector-id="item.id"
                    :preset-id="item.presetId"
                    :is-icon-available="item.isIconAvailable"
                  />
                  <span class="flex min-w-0 grow flex-col">
                    <span class="truncate text-sm font-medium">
                      {{ item.title }}
                    </span>
                    <span
                      class="truncate text-xs text-base-content/60"
                      :data-testid="`connector-picker-mode-${item.slug}`"
                    >
                      {{ getRowText(item) }}
                    </span>
                  </span>
                  <span
                    v-if="item.status === 'drifted' && !item.needsConsent"
                    class="badge badge-soft badge-warning badge-sm shrink-0"
                    :data-testid="`connector-picker-drifted-${item.slug}`"
                  >
                    Tools changed
                  </span>
                  <NuxtLink
                    v-if="item.needsConsent && !item.isWaitingForAdmin"
                    :to="`/chats/connectors?connector=${item.id}`"
                    class="btn btn-sm hitslop min-h-11 shrink-0 sm:min-h-8"
                    :data-testid="`connector-picker-consent-${item.slug}`"
                    @click="close"
                  >
                    Review consent
                  </NuxtLink>
                  <input
                    type="checkbox"
                    class="toggle toggle-sm toggle-accent shrink-0"
                    role="switch"
                    :checked="isSelected(item)"
                    :disabled="isRowDisabled(item)"
                    :aria-label="`Use ${item.title} in this chat`"
                    :data-testid="`connector-picker-toggle-${item.slug}`"
                    @change="onToggle(item.id)"
                  >
                </label>
              </li>
            </ul>
            <div
              v-if="waitingItems.length"
              :class="{ 'mt-2': items.length }"
              data-testid="connector-picker-waiting-group"
            >
              <p
                class="px-3 pt-2 pb-1 text-xs font-semibold uppercase text-base-content/70"
                aria-hidden="true"
              >
                Needs your sign-in
              </p>
              <ul class="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                <li
                  v-for="item in waitingItems"
                  :key="item.id"
                  class="flex w-full items-center gap-3 rounded-box px-3 py-2 hover:bg-base-200 max-sm:min-h-11"
                  :data-testid="`connector-picker-waiting-${item.id}`"
                >
                  <ProfileConnectorsAvatar
                    :title="item.title"
                    :connector-id="item.connectionId"
                    :preset-id="item.presetId"
                  />
                  <span class="flex min-w-0 grow flex-col">
                    <span class="truncate text-sm font-medium">
                      {{ item.title }}
                    </span>
                    <span class="truncate text-xs text-base-content/60">
                      {{ item.host }}
                    </span>
                  </span>
                  <NuxtLink
                    :to="buildConnectorSignInPath(item.id, {
                      returnTo: route.path,
                    })"
                    class="btn btn-sm hitslop min-h-11 shrink-0 sm:min-h-8"
                    :aria-label="`Sign in to ${item.title}`"
                    :data-testid="`connector-picker-sign-in-${item.id}`"
                    @click="close"
                  >
                    Sign in
                  </NuxtLink>
                </li>
              </ul>
            </div>
            <div
              v-if="disabledItems.length"
              :class="{ 'mt-2': items.length || waitingItems.length }"
              data-testid="connector-picker-disabled-group"
            >
              <p
                class="px-3 pt-2 pb-1 text-xs font-semibold uppercase text-base-content/70"
                aria-hidden="true"
              >
                Not turned on
              </p>
              <ul class="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                <li
                  v-for="item in disabledItems"
                  :key="item.id"
                >
                  <component
                    :is="item.block ? 'div' : 'label'"
                    class="flex w-full items-center gap-3 rounded-box px-3 py-2 hover:bg-base-200 max-sm:min-h-11"
                    :class="!item.block && isSaving
                      ? 'cursor-not-allowed opacity-60'
                      : !item.block && 'cursor-pointer'
                    "
                  >
                    <ProfileConnectorsAvatar
                      :title="item.title"
                      :connector-id="item.id"
                      :preset-id="item.presetId"
                      :is-icon-available="item.isIconAvailable"
                    />
                    <span class="flex min-w-0 grow flex-col">
                      <span class="truncate text-sm font-medium">
                        {{ item.title }}
                      </span>
                      <span
                        class="truncate text-xs text-base-content/60"
                        :data-testid="`connector-picker-mode-${item.slug}`"
                      >
                        {{ item.block === 'admin'
                          ? WAITING_TEXT
                          : `${item.host} · ${getModeLabel(item)}` }}
                      </span>
                    </span>
                    <NuxtLink
                      v-if="item.block && item.block !== 'admin'"
                      :to="`/chats/connectors?connector=${item.id}`"
                      class="btn btn-sm min-h-11 shrink-0 sm:min-h-8"
                      :data-testid="`connector-picker-review-${item.slug}`"
                      @click="close"
                    >
                      {{ item.block === 'review' ? 'Review tools' : 'Connect' }}
                    </NuxtLink>
                    <input
                      v-else-if="!item.block"
                      type="checkbox"
                      class="toggle toggle-sm toggle-accent shrink-0"
                      role="switch"
                      :checked="false"
                      :disabled="isSaving"
                      :aria-label="`Turn on ${item.title}`"
                      :data-testid="`connector-picker-toggle-${item.slug}`"
                      @change="onEnable($event, item.id)"
                    >
                  </component>
                </li>
              </ul>
            </div>
            <div
              v-if="refusedItems.length"
              :class="{
                'mt-2': items.length
                  || waitingItems.length
                  || disabledItems.length,
              }"
              data-testid="connector-picker-refused-group"
            >
              <p
                class="px-3 pt-2 pb-1 text-xs font-semibold uppercase text-base-content/70"
                aria-hidden="true"
              >
                Not allowed here
              </p>
              <ul class="grid grid-cols-[minmax(0,1fr)] gap-0.5">
                <li
                  v-for="item in refusedItems"
                  :key="item.id"
                  class="flex w-full items-center gap-3 rounded-box px-3 py-2 max-sm:min-h-11"
                  :data-testid="`connector-picker-refused-${item.slug}`"
                >
                  <ProfileConnectorsAvatar
                    :title="item.title"
                    :connector-id="item.id"
                    :preset-id="item.presetId"
                    :is-icon-available="item.isIconAvailable"
                  />
                  <span class="flex min-w-0 grow flex-col">
                    <span class="truncate text-sm font-medium">
                      {{ item.title }}
                    </span>
                    <span class="text-xs wrap-anywhere text-base-content/60">
                      {{ item.reason }}
                    </span>
                  </span>
                </li>
              </ul>
            </div>
            <div
              v-if="!hasAnyItem && !isLoaded"
              class="grid gap-2 p-2"
              aria-hidden="true"
              data-testid="connector-picker-skeleton"
            >
              <div class="skeleton skeleton--default h-10 w-full rounded-box" />
              <div class="skeleton skeleton--default h-10 w-full rounded-box" />
            </div>
            <div
              v-else-if="!hasAnyItem"
              class="px-6 py-10 text-center"
              data-testid="connector-picker-empty"
            >
              <Icon
                name="lucide:cable"
                size="36"
                class="mx-auto mb-3 opacity-60"
              />
              <p class="font-medium">
                No connectors yet
              </p>
              <p class="mt-1 text-sm text-base-content/70">
                Add a connector, then turn it on here.
              </p>
              <NuxtLink
                to="/chats/connectors?add=presets"
                class="btn btn-primary btn-sm mt-4 min-h-11 sm:min-h-8"
                data-testid="connector-picker-add"
                @click="close"
              >
                Add a connector
              </NuxtLink>
            </div>
          </div>
        </div>
        <p
          v-if="hasAutoItem"
          class="mt-3 shrink-0 text-xs text-base-content/60"
          data-testid="connector-picker-auto-hint"
        >
          Auto connectors are available in every chat. The model uses them
          when a request needs them.
        </p>
        <p
          class="mt-3 shrink-0 text-xs"
          :class="isAtLimit ? 'text-warning' : 'text-base-content/60'"
          data-testid="connector-picker-limit-hint"
        >
          {{ limitHint }}
        </p>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button aria-label="Close">
          close
        </button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import {
  CONNECTOR_TOOL_MODE_LABELS,
  CONNECTORS_PER_SEND,
} from '#shared/utils/connectors-policy'
import type { OrganizationListedConnector } from '#shared/types/organization-connectors.d'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import { planTurnAllOn } from '~/composables/composer-connectors'
import type {
  ComposerGoogleRow,
  GoogleChoiceState,
} from '~/composables/composer-google-tools'
import type {
  ComposerConnectorItem,
  ComposerDisabledConnectorItem,
  ComposerRefusedConnectorItem,
} from '~/composables/composer-connectors'

const WAITING_TEXT = 'Waits for an admin of your organization'

const props = withDefaults(defineProps<{
  items: ComposerConnectorItem[]
  disabledItems?: ComposerDisabledConnectorItem[]
  refusedItems?: ComposerRefusedConnectorItem[]
  /** Of the organization, without a sign-in of this person. */
  waitingItems?: OrganizationListedConnector[]
  selectedIds: string[]
  offIds?: string[]
  isAtLimit: boolean
  isSaving: boolean
  besidka?: { enabled: boolean, isSaving: boolean } | null
  googleRows?: ComposerGoogleRow[]
  googleSavingServices?: GoogleService[]
  googleChoiceState?: GoogleChoiceState
  googleAnnouncement?: string
  isLoaded?: boolean
  isRegistryAvailable?: boolean
}>(), {
  disabledItems: () => [],
  refusedItems: () => [],
  waitingItems: () => [],
  offIds: () => [],
  besidka: null,
  googleRows: () => [],
  googleSavingServices: () => [],
  googleChoiceState: 'ready',
  googleAnnouncement: '',
  isLoaded: true,
  isRegistryAvailable: false,
})

const emit = defineEmits<{
  'toggle': [connectorId: string]
  'enable': [connectorId: string]
  'set-all': [connectorIds: string[]]
  'toggle-besidka': []
  'toggle-google': [service: GoogleService]
  'retry-google': []
  'choose-model': []
}>()

const isOpen = defineModel<boolean>('open', { default: false })

const DIALOG_READY_TIMEOUT_MS = 1000

const route = useRoute()
const headingId = useId()
const dialogRef = useTemplateRef<HTMLDialogElement>('dialogRef')
const boxRef = useTemplateRef<HTMLDivElement>('boxRef')

const bulkNotice = shallowRef<string>('')

const manualItems = computed<ComposerConnectorItem[]>(() => {
  return props.items.filter(item => item.toolMode === 'manual')
})

const hasAnyItem = computed<boolean>(() => {
  return props.items.length > 0
    || props.disabledItems.length > 0
    || props.refusedItems.length > 0
    || props.waitingItems.length > 0
})

const itemIds = computed<string[]>(() => {
  return manualItems.value.map(item => item.id)
})

const turnOnIds = computed<string[]>(() => {
  return manualItems.value
    .filter(item => !item.needsConsent || isSelected(item))
    .map(item => item.id)
})

const hasAutoItem = computed<boolean>(() => {
  return props.items.some(item => item.toolMode === 'auto')
})

const manualCapacity = computed<number>(() => {
  const alwaysOnAvailableCount = props.items.filter((item) => {
    return item.toolMode === 'always-on' && !props.offIds.includes(item.id)
  }).length

  return Math.max(0, CONNECTORS_PER_SEND - alwaysOnAvailableCount)
})

const selectedItemCount = computed<number>(() => {
  return itemIds.value.filter(id => props.selectedIds.includes(id)).length
})

const canTurnAllOn = computed<boolean>(() => {
  return planTurnAllOn(
    turnOnIds.value,
    props.selectedIds,
    manualCapacity.value,
  ).ids.length > selectedItemCount.value
})

const canTurnAllOff = computed<boolean>(() => {
  return selectedItemCount.value > 0
})

const googleNoticeRow = computed<ComposerGoogleRow | null>(() => {
  return props.googleRows.find(row => row.reasonNote !== null) ?? null
})

const limitHint = computed<string>(() => {
  if (props.isAtLimit) {
    return `${CONNECTORS_PER_SEND} connectors are on. Turn one off to use `
      + 'another.'
  }

  return `A message can use up to ${CONNECTORS_PER_SEND} connectors, Auto `
    + 'ones included'
})

function turnAllOn() {
  const plan = planTurnAllOn(
    turnOnIds.value,
    props.selectedIds,
    manualCapacity.value,
  )

  bulkNotice.value = plan.skippedCount > 0
    ? `${plan.ids.length} of ${manualItems.value.length} are on. At most `
    + `${manualCapacity.value} can be on at once.`
    : ''
  emit('set-all', plan.ids)
}

function turnAllOff() {
  bulkNotice.value = ''
  emit('set-all', [])
}

function onToggle(connectorId: string) {
  bulkNotice.value = ''
  emit('toggle', connectorId)
}

function getModeLabel(item: ComposerConnectorItem): string {
  return CONNECTOR_TOOL_MODE_LABELS[item.toolMode]
}

function onEnable(event: Event, connectorId: string) {
  const target = event.target as HTMLInputElement

  target.checked = false
  bulkNotice.value = ''
  emit('enable', connectorId)
}

function isSelected(item: ComposerConnectorItem): boolean {
  return item.toolMode === 'manual'
    ? props.selectedIds.includes(item.id)
    : !props.offIds.includes(item.id)
}

function isRowDisabled(item: ComposerConnectorItem): boolean {
  if (props.isSaving) {
    return true
  }

  if (item.toolMode !== 'manual' || isSelected(item)) {
    return false
  }

  return props.isAtLimit || item.needsConsent === true
}

function getRowClass(item: ComposerConnectorItem): string {
  if (!isRowDisabled(item)) {
    return 'cursor-pointer'
  }

  return item.needsConsent ? '' : 'cursor-not-allowed opacity-60'
}

function getRowText(item: ComposerConnectorItem): string {
  if (item.isWaitingForAdmin) {
    return WAITING_TEXT
  }

  if (item.needsConsent) {
    return 'Needs consent'
  }

  return `${item.host} · ${getModeText(item)}`
}

function getModeText(item: ComposerConnectorItem): string {
  if (item.toolMode !== 'manual' && props.offIds.includes(item.id)) {
    return 'Off in this chat'
  }

  return CONNECTOR_TOOL_MODE_LABELS[item.toolMode]
}

async function showDialog() {
  const dialog = await until(dialogRef).toBeTruthy({
    timeout: DIALOG_READY_TIMEOUT_MS,
    throwOnTimeout: false,
  })

  if (!dialog || dialog.open) {
    return
  }

  dialog.showModal()
  boxRef.value?.focus({ preventScroll: true })
}

watch(isOpen, async (open) => {
  if (!open) {
    bulkNotice.value = ''

    if (dialogRef.value?.open) {
      dialogRef.value.close()
    }

    return
  }

  await showDialog()
}, { immediate: true, flush: 'post' })

function close() {
  isOpen.value = false
}

function onDialogClose() {
  isOpen.value = false
}
</script>
