<template>
  <ProfileSkillsWorkspaceDialog
    :title="title"
    size="workspace"
    :is-busy="isSubmitting"
    hook-class="js-skill-update-modal"
    @close="emit('close')"
  >
    <div
      v-if="detailStatus === 'pending' && !skill"
      class="grid gap-3"
      role="status"
      aria-label="Loading the update"
    >
      <div class="skeleton skeleton--default h-6 w-1/2" />
      <div class="skeleton skeleton--default h-40 w-full" />
    </div>
    <div
      v-else-if="detailError && !skill"
      class="alert alert-error alert-soft"
      role="alert"
      data-testid="skill-update-error"
    >
      <span>{{ detailErrorMessage }}</span>
    </div>
    <p
      v-else-if="skill && !pending"
      data-testid="skill-update-none"
    >
      There is no update to review.
    </p>
    <div
      v-else-if="skill && pending"
      class="grid min-w-0 gap-4"
      data-testid="skill-update-review"
    >
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt class="text-base-content/70">
          Compared with
        </dt>
        <dd data-testid="skill-update-current">
          v{{ skill.currentVersion }} (the version that is in use)
        </dd>
        <dt class="text-base-content/70">
          Update
        </dt>
        <dd
          class="min-w-0 break-words"
          data-testid="skill-update-pending"
        >
          v{{ pending.version }},
          {{ describeSkillVersionOrigin({ ...pending, isPending: false }) }}
          <a
            v-if="compareUrl"
            :href="compareUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="link ml-1"
          >
            View on GitHub
          </a>
        </dd>
        <dt class="text-base-content/70">
          License
        </dt>
        <dd data-testid="skill-update-license">
          {{ getSkillLicenseLabel(pending.licenseClass, pending.sourceKind) }}
        </dd>
      </dl>

      <div
        class="alert alert-warning alert-soft items-start"
        role="note"
        data-testid="skill-update-warning"
      >
        <Icon
          name="lucide:triangle-alert"
          size="18"
          class="mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div class="grid gap-1 text-sm">
          <p class="font-medium">
            Installing a skill is like installing software. Only continue if
            you trust its author.
          </p>
          <p data-testid="skill-update-finding-counts">
            <template v-if="pendingFindingSummary">
              Highlighted in the update: {{ pendingFindingSummary }}.
            </template>
            <template v-else>
              The built-in checks highlighted nothing in the update.
            </template>
            <template v-if="currentFindingSummary">
              The version in use has: {{ currentFindingSummary }}.
            </template>
            Besidka highlights links and commands so you can review them. It
            shows what to look at. It does not decide whether to use a skill.
            <template v-if="isRescanned">
              Rescanned with newer checks.
            </template>
          </p>
          <p data-testid="skill-update-state">
            {{ skill.enabled
              ? 'The skill is on. After you accept, it uses the new version '
                + 'from your next message.'
              : 'The skill is off. After you accept, you can turn it on.' }}
          </p>
        </div>
      </div>

      <ProfileSkillsJevSection
        :view="jevScreen.view.value"
        @retry="jevScreen.run()"
        @check-rest="jevScreen.checkRest()"
      />
      <ProfileSkillsFindingGroups
        v-if="jevScreen.findings.value.length"
        :findings="jevScreen.findings.value"
        :is-selectable="false"
        test-id="skill-update-jev-findings"
      />

      <div
        v-if="localEdits.length"
        class="alert alert-warning alert-soft items-start"
        role="alert"
        data-testid="skill-update-local-edits"
      >
        <Icon
          name="lucide:history"
          size="18"
          class="mt-0.5 shrink-0"
          aria-hidden="true"
        />
        <div class="grid gap-1 text-sm">
          <p class="font-medium">
            Accepting replaces your local edits since the import.
          </p>
          <p>
            Edited versions:
            {{ localEdits.map(edit => `v${edit.version}`).join(', ') }}.
            They stay in the history, so you can restore one later.
          </p>
        </div>
      </div>

      <div
        v-if="diff?.license.changed"
        class="alert alert-info alert-soft"
        role="note"
        data-testid="skill-update-license-changed"
      >
        <Icon
          name="lucide:info"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          The license changed from
          {{ getSkillLicenseLabel(diff.license.before.class) }} to
          {{
            getSkillLicenseLabel(diff.license.after.class, pending.sourceKind)
          }}.
        </span>
      </div>

      <section
        v-if="changes"
        class="grid gap-3"
        aria-labelledby="skill-update-changes-title"
        data-testid="skill-update-changes"
      >
        <h3
          id="skill-update-changes-title"
          class="text-sm font-semibold"
        >
          What changed since your version
        </h3>
        <div
          class="grid gap-1"
          data-testid="skill-update-new-findings-section"
        >
          <h4 class="text-sm font-medium">
            New since your version
          </h4>
          <ProfileSkillsFindingGroups
            v-if="changes.newFindings.length"
            :findings="changes.newFindings"
            :is-selectable="false"
            test-id="skill-update-new-findings"
          />
          <p
            v-else
            class="text-sm text-base-content/70"
            data-testid="skill-update-new-findings-none"
          >
            Nothing new was highlighted.
          </p>
        </div>
        <div
          v-if="changes.newHosts.length"
          class="grid gap-1"
          data-testid="skill-update-new-hosts"
        >
          <h4 class="text-sm font-medium">
            New addresses
          </h4>
          <ul class="grid gap-0.5 text-xs">
            <li
              v-for="host in changes.newHosts"
              :key="host"
              class="font-mono break-all"
              data-testid="skill-update-new-host"
            >
              {{ host }}
            </li>
          </ul>
        </div>
        <div
          v-if="changes.changedSettings.length"
          class="grid gap-1"
          data-testid="skill-update-changed-settings"
        >
          <h4 class="text-sm font-medium">
            Changed settings
          </h4>
          <ul class="grid gap-1 text-xs">
            <li
              v-for="setting in changes.changedSettings"
              :key="setting.key"
              class="grid gap-0.5"
              data-testid="skill-update-changed-setting"
            >
              <span class="font-mono">{{ setting.key }}</span>
              <span class="break-words text-base-content/70">
                {{ setting.before ?? 'not set' }}
                &rarr;
                {{ setting.after ?? 'not set' }}
              </span>
            </li>
          </ul>
        </div>
        <div
          v-if="changes.newScripts.length"
          class="grid gap-1"
          data-testid="skill-update-new-scripts"
        >
          <h4 class="text-sm font-medium">
            New script files
          </h4>
          <ul class="grid gap-0.5 text-xs">
            <li
              v-for="path in changes.newScripts"
              :key="path"
              class="font-mono break-all"
            >
              {{ path }}
            </li>
          </ul>
        </div>
        <p
          v-if="changes.isPartial"
          class="text-xs text-base-content/70"
          data-testid="skill-update-changes-partial"
        >
          Not every changed file was read, so these lists may be incomplete.
        </p>
      </section>

      <div
        v-if="diffStatus === 'pending' && !diff"
        class="skeleton skeleton--default h-40 w-full"
        role="status"
        aria-label="Loading the changes"
      />
      <div
        v-else-if="diffError"
        class="alert alert-error alert-soft"
        role="alert"
        data-testid="skill-update-diff-error"
      >
        <span>{{ diffErrorMessage }}</span>
        <button
          type="button"
          class="btn btn-sm"
          @click="refreshDiff()"
        >
          Retry
        </button>
      </div>
      <ProfileSkillsDiffView
        v-else-if="diff"
        :files="diff.diff.files"
        :added="diff.diff.added"
        :removed="diff.diff.removed"
        :truncated="diff.diff.truncated"
        :skipped="diff.skipped"
        :full-text-source="fullTextSource"
      />

      <p
        v-if="errorMessage"
        class="text-sm text-error"
        role="alert"
        data-testid="skill-update-action-error"
      >
        {{ errorMessage }}
      </p>
    </div>

    <template #footer>
      <template v-if="skill && pending">
        <div class="mr-auto grid gap-1 text-sm max-sm:basis-full">
          <label
            v-if="!isQuickAccept"
            class="flex min-h-8 cursor-pointer items-center gap-2"
          >
            <input
              v-model="isReviewed"
              type="checkbox"
              class="checkbox checkbox-sm"
              data-testid="skill-update-reviewed"
            >
            I reviewed this update
          </label>
          <label
            v-if="!isQuickAccept && highlightTickLabel"
            class="flex min-h-8 cursor-pointer items-center gap-2"
          >
            <input
              v-model="isHighlightsRead"
              type="checkbox"
              class="checkbox checkbox-sm"
              data-testid="skill-update-highlights"
            >
            {{ highlightTickLabel }}
          </label>
          <label
            v-if="needsLicenseTick"
            class="flex min-h-8 cursor-pointer items-center gap-2"
          >
            <input
              v-model="isLicenseAcknowledged"
              type="checkbox"
              class="checkbox checkbox-sm"
              data-testid="skill-update-license-tick"
            >
            {{ pending.licenseClass === 'none'
              ? 'I have the right to use this skill'
              : 'I read the license and may use this skill' }}
          </label>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          :disabled="isSubmitting"
          data-testid="skill-update-reject"
          @click="onReject"
        >
          Reject
        </button>
        <button
          type="button"
          class="btn btn-sm btn-accent"
          :disabled="!canAccept || isSubmitting"
          data-testid="skill-update-accept"
          @click="onAccept"
        >
          <span
            v-if="isSubmitting"
            class="loading loading-spinner loading-xs"
          />
          Accept update
        </button>
      </template>
      <button
        v-else
        type="button"
        class="btn btn-sm"
        data-testid="skill-update-close"
        @click="emit('close')"
      >
        Close
      </button>
    </template>
  </ProfileSkillsWorkspaceDialog>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import { countStoredHighlights } from '#shared/utils/skills/findings'
