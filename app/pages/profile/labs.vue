<template>
  <div class="mb-8 text-center">
    <h1 class="text-4xl font-bold">Labs</h1>
    <h2 class="mt-2">
      Experimental features on your account. They may change or be removed.
    </h2>
    <div
      v-if="space"
      class="mt-3 flex justify-center"
    >
      <SpaceBadge />
    </div>
  </div>
  <div class="grid gap-6">
    <template v-if="status === 'pending' && !data">
      <div
        v-for="index in 2"
        :key="index"
        class="skeleton skeleton--default h-36 w-full rounded-box"
        data-testid="labs-skeleton"
      />
    </template>
    <div
      v-else-if="!data"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="labs-error"
    >
      <Icon
        name="lucide:circle-alert"
        size="16"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>Labs did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        data-testid="labs-retry"
        @click="refresh()"
      />
    </div>
    <template v-else>
      <ProfileSecuritySectionCard
        v-for="group in featureGroups"
        :key="group.feature.key"
        :heading="group.feature.title"
        :data-testid="`labs-feature-${group.feature.key}`"
      >
        <template #icon>
          <Icon
            :name="getLabsFeatureIcon(group.feature.key)"
            size="20"
            class="shrink-0"
            aria-hidden="true"
          />
        </template>
        <ul class="grid gap-4">
          <template
            v-for="feature in [group.feature, ...group.children]"
            :key="feature.key"
          >
            <li
              class="flex items-start justify-between gap-4"
              :class="{
                'border-t border-base-content/10 pt-4': feature.parent,
                'opacity-60': getOffAncestors(feature).length > 0,
              }"
              :data-testid="`labs-row-${feature.key}`"
            >
              <span class="grid min-w-0 gap-1">
                <span class="inline-flex flex-wrap items-center gap-2">
                  <span
                    :id="`labs-title-${feature.key}`"
                    class="font-bold"
                  >{{ feature.title }}</span>
                  <span class="badge badge-soft badge-sm">
                    {{ getLabsStageLabel(feature.stage) }}
                  </span>
                </span>
                <span
                  :id="`labs-description-${feature.key}`"
                  class="text-sm text-base-content/70"
                >
                  {{ feature.description }}
                </span>
                <span
                  v-if="getLabsSpendNote(feature.spend)"
                  class="inline-flex items-center gap-1 text-xs text-base-content/60"
                  :data-testid="`labs-spend-${feature.key}`"
                >
                  <Icon
                    name="lucide:wallet"
                    size="14"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  {{ getLabsSpendNote(feature.spend) }}
                </span>
                <span
                  v-if="getOffAncestors(feature).length"
                  :id="`labs-parent-hint-${feature.key}`"
                  class="inline-flex items-center gap-1 text-xs text-base-content/60"
                  :data-testid="`labs-parent-hint-${feature.key}`"
                >
                  <Icon
                    name="lucide:corner-left-up"
                    size="14"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  Turn on {{ describeOffAncestors(feature) }} first
                </span>
                <div
                  v-if="isMissingOwnGoogleClient(feature)"
                  role="alert"
                  class="alert alert-warning alert-soft mt-2 text-sm"
                  data-testid="labs-google-byo-missing-client"
                >
                  <Icon
                    name="lucide:triangle-alert"
                    size="16"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Your own Google client is not saved yet.
                    <NuxtLink
                      :to="GOOGLE_KEYS_TAB_PATH"
                      class="link"
                    >Add it in API Keys → Google</NuxtLink>
                  </span>
                </div>
                <button
                  v-if="hasToolPermissions(feature)"
                  type="button"
                  class="btn btn-sm btn-soft mt-2 w-fit"
                  data-testid="labs-besidka-tool-permissions-open"
                  @click="openToolPermissions"
                >
                  <Icon
                    name="lucide:sliders-horizontal"
                    size="16"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  Tool permissions
                </button>
                <NuxtLink
                  v-for="kind in missingKeyKinds(feature)"
                  :key="kind"
                  to="/profile/keys"
                  class="link link-hover inline-flex items-center gap-1 text-xs"
                  :data-testid="`labs-readiness-${feature.key}-${kind}`"
                >
                  <Icon
                    name="lucide:key-round"
                    size="14"
                    class="shrink-0"
                    aria-hidden="true"
                  />
                  {{ describeMissingKeyKind(kind, feature.key) }}
                </NuxtLink>
              </span>
              <input
                type="checkbox"
                class="toggle mt-1 shrink-0"
                :aria-labelledby="`labs-title-${feature.key}`"
                :aria-describedby="describedBy(feature)"
                :checked="isChecked(feature)"
                :disabled="getOffAncestors(feature).length > 0"
                :aria-busy="isSaving(feature.key)"
                :data-testid="`labs-toggle-${feature.key}`"
                @change="toggleOptIn(feature, $event)"
              >
            </li>
            <li
              v-if="hasRunCodePermission(feature)"
              class="border-t border-base-content/10 pt-4"
              data-testid="labs-run-code-permission-row"
            >
              <ProfileCodeExecutionRunCodePermission />
            </li>
            <li
              v-if="hasBackgroundCostLimit(feature)"
              class="border-t border-base-content/10 pt-4"
              data-testid="labs-background-cost-limit-row"
            >
              <ProfileBackgroundTasksCostLimit />
            </li>
          </template>
        </ul>
      </ProfileSecuritySectionCard>
      <div
        v-if="!featureGroups.length"
        class="bubble rounded-box p-6 text-center text-sm text-base-content/70"
        data-testid="labs-empty"
      >
        No experimental features are available for your account yet.
      </div>
      <ProfileSecuritySectionCard heading="Rollouts and experiments">
        <template #icon>
          <Icon
            name="lucide:test-tubes"
            size="20"
            class="shrink-0"
            aria-hidden="true"
          />
        </template>
        <label
          class="flex items-start justify-between gap-4"
          :class="isSavingExperiments ? 'opacity-60' : 'cursor-pointer'"
        >
          <span class="grid gap-1">
            <span
              id="labs-experiments-title"
              class="font-bold"
            >Include my account in gradual rollouts and experiments</span>
            <span
              id="labs-experiments-description"
              class="text-sm text-base-content/70"
              data-testid="labs-experiments-notice"
            >
              New features are sometimes switched on for a share of accounts
              first, or tried in two versions. You can object to this at any
              time by turning it off. Features given to your account directly
              stay on.
            </span>
          </span>
          <input
            type="checkbox"
            class="toggle mt-1 shrink-0"
            aria-labelledby="labs-experiments-title"
            aria-describedby="labs-experiments-description"
            data-testid="labs-experiments-toggle"
            :checked="isIncludedInExperiments"
            :aria-busy="isSavingExperiments"
            @change="toggleExperiments($event)"
          >
        </label>
      </ProfileSecuritySectionCard>
    </template>
  </div>
