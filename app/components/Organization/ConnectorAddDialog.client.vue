<template>
  <ProfileConnectorsDialog
    title="Add connector"
    hook-class="js-organization-connector-add-modal"
    test-id="organization-connector-add-dialog"
    :is-busy="isBusy"
    @close="emit('close')"
  >
    <div class="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div
        class="tabs tabs-box tabs-sm w-full"
        role="tablist"
        aria-label="How to add a connector"
      >
        <button
          v-for="option in TABS"
          :id="`organization-connector-tab-${option.id}`"
          :key="option.id"
          type="button"
          role="tab"
          class="tab grow min-h-11 sm:min-h-8"
          :class="{ 'tab-active': tab === option.id }"
          :aria-selected="tab === option.id"
          :aria-controls="`organization-connector-panel-${option.id}`"
          :tabindex="tab === option.id ? 0 : -1"
          :data-testid="`organization-connector-tab-${option.id}`"
          @click="openTab(option.id)"
          @keydown="onTabKeydown"
        >
          {{ option.label }}
        </button>
      </div>
      <div
        :id="`organization-connector-panel-${tab}`"
        role="tabpanel"
        :aria-labelledby="`organization-connector-tab-${tab}`"
        class="grid grid-cols-[minmax(0,1fr)] gap-3"
      >
        <template v-if="tab === 'directory'">
          <label class="input w-full">
            <Icon
              name="lucide:search"
              size="16"
              class="opacity-60"
              aria-hidden="true"
            />
            <input
              v-model="query"
              type="search"
              autocomplete="off"
              spellcheck="false"
              aria-label="Search connectors"
              :maxlength="REGISTRY_SEARCH_QUERY_MAX_LENGTH"
              placeholder="Search connectors"
              class="min-w-0 grow"
              data-testid="organization-connector-search"
            >
          </label>
          <OrganizationWorkConnectors
            v-if="workEntries.length"
            :entries="workEntries"
            :added-preset-ids="addedPresetIds"
            :added-hosts="addedHosts"
            :is-busy="isBusy"
            @pick="pickWork"
          />
          <h3
            v-if="workEntries.length"
            class="text-sm font-bold"
          >
            More connectors
          </h3>
          <p
            v-if="searchError"
            class="text-sm text-error"
            role="alert"
            data-testid="organization-connector-search-error"
          >
            {{ searchError }}
          </p>
          <div
            v-else-if="isSearching && !results.length"
            class="grid gap-2"
            aria-hidden="true"
          >
            <div class="skeleton skeleton--default h-12 w-full" />
            <div class="skeleton skeleton--default h-12 w-full" />
            <div class="skeleton skeleton--default h-12 w-full" />
          </div>
          <p
            v-else-if="!results.length"
            class="text-sm text-base-content/70"
            data-testid="organization-connector-search-empty"
          >
            Nothing found. Try another word, or add the server by its address.
          </p>
          <ul
            v-else
            class="grid divide-y divide-base-300"
            data-testid="organization-connector-results"
          >
            <li
              v-for="result in results"
              :key="result.id"
              class="flex items-center gap-3 py-3"
            >
              <ProfileConnectorsAvatar
                :title="result.title"
                :registry-id="result.registryId"
                :preset-id="result.presetId"
                size="lg"
              />
              <span class="grid min-w-0 grow">
                <span class="font-medium wrap-anywhere">
                  {{ result.title }}
                </span>
                <span class="text-xs wrap-anywhere text-base-content/70">
                  {{ result.host }}
                </span>
              </span>
              <UiButton
                :text="isAdded(result) ? 'Added' : 'Add'"
                size="sm"
                normal-case
                class="hitslop shrink-0"
                :aria-label="`Add ${result.title}`"
                :disabled="isBusy || isAdded(result)"
                :data-testid="`organization-connector-pick-${result.id}`"
                @click="pick(result)"
              />
            </li>
          </ul>
          <UiButton
            v-if="nextCursor !== null && results.length"
            text="Show more"
            size="sm"
            mode="default"
            ghost
            normal-case
            class="hitslop justify-self-center"
            :disabled="isSearching"
            data-testid="organization-connector-more"
            @click="search(nextCursor)"
          />
          <p class="text-xs text-base-content/70">
            {{ registryFeature.active
              ? 'From the Official MCP Registry. Not reviewed by Besidka.'
              : '' }}
            {{ CONNECTOR_CATALOG_FOOTER }}
          </p>
        </template>
        <form
          v-else
          class="grid gap-3"
          novalidate
          data-testid="organization-connector-url-form"
          @submit.prevent="pickUrl"
        >
          <div class="grid gap-1">
            <label
              for="organization-connector-url"
              class="text-sm font-medium"
            >
              Server address
            </label>
            <input
              id="organization-connector-url"
              v-model="url"
              type="url"
              inputmode="url"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              :placeholder="addressExample"
              class="input w-full"
              :class="{ 'input-error': !!urlError }"
              :aria-invalid="!!urlError"
              aria-describedby="organization-connector-url-help"
              data-testid="organization-connector-url"
            >
            <p
              id="organization-connector-url-help"
              class="text-xs"
              :class="urlError ? 'text-error' : 'text-base-content/70'"
              :role="urlError ? 'alert' : undefined"
            >
              {{ urlError || 'The https address of a remote MCP server. '
                + 'Members can use exactly this address.' }}
              <NuxtLink
                :to="COMPANY_SERVERS_GUIDE"
                target="_blank"
                class="link"
                data-testid="organization-connector-url-guide"
              >How to connect a server that your company hosts</NuxtLink>
            </p>
          </div>
          <div class="grid gap-1">
            <label
              for="organization-connector-title"
              class="text-sm font-medium"
            >
              Name (optional)
            </label>
            <input
              id="organization-connector-title"
              v-model="title"
              type="text"
              maxlength="80"
              autocomplete="off"
              class="input w-full"
              data-testid="organization-connector-title"
            >
          </div>
          <button
            type="submit"
            class="btn btn-primary min-h-11 sm:min-h-8"
            :disabled="isBusy || !url.trim()"
            data-testid="organization-connector-url-submit"
          >
            Add connector
          </button>
        </form>
      </div>
    </div>
  </ProfileConnectorsDialog>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import type { ConnectorDirectoryItem } from '#shared/types/connectors.d'
