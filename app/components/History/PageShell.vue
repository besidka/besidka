<template>
  <div class="mb-6">
    <h1 class="text-4xl font-bold text-center">
      <slot name="title" />
    </h1>
    <div
      v-if="!!$slots.subtitle"
      class="mt-2 text-center"
    >
      <slot name="subtitle" />
    </div>
    <div
      v-if="hasSpaces && (offGroup || !PERSONAL_TABS.includes(activeTab))"
      class="mt-3 flex justify-center"
    >
      <SpaceBadge />
    </div>
  </div>

  <UiBubble class="flex flex-col gap-4">
    <nav
      aria-label="History sections"
      class="tabs tabs-border @container"
    >
      <NuxtLink
        v-for="tab in tabs"
        :key="tab.id"
        :to="tab.to"
        class="tab grow gap-2"
        :class="[
          { 'tab-active': activeTab === tab.id },
          tightPaddingClass,
        ]"
        :aria-current="activeTab === tab.id ? 'page' : undefined"
        :aria-label="tab.label"
        :data-testid="`tab-${tab.id}`"
      >
        <Icon
          size="14"
          :name="tab.icon"
        />
        <span
          :class="tabs.length > BASE_TAB_COUNT && activeTab !== tab.id
            ? collapseClass
            : ''"
        >
          {{ tab.label }}
        </span>
      </NuxtLink>
    </nav>

    <SpaceFeatureOff v-if="offGroup" :group="offGroup" />
    <template v-else>
      <slot name="toolbar" />
      <slot name="secondary-tabs" />
      <slot />
    </template>
  </UiBubble>
  <div
    class="max-sm:h-[calc(var(--spacing)_*_24_+_var(--sab))] shrink-0"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
import type { ClientFeatureState } from '#shared/types/features.d'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'

type HistoryTab
  = | 'chats'
    | 'projects'
    | 'artifacts'
    | 'documents'
    | 'skills'
    | 'connectors'
    | 'shared'

interface HistoryTabLink {
  id: HistoryTab
  to: string
  label: string
  icon: string
}

const BASE_TAB_COUNT = 3
const FIVE_TAB_COUNT = 5
const SIX_TAB_COUNT = 6
const SEVEN_TAB_COUNT = 7

/** Skills and connectors belong to the person and work in every space. */
const PERSONAL_TABS: HistoryTab[] = ['skills', 'connectors']

const GROUP_BY_TAB: Partial<
  Record<HistoryTab, OrganizationFeatureGroupKey>
> = {
  artifacts: 'artifacts',
  documents: 'documents',
  skills: 'skills',
  connectors: 'connectors',
}

const props = defineProps<{
  activeTab: HistoryTab
}>()

const { hasSpaces } = useSpace()
const { isFeatureGroupOff } = useSpacePolicy()

/** The organization turned off the feature of the open page. */
const offGroup = computed<OrganizationFeatureGroupKey | null>(() => {
  const groupKey = GROUP_BY_TAB[props.activeTab]

  return groupKey && isFeatureGroupOff(groupKey) ? groupKey : null
})
const artifactsFeature = useFeature('artifacts')
const documentsFeature = useFeature('documents')
const skillsFeature = useFeature('skills')
const connectorsFeature = useFeature('connectors')

/**
 * Inactive tabs keep only their icon when the row cannot hold every label.
 * Six labeled tabs need about 570px (measured with Nunito: 82, 96, 100, 118,
 * 80 and 91px), five need about 480px, and seven (Connectors adds about
 * 105px more) need about 790px, so the container width that triggers the
 * collapse grows with the tab count. The class strings are written out in
 * full so Tailwind can see them.
 */
const collapseClass = computed<string>(() => {
  if (tabs.value.length >= SEVEN_TAB_COUNT) {
    return '@max-[50rem]:sr-only'
  }

  if (tabs.value.length >= SIX_TAB_COUNT) {
    return '@max-[40rem]:sr-only'
  }

  return tabs.value.length === FIVE_TAB_COUNT
    ? '@max-[34rem]:sr-only'
    : '@max-md:sr-only'
})

const tightPaddingClass = computed<string>(() => {
  return tabs.value.length >= SEVEN_TAB_COUNT ? 'max-sm:[--tab-p:0.5rem]' : ''
})

/** The open page keeps its tab, also when the organization turned it off. */
function isTabShown(
  tab: HistoryTab,
  feature: Ref<Readonly<ClientFeatureState>>,
): boolean {
  return feature.value.active
    || (props.activeTab === tab && offGroup.value !== null)
}

const tabs = computed<HistoryTabLink[]>(() => {
  const tabLinks: HistoryTabLink[] = [
    {
      id: 'chats',
      to: '/chats/history',
      label: 'Chats',
      icon: 'lucide:message-circle',
    },
    {
      id: 'projects',
      to: '/chats/projects',
      label: 'Projects',
      icon: 'lucide:folder',
    },
  ]

  if (isTabShown('artifacts', artifactsFeature)) {
    tabLinks.push({
      id: 'artifacts',
      to: '/chats/artifacts',
      label: 'Artifacts',
      icon: 'lucide:app-window',
    })
  }

  if (isTabShown('documents', documentsFeature)) {
    tabLinks.push({
      id: 'documents',
      to: '/chats/documents',
      label: 'Documents',
      icon: 'lucide:file-text',
    })
  }

  if (isTabShown('skills', skillsFeature)) {
    tabLinks.push({
      id: 'skills',
      to: '/chats/skills',
      label: 'Skills',
      icon: 'lucide:sparkles',
    })
  }

  if (isTabShown('connectors', connectorsFeature)) {
    tabLinks.push({
      id: 'connectors',
      to: '/chats/connectors',
      label: 'Connectors',
      icon: 'lucide:cable',
    })
  }

  tabLinks.push({
    id: 'shared',
    to: '/chats/shared',
    label: 'Shared',
    icon: 'lucide:share-2',
  })

  return tabLinks
})
</script>