</template>
<script setup lang="ts">
import type { LabsFeature } from '#shared/types/features.d'
import type { FeatureKeyKind } from '#shared/utils/features/registry'
import { parseError } from 'evlog'
import { BACKGROUND_TASKS_FEATURE_KEY } from '#shared/utils/background-tasks'
import { GOOGLE_BYO_CLIENT_REMOVING_FLAGS } from '#shared/utils/google-byo'
import { getOrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import { GOOGLE_KEYS_TAB_PATH } from '#shared/utils/google-connectors'
import BesidkaToolPermissions from '~/components/Profile/BesidkaTools/Permissions.vue'
import {
  BESIDKA_TOOL_PERMISSIONS_CONNECTORS_PATH,
  BESIDKA_TOOL_PERMISSIONS_PANEL_KEY,
  BESIDKA_TOOL_PERMISSIONS_QUERY_VALUE,
  BESIDKA_TOOL_PERMISSIONS_TITLE,
} from '~/utils/besidka-tool-permissions'

const BESIDKA_TOOLS_FEATURE_KEY = 'besidka-tools'
const CODE_EXECUTION_FEATURE_KEY = 'code-execution'
const GOOGLE_BYO_FEATURE_KEY = 'google.byo'
const GOOGLE_FEATURE_KEY_PREFIX = 'google.'

definePageMeta({
  layout: 'profile',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Labs',
  robots: 'noindex, nofollow',
})

const { data, status, refresh } = await useFetch(
  '/api/v1/profiles/features',
  { key: 'labs-features' },
)
const {
  data: googleConnection,
  refresh: refreshGoogleConnection,
} = await useGoogleConnection({
  isPersonal: true,
})
const { keyStatusForProvider } = useUserKeys()
const { refreshFeatures } = useFeatures()
const { setFeatureOptIn } = useFeatureOptIn()
const toolApprovalsFeature = useFeature('tool-approvals')
const connectorsFeature = useFeature('connectors')
const route = useRoute()
const { open: openSidePanel } = useSidePanel()

const optInOverrides = shallowRef<Record<string, boolean>>({})
const savingFlags = shallowRef<string[]>([])
const experimentsOverride = shallowRef<boolean | null>(null)
const isSavingExperiments = shallowRef<boolean>(false)

/** The organization of the open space, whose switches count here too. */
const space = usePageSpace()

/**
 * Without what the organization turned off. It is still there in the personal
 * space, where the person can also turn it off for themselves.
 */
const featureGroups = computed(() => {
  return groupLabsFeatures((data.value?.features ?? []).filter(({ key }) => {
    const groupKey = getOrganizationFeatureGroupKey(key)

    return !groupKey || !space.value?.offFeatures.includes(groupKey)
  }))
})

const isIncludedInExperiments = computed<boolean>(() => {
  if (experimentsOverride.value !== null) {
    return experimentsOverride.value
  }

  return data.value?.objectedToExperiments !== true
})

function isOptedIn(feature: LabsFeature): boolean {
  return optInOverrides.value[feature.key] ?? feature.optedIn
}

function isSaving(flag: string): boolean {
  return savingFlags.value.includes(flag)
}

function getOffAncestors(feature: LabsFeature): LabsFeature[] {
  return findOffAncestors(
    feature,
    data.value?.features ?? [],
    isOptedIn,
  )
}

function isChecked(feature: LabsFeature): boolean {
  return isOptedIn(feature) && getOffAncestors(feature).length === 0
}

function describeOffAncestors(feature: LabsFeature): string {
  return joinLabsTitles(getOffAncestors(feature).map((ancestor) => {
    return ancestor.title
  }))
}

function describedBy(feature: LabsFeature): string {
  const descriptionId = `labs-description-${feature.key}`

  if (!getOffAncestors(feature).length) {
    return descriptionId
  }

  return `${descriptionId} labs-parent-hint-${feature.key}`
}

function isMissingOwnGoogleClient(feature: LabsFeature): boolean {
  return feature.key === GOOGLE_BYO_FEATURE_KEY
    && isChecked(feature)
    && googleConnection.value?.byo?.hasClient === false
}

function hasRunCodePermission(feature: LabsFeature): boolean {
  return feature.key === CODE_EXECUTION_FEATURE_KEY
    && feature.optedIn
    && !isSaving(feature.key)
    && toolApprovalsFeature.value.active
}

function hasBackgroundCostLimit(feature: LabsFeature): boolean {
  return feature.key === BACKGROUND_TASKS_FEATURE_KEY && isChecked(feature)
}

function hasToolPermissions(feature: LabsFeature): boolean {
  return feature.key === BESIDKA_TOOLS_FEATURE_KEY && isOptedIn(feature)
}

async function openToolPermissions() {
  if (connectorsFeature.value.active) {
    await navigateTo(BESIDKA_TOOL_PERMISSIONS_CONNECTORS_PATH)

    return
  }

  openSidePanel({
    viewKey: BESIDKA_TOOL_PERMISSIONS_PANEL_KEY,
    title: BESIDKA_TOOL_PERMISSIONS_TITLE,
    component: BesidkaToolPermissions,
  })
}

async function openToolPermissionsFromQuery() {
  if (route.query.panel !== BESIDKA_TOOL_PERMISSIONS_QUERY_VALUE) {
    return
  }

  const besidkaTools = data.value?.features.find((feature) => {
    return feature.key === BESIDKA_TOOLS_FEATURE_KEY
  })

  if (besidkaTools && hasToolPermissions(besidkaTools)) {
    if (connectorsFeature.value.active) {
      await navigateTo(
        BESIDKA_TOOL_PERMISSIONS_CONNECTORS_PATH,
        { replace: true },
      )

      return
    }

    await openToolPermissions()
  }

  await navigateTo({ path: route.path, query: {} }, { replace: true })
}

onMounted(openToolPermissionsFromQuery)

watch(() => route.query.panel, openToolPermissionsFromQuery, {
  flush: 'post',
})

function restoreCheckbox(event: Event, checked: boolean) {
  if (event.target instanceof HTMLInputElement) {
    event.target.checked = checked
  }
}

function missingKeyKinds(feature: LabsFeature): FeatureKeyKind[] {
  return findMissingKeyKinds(feature, keyStatusForProvider)
}

function setOverride(flag: string, value: boolean | null) {
  const next = { ...optInOverrides.value }

  if (value === null) {
    Reflect.deleteProperty(next, flag)
  } else {
    next[flag] = value
  }

  optInOverrides.value = next
}

async function confirmOwnClientRemoval(
  feature: LabsFeature,
): Promise<boolean> {
  if (
    !GOOGLE_BYO_CLIENT_REMOVING_FLAGS.includes(feature.key)
    || googleConnection.value?.byo?.hasClient !== true
  ) {
    return true
  }

  const result = await useConfirm({
    text: `Turn off ${feature.title}?`,
    subtitle: 'Your saved Google OAuth client will be deleted and Besidka '
      + 'removes its access at Google. To use it again, you will enter the '
      + 'client ID and secret again.',
    alert: true,
    actions: ['Turn off'],
    labelDecline: 'Cancel',
  })

  return !!result
}

async function toggleOptIn(feature: LabsFeature, event: Event) {
  if (isSaving(feature.key) || getOffAncestors(feature).length > 0) {
    restoreCheckbox(event, isChecked(feature))

    return
  }

  const optedIn = !isChecked(feature)

  if (!optedIn && !await confirmOwnClientRemoval(feature)) {
    restoreCheckbox(event, true)

    return
  }

  savingFlags.value = [...savingFlags.value, feature.key]
  setOverride(feature.key, optedIn)

  try {
    await setFeatureOptIn(feature.key, optedIn)
    await refresh()

    if (feature.key.startsWith(GOOGLE_FEATURE_KEY_PREFIX)) {
      await refreshGoogleConnection()
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to save your choice',
      parsedException.why,
    )
  } finally {
    setOverride(feature.key, null)
    savingFlags.value = savingFlags.value.filter((flag) => {
      return flag !== feature.key
    })
  }
}

async function toggleExperiments(event: Event) {
  if (isSavingExperiments.value) {
    restoreCheckbox(event, isIncludedInExperiments.value)

    return
  }

  const included = !isIncludedInExperiments.value

  isSavingExperiments.value = true
  experimentsOverride.value = included

  try {
    await $fetch('/api/v1/profiles/features/experiments', {
      method: 'POST',
      body: { objected: !included },
    })
    await Promise.all([refresh(), refreshFeatures()])
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to save your choice',
      parsedException.why,
    )
  } finally {
    experimentsOverride.value = null
    isSavingExperiments.value = false
  }
}
</script>