import {
  COMPANY_SERVERS_GUIDE,
  REGISTRY_SEARCH_QUERY_MAX_LENGTH,
  REGISTRY_SEARCH_QUERY_MIN_LENGTH,
} from '#shared/utils/connectors-policy'
import {
  CHECKED_WORK_CONNECTORS,
  CONNECTOR_CATALOG_FOOTER,
  CONNECTOR_PRESETS,
} from '~~/config/connectors-catalog'
import type { WorkConnector } from '~~/config/connectors-catalog'
import { CONNECTOR_APP_SERVICES } from '~~/config/connector-apps'

type AddTab = 'directory' | 'url'

interface DirectoryResult {
  id: string
  title: string
  host: string
  presetId: string | null
  registryId: string | null
  /** For a service that is in no directory. */
  url?: string
}

/** They work only in an organization, so the directory does not have them. */
const APP_RESULTS: readonly DirectoryResult[] = CONNECTOR_APP_SERVICES
  .filter(({ isAppRequired }) => isAppRequired)
  .map(({ id, title, url }) => {
    return {
      id,
      title,
      host: new URL(url).host,
      presetId: null,
      registryId: null,
      url,
    }
  })

const TABS: readonly { id: AddTab, label: string }[] = [
  { id: 'directory', label: 'Directory' },
  { id: 'url', label: 'By address' },
]

const SEARCH_DEBOUNCE_MS = 250
const ADDRESS_EXAMPLE = 'https://mcp.example.com/mcp'

const props = defineProps<{
  addedPresetIds: ReadonlySet<string>
  addedHosts: ReadonlySet<string>
  isBusy: boolean
}>()

const emit = defineEmits<{
  picked: [draft: ConnectorDraft]
  close: []
}>()

const registryFeature = useFeature('connectors.registry')
const tab = shallowRef<AddTab>('directory')
const query = shallowRef<string>('')
const found = shallowRef<DirectoryResult[]>([])
const nextCursor = shallowRef<number | null>(null)
const isSearching = shallowRef<boolean>(false)
const searchError = shallowRef<string>('')
const url = shallowRef<string>('')
const title = shallowRef<string>('')
const addressExample = shallowRef<string>(ADDRESS_EXAMPLE)
const urlError = shallowRef<string>('')
/** The name that a pick put into the form, until somebody changes it. */
const pickedTitle = shallowRef<string>('')
let latestSearch = 0

const term = computed<string>(() => query.value.trim())

function hasWords({ title: name }: { title: string }): boolean {
  return name.toLowerCase().includes(term.value.toLowerCase())
}