import { hasCutHiddenText } from '#shared/utils/skills/hidden-characters'
import { needsSkillUpdateLicenseTick } from '#shared/utils/skills-policy'

const props = defineProps<{
  skillId: string
}>()

const emit = defineEmits<{
  close: []
}>()

const actions = useSkillActions()

const {
  data: skill,
  status: detailStatus,
  error: detailError,
  refresh: refreshDetail,
} = useSkillDetail(() => props.skillId)
const { data: versions, refresh: refreshVersions } = useLazyFetch(
  () => `/api/v1/skills/${props.skillId}/versions`,
  { key: `${SKILLS_LIBRARY_KEY}-versions-${props.skillId}` },
)

const pending = computed(() => {
  return skill.value?.pendingVersionInfo ?? null
})

/**
 * The keys below are refs, not getters. The build option
 * `extractAsyncDataHandlers` moves the first function argument of
 * `useLazyAsyncData` into its own chunk, so a getter passed as the key is
 * taken for the handler and the dialog fails to open in a built app.
 */
const diffKey = computed<string>(() => {
  return `skill-update-diff-${props.skillId}-${pending.value?.version ?? 0}`
})

const {
  data: diff,
  status: diffStatus,
  error: diffError,
  refresh: refreshDiff,
} = useLazyAsyncData(
  diffKey,
  async () => {
    if (!pending.value) {
      return null
    }

    return await $fetch(
      `/api/v1/skills/${props.skillId}/versions/${pending.value.version}/diff`,
      { query: { changes: 'true' } },
    )
  },
  { watch: [pending] },
)

