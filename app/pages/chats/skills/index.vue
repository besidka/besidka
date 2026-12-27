<template>
  <HistoryPageShell
    v-if="skillsFeature.active || isOffInSpace"
    active-tab="skills"
  >
    <template #title>
      Skills
    </template>
    <template #subtitle>
      Skills teach the model how to do a task your way. Give a skill a
      command to run it with /command.
    </template>

    <template #toolbar>
      <ProfileSkillsFilters
        v-model:search="search"
        :source-options="sourceOptions"
        :source="appliedSource"
        :is-search-visible="isSearchVisible"
        @select-source="setSource"
      >
        <ProfileSkillsNewMenu
          v-if="!isLibraryEmpty"
          :can-import-from-url="importFromUrl.active"
          @select="onNew"
        />
      </ProfileSkillsFilters>
    </template>

    <div
      v-if="needsReviewSkills.length"
      class="alert alert-warning alert-soft"
      role="status"
      data-testid="skills-review-banner"
    >
      <Icon
        name="lucide:triangle-alert"
        size="18"
        class="shrink-0"
        aria-hidden="true"
      />
      <span>
        {{ needsReviewSkills.length }}
        {{ needsReviewSkills.length === 1 ? 'skill needs' : 'skills need' }}
        review
      </span>
      <button
        type="button"
        class="btn btn-sm"
        data-testid="skills-review-banner-action"
        @click="onReviewFirst"
      >
        Review
      </button>
    </div>

    <ProfileSkillsBuiltinSkillsList
      v-if="isBuiltinSkillsVisible && isLibraryEmpty"
      :skills="builtinSkills"
      :query="appliedQuery"
      class="mb-6"
    />

    <ProfileSkillsBuiltinList
      v-if="isBuiltinVisible && isLibraryEmpty"
      :query="appliedQuery"
      class="mb-6"
    />

    <ProfileSkillsList
      :skills="visibleSkills"
      :has-loaded="hasLoaded"
      :has-error="hasError"
      :error-message="errorMessage"
      :is-skeleton-visible="isSkeletonVisible"
      :is-filtered="isFiltered"
      :busy-ids="busyIds"
      :selected-id="selectedId"
      :can-import-from-url="importFromUrl.active"
      @open="openDetail"
      @edit="skill => editSession.open(skill.id)"
      @set-mode="onSetMode"
      @review-update="onReviewUpdate"
      @check-updates="onCheckUpdates"
      @delete="onDelete"
      @retry="refresh()"
      @clear="clearFilters"
      @new="onNew"
    />

    <ProfileSkillsBuiltinSkillsList
      v-if="isBuiltinSkillsVisible && !isLibraryEmpty"
      :skills="builtinSkills"
      :query="appliedQuery"
      class="mt-6"
    />

    <ProfileSkillsBuiltinList
      v-if="isBuiltinVisible && !isLibraryEmpty"
      :query="appliedQuery"
      class="mt-6"
    />
  </HistoryPageShell>

  <LazyProfileSkillsCreateDialog
    v-if="createKind"
    :kind="createKind"
    @created="onCreated"
    @close="createKind = null"
  />
  <LazyProfileSkillsEditDialog
    v-if="editSkillId"
    :skill-id="editSkillId"
    :is-just-created="isEditJustCreated"
    @saved="onEdited"
    @close="editSession.close()"
  />
  <LazyProfileSkillsImportDialog
    v-if="importTab"
    :initial-tab="importTab"
    :can-import-from-url="importFromUrl.active"
    @installed="onInstalled"
    @close="importTab = null"
  />
  <LazyProfileSkillsUpdateReview
    v-if="reviewSkillId"
    :skill-id="reviewSkillId"
    @close="updateReview.close()"
  />
</template>

<script setup lang="ts">
import {
  LazyProfileSkillsDetailHeader,
  LazyProfileSkillsDetailPanel,
} from '#components'
import type { SkillSummary } from '#shared/types/skills.d'
import type { SkillMode } from '#shared/utils/skills/mode'
import type {
  SkillCreateKind,
  SkillDetailTab,
  SkillImportTab,
  SkillNewAction,
} from '~/types/skills-ui.d'

definePageMeta({
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Skills',
})

const skillsFeature = useFeature('skills')
const { isFeatureGroupOff } = useSpacePolicy()
const importFromUrl = useFeature('skills.import-url')

const isOffInSpace = computed<boolean>(() => isFeatureGroupOff('skills'))

if (!skillsFeature.value.active && !isOffInSpace.value) {
  await navigateTo('/chats/history', { replace: true })
}

const sidePanel = useSidePanel()
const detailTab = useState<SkillDetailTab>(
  'skills:detail-tab',
  () => 'instructions',
)
const {
  search,
  appliedSource,
  appliedQuery,
  setSource,
  clearFilters,
} = useSkillsFilters()
const {
  skills,
  visibleSkills,
  needsReviewSkills,
  builtinSkills,
  sourceOptions,
  isSearchVisible,
  hasLoaded,
  hasError,
  errorMessage,
  isSkeletonVisible,
  refresh,
} = useSkillsLibrary({
  source: appliedSource,
  query: appliedQuery,
})
const actions = useSkillActions()
const updateReview = useSkillUpdateReview()
const editSession = useSkillEditSession()
const busyIds = actions.busyIds

const createKind = shallowRef<SkillCreateKind | null>(null)
const importTab = shallowRef<SkillImportTab | null>(null)
const reviewSkillId = updateReview.skillId
const editSkillId = editSession.skillId
const isEditJustCreated = editSession.isJustCreated