const workEntries = computed<WorkConnector[]>(() => {
  return CHECKED_WORK_CONNECTORS.filter(hasWords)
})

/** What the list above already shows is not here again. */
function isOnlyHere({ presetId, url: address }: DirectoryResult): boolean {
  return !workEntries.value.some((entry) => {
    return entry.presetId
      ? entry.presetId === presetId
      : entry.url !== null && entry.url === address
  })
}

/** Without the directory only the built-in presets can be picked. */
const results = computed<DirectoryResult[]>(() => {
  const appResults = APP_RESULTS.filter(hasWords)

  if (registryFeature.value.active) {
    return isSearching.value && !found.value.length
      ? []
      : [...appResults, ...found.value].filter(isOnlyHere)
  }

  return [
    ...appResults,
    ...CONNECTOR_PRESETS
      .filter(hasWords)
      .map((preset) => {
        return {
          id: preset.id,
          title: preset.title,
          host: new URL(preset.url).host,
          presetId: preset.id,
          registryId: null,
        }
      }),
  ].filter(isOnlyHere)
})

function toResult(item: ConnectorDirectoryItem): DirectoryResult {
  const isPreset = isDirectoryPresetItem(item)

  return {
    id: item.id,
    title: item.title,
    host: item.host,
    presetId: item.presetId,
    registryId: isPreset ? null : item.id,
  }
}

async function search(cursor: number) {
  if (!registryFeature.value.active) {
    return
  }

  const request = ++latestSearch

  isSearching.value = true
  searchError.value = ''

  if (cursor === 0) {
    found.value = []
  }

  try {
    const page = await $fetch('/api/v1/connectors/registry', {
      query: {
        ...term.value.length >= REGISTRY_SEARCH_QUERY_MIN_LENGTH
          ? { q: term.value }
          : { view: 'top' },
        ...cursor > 0 ? { cursor } : {},
      },
    })

    if (request !== latestSearch) {
      return
    }

    found.value = [
      ...found.value,
      ...(page.items as ConnectorDirectoryItem[]).map(toResult),
    ]
    nextCursor.value = page.nextCursor
  } catch (exception) {
    if (request === latestSearch) {
      searchError.value = parseError(exception).message
        || 'The directory failed to load'
    }
  } finally {
    if (request === latestSearch) {
      isSearching.value = false
    }
  }
}

function isAdded({ host, presetId, url: address }: DirectoryResult): boolean {
  return address
    ? props.addedHosts.has(host)
    : presetId !== null && props.addedPresetIds.has(presetId)
}

function pick(result: DirectoryResult) {
  const { presetId, registryId } = result

  if (result.url) {
    emit('picked', { url: result.url, title: result.title })

    return
  }

  emit('picked', presetId ? { presetId } : { registryId: registryId! })
}

/** Opened by hand, the form is for any server, not for the last pick. */
function openTab(id: AddTab) {
  if (id === 'url' && tab.value !== 'url') {
    if (title.value === pickedTitle.value) {
      title.value = ''
    }

    pickedTitle.value = ''
    addressExample.value = ADDRESS_EXAMPLE
  }

  tab.value = id
}

async function pickWork(entry: WorkConnector) {
  if (entry.presetId) {
    emit('picked', { presetId: entry.presetId })

    return
  }

  if (entry.url) {
    emit('picked', { url: entry.url, title: entry.title })

    return
  }

  tab.value = 'url'
  url.value = ''
  urlError.value = ''
  title.value = entry.title
  pickedTitle.value = entry.title
  addressExample.value = entry.addressExample ?? ADDRESS_EXAMPLE
  await nextTick()
  document.getElementById('organization-connector-url')?.focus()
}

function pickUrl() {
  const address = url.value.trim()

  urlError.value = address.toLowerCase().startsWith('https://')
    ? ''
    : 'The server must be reachable from the internet by https.'

  if (urlError.value) {
    return
  }

  emit('picked', {
    url: address,
    ...(title.value.trim() ? { title: title.value.trim() } : {}),
  })
}

async function onTabKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') {
    return
  }

  event.preventDefault()
  openTab(tab.value === 'url' ? 'directory' : 'url')
  await nextTick()
  document.getElementById(`organization-connector-tab-${tab.value}`)?.focus()
}

watchDebounced(term, () => search(0), { debounce: SEARCH_DEBOUNCE_MS })

onMounted(() => search(0))
</script>