const jevScreen = useSkillJevScreen(() => {
  return pending.value
    ? {
      kind: 'version',
      skillId: props.skillId,
      version: pending.value.version,
    }
    : null
})

const isReviewed = shallowRef<boolean>(false)
const isHighlightsRead = shallowRef<boolean>(false)
const isLicenseAcknowledged = shallowRef<boolean>(false)
const isSubmitting = shallowRef<boolean>(false)
const errorMessage = shallowRef<string>('')

const title = computed<string>(() => {
  return skill.value ? `Review update for ${skill.value.name}` : 'Review update'
})

const detailErrorMessage = computed<string>(() => {
  return detailError.value
    ? parseError(detailError.value).message || 'The skill could not be loaded.'
    : ''
})

const diffErrorMessage = computed<string>(() => {
  return diffError.value
    ? parseError(diffError.value).message || 'The changes could not be loaded.'
    : ''
})

/**
 * The versions the user edited after an import, which an update from the
 * source replaces. A change a chat or a connected app made is built on the
 * current version, so it replaces nothing.
 */
const localEdits = computed(() => {
  return pending.value?.origin === 'mcp'
    ? []
    : findLocalEditsSinceImport(versions.value?.versions ?? [])
})

const fullTextSource = computed(() => {
  return pending.value
    ? { skillId: props.skillId, version: pending.value.version }
    : undefined
})