const isLibraryEmpty = computed<boolean>(() => {
  return hasLoaded.value && !skills.value.length
})

const commandsFeature = useFeature('skills.commands')

/**
 * The built-in commands are listed with the user's skills for everyone who
 * can run them, below the user's own skills, or first while the user has
 * none. A source filter (Created, Imported, Apps) hides them, since they are
 * none of those; a search filters them like the user's skills.
 */
const isBuiltinVisible = computed<boolean>(() => {
  return commandsFeature.value.active && appliedSource.value === 'all'
})

/**
 * The built-in Google skills come from the server only for a user with
 * Google Drive connected and Run code access; like the built-in commands,
 * a source filter hides them and a search filters them.
 */
const isBuiltinSkillsVisible = computed<boolean>(() => {
  return builtinSkills.value.length > 0 && appliedSource.value === 'all'
})

const isFiltered = computed<boolean>(() => {
  return !!appliedQuery.value
    || appliedSource.value !== 'all'
})

const selectedId = computed<string | null>(() => {
  const viewKey = sidePanel.viewKey.value

  return viewKey?.startsWith(SKILL_VIEW_KEY_PREFIX)
    ? viewKey.slice(SKILL_VIEW_KEY_PREFIX.length)
    : null
})

const route = useRoute()
const router = useRouter()

const isHydrated = shallowRef<boolean>(false)

onNuxtReady(() => {
  isHydrated.value = true
})

/**
 * Opens the skill a link names. It waits for the end of hydration: a dialog
 * that opens while the server's page is still being hydrated breaks it.
 */
watch(
  [hasLoaded, isHydrated, () => route.query.skill],
  async ([isLoaded, isReady, requestedId]) => {
    if (!isLoaded || !isReady || typeof requestedId !== 'string') {
      return
    }

    const shouldEdit = route.query.edit === '1'
    const shouldReview = route.query.review === '1'
    const requested = skills.value.find((candidate) => {
      return candidate.id === requestedId
    })

    if (requested) {
      openDetail(requested)

      if (shouldEdit) {
        editSession.open(requested.id)
      } else if (shouldReview && requested.pendingVersion !== null) {
        updateReview.open(requested.id)
      }
    } else {
      useWarningMessage(
        'That skill is not available',
        'It may have been deleted. Pick one from the list.',
      )
    }

    await router.replace({
      path: route.path,
      query: Object.fromEntries(
        Object.entries(route.query).filter(([key]) => {
          return !['skill', 'edit', 'review'].includes(key)
        }),
      ),
    })
  },
  { immediate: true },
)

watch(sourceOptions, async (options) => {
  if (
    options.length
    && !options.some(option => option.value === appliedSource.value)
  ) {
    await setSource('all', { replace: true })
  }
}, { immediate: true })

function openDetail(
  skill: Pick<SkillSummary, 'id' | 'name'>,
  tab: SkillDetailTab = 'instructions',
) {
  detailTab.value = tab
  sidePanel.open({
    viewKey: `${SKILL_VIEW_KEY_PREFIX}${skill.id}`,
    title: skill.name,
    mode: 'detail',
    component: LazyProfileSkillsDetailPanel,
    headerActions: LazyProfileSkillsDetailHeader,
    props: {
      skillId: skill.id,
      onDeleted: closeDetailFor,
      onReviewUpdate: (skillId: string) => {
        updateReview.open(skillId)
      },
    },
  })
}

function closeDetailFor(skillId: string) {
  if (selectedId.value === skillId) {
    sidePanel.close()
  }
}

function onNew(action: SkillNewAction) {
  if (action === 'skill' || action === 'template') {
    createKind.value = action

    return
  }

  importTab.value = action
}

async function onSetMode(skill: SkillSummary, mode: SkillMode) {
  await actions.setMode(skill, mode)
}

function onReviewUpdate(skill: SkillSummary) {
  updateReview.open(skill.id)
}

async function onCheckUpdates(skill: SkillSummary) {
  const result = await actions.checkForUpdates(skill)

  if (result === 'update') {
    updateReview.open(skill.id)
  }
}

async function onDelete(skill: SkillSummary) {
  const isDeleted = await actions.deleteSkill(skill)

  if (isDeleted) {
    closeDetailFor(skill.id)
  }
}

function onReviewFirst() {
  const first = needsReviewSkills.value[0]

  if (!first) {
    return
  }

  if (first.pendingVersion !== null) {
    updateReview.open(first.id)

    return
  }

  openDetail(first)
}

function onEdited(saved: { id: string, isRenamed: boolean }) {
  if (!saved.isRenamed || selectedId.value !== saved.id) {
    return
  }

  const renamed = skills.value.find((skill) => {
    return skill.id === saved.id
  })

  if (renamed) {
    openDetail(renamed, detailTab.value)
  }
}

async function onCreated(created: { id: string, name: string }) {
  await refreshSkillData()
  editSession.open(created.id, { isJustCreated: true })
}

async function onInstalled(installed: {
  kind: 'created' | 'pending'
  id: string
  name: string
}) {
  await refreshSkillData(installed.id)

  if (installed.kind === 'pending') {
    updateReview.open(installed.id)

    return
  }

  openDetail(installed)
}

onBeforeUnmount(() => {
  editSession.close()

  if (selectedId.value) {
    sidePanel.close()
  }
})
</script>