const needsLicenseTick = computed<boolean>(() => {
  return needsSkillUpdateLicenseTick({
    pendingClass: pending.value?.licenseClass,
    pendingOrigin: pending.value?.origin,
    currentClass: skill.value?.currentVersionInfo?.licenseClass,
  })
})

async function rescanVersion(
  version: number | undefined,
  stored: Record<string, number> | null | undefined,
) {
  return await rescanStoredFindingCounts({
    stored: stored ?? null,
    listPaths: async () => {
      const listing = await $fetch(`/api/v1/skills/${props.skillId}/files`, {
        query: { version },
      })

      if (!('files' in listing) || !listing.files) {
        throw new Error('The version has no file list')
      }

      return listing.files.map((file) => {
        return file.path
      })
    },
    readText: async (path) => {
      const file = await $fetch(`/api/v1/skills/${props.skillId}/files`, {
        query: { version, path },
      })

      if (!('text' in file)) {
        throw new Error('The file has no text')
      }

      return file.text
    },
  })
}

const pendingFindingsKey = computed<string>(() => {
  return `skill-update-findings-${props.skillId}-${
    pending.value?.version ?? 0
  }`
})

const { data: pendingFindings } = useLazyAsyncData(
  pendingFindingsKey,
  async () => {
    return await rescanVersion(
      pending.value?.version,
      pending.value?.findings,
    )
  },
  { watch: [pending] },
)

const currentFindingsKey = computed<string>(() => {
  return `skill-update-current-findings-${props.skillId}-${
    skill.value?.currentVersionInfo?.version ?? 0
  }`
})

const { data: currentFindings } = useLazyAsyncData(
  currentFindingsKey,
  async () => {
    return await rescanVersion(
      skill.value?.currentVersionInfo?.version,
      skill.value?.currentVersionInfo?.findings,
    )
  },
  { watch: [skill] },
)

const pendingFindingSummary = computed<string>(() => {
  return describeFindingSummary(
    pendingFindings.value?.counts ?? pending.value?.findings,
  )
})

const currentFindingSummary = computed<string>(() => {
  return describeFindingSummary(
    currentFindings.value?.counts ?? skill.value?.currentVersionInfo?.findings,
  )
})

const isRescanned = computed<boolean>(() => {
  return Boolean(
    pendingFindings.value?.isRescanned || currentFindings.value?.isRescanned,
  )
})

const changes = computed(() => {
  return diff.value?.changes ?? null
})

const newHighlightCount = computed<number>(() => {
  if (changes.value && !changes.value.isPartial) {
    return changes.value.newFindings.filter((finding) => {
      return finding.severity === 'high'
    }).length
  }

  return countStoredHighlights(
    pendingFindings.value?.counts ?? pending.value?.findings,
  )
})

const highlightTickLabel = computed<string>(() => {
  return describeHighlightTick(
    newHighlightCount.value,
    changes.value?.newFindings ?? [],
  )
})

const isDiffCut = computed<boolean>(() => {
  if (!diff.value) {
    return false
  }

  return diff.value.diff.truncated
    || diff.value.skipped.length > 0
    || diff.value.diff.files.some((file) => {
      return file.truncated || file.lines.some((line) => {
        return hasCutHiddenText(line.text)
      })
    })
})

/**
 * An update a chat or a connected app made to a reviewed skill: the user
 * asked for it, so one click on Accept is enough once every change is shown.
 * The ticks stay when the diff leaves a part of the text out, for an update
 * from a link, an archive or GitHub, which is someone else's text, and for a
 * skill that was never reviewed.
 */
const isQuickAccept = computed<boolean>(() => {
  return pending.value?.origin === 'mcp'
    && skill.value?.status === 'ready'
    && !isDiffCut.value
})

const canAccept = computed<boolean>(() => {
  if (needsLicenseTick.value && !isLicenseAcknowledged.value) {
    return false
  }

  if (isQuickAccept.value) {
    return diffStatus.value === 'success' && Boolean(diff.value)
  }

  return isReviewed.value
    && diffStatus.value !== 'pending'
    && (!highlightTickLabel.value || isHighlightsRead.value)
})

const compareUrl = computed<string | null>(() => {
  const current = skill.value
  const next = pending.value

  if (
    current?.sourceKind !== 'github'
    || !current.sourceUrl?.startsWith('https://')
    || !current.sourceVersion
    || !next?.sourceVersion
  ) {
    return null
  }

  return `${current.sourceUrl}/compare/${current.sourceVersion}...${
    next.sourceVersion
  }`
})

watch(() => pending.value?.sha256, () => {
  isReviewed.value = false
  isHighlightsRead.value = false
  isLicenseAcknowledged.value = false
})

async function reload() {
  await Promise.all([refreshDetail(), refreshVersions()])
  await refreshSkillData(props.skillId)
}

/**
 * The answer is saved and the dialog is closed, so a failed reload must not
 * read as a failed answer: it gets its own message.
 */
async function refreshAfterClose(skillId: string) {
  try {
    await refreshSkillData(skillId)
  } catch (exception) {
    useErrorMessage(
      'The skills list could not be reloaded',
      parseError(exception).message,
    )
  }
}

async function onAccept() {
  const next = pending.value
  const reviewed = skill.value

  if (!next || !reviewed || !canAccept.value || isSubmitting.value) {
    return
  }

  isSubmitting.value = true
  errorMessage.value = ''

  try {
    const result = await $fetch(
      `/api/v1/skills/${props.skillId}/update/accept`,
      {
        method: 'POST',
        body: {
          version: next.version,
          sha256: next.sha256,
          ...(needsLicenseTick.value ? { licenseAcknowledged: true } : {}),
        },
      },
    )

    emit('close')
    showAcceptedSkillVersion(reviewed.id, result.version)
    useSuccessMessage(
      `${reviewed.name} is now v${result.version}`,
      result.enabled
        ? 'It is on and uses this version from your next message.'
        : undefined,
    )
    await refreshAfterClose(reviewed.id)

    if (!result.enabled) {
      await actions.offerToTurnOn(reviewed)
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    errorMessage.value = parsedException.why
      ? `${parsedException.message}. ${parsedException.why}`
      : parsedException.message || 'The update could not be accepted.'

    if (parsedException.code === 'pending-changed') {
      await reload()
    }
  } finally {
    isSubmitting.value = false
  }
}

async function onReject() {
  const next = pending.value

  if (!next || isSubmitting.value) {
    return
  }

  isSubmitting.value = true
  errorMessage.value = ''

  try {
    await $fetch(`/api/v1/skills/${props.skillId}/update/reject`, {
      method: 'POST',
      body: { version: next.version, sha256: next.sha256 },
    })
    emit('close')
    await refreshAfterClose(props.skillId)
  } catch (exception) {
    const parsedException = parseError(exception)

    errorMessage.value = parsedException.message
      || 'The update could not be rejected.'

    if (parsedException.code === 'pending-changed') {
      await reload()
    }
  } finally {
    isSubmitting.value = false
  }
}
</script>
