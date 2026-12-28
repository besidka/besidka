<template>
  <div
    class="flex-1 min-h-0 overflow-y-auto mt-2.5 py-1.5 -mx-1.5 px-1.5 space-y-4"
    data-testid="space-item-share"
  >
    <SpaceSharingState
      v-if="!sharing"
      :has-failed="status === 'error'"
      @retry="refresh()"
    />
    <template v-else>
      <SpaceSharingOff
        v-if="sharing.isOff"
        :organization-name="sharing.organizationName"
        :noun="item.kind"
      />

      <div>
        <label class="label mb-1.5" :for="audienceId">
          <span class="label-text">Who can open this {{ item.kind }}</span>
        </label>
        <select
          :id="audienceId"
          v-model="audience"
          class="select select-bordered select-sm w-full pointer-coarse:min-h-12"
          :disabled="isPending || (sharing.isOff && !sharing.share)"
          data-testid="space-item-audience"
        >
          <option
            v-for="option in audienceOptions"
            :key="option.value"
            :value="option.value"
            :disabled="sharing.isOff
              && option.value !== ''
              && option.value !== sharing.share?.audience"
          >
            {{ option.label }}
          </option>
        </select>
        <p class="mt-2 text-xs text-base-content/70">
          {{ audienceHint }}
        </p>
      </div>

      <div v-if="audience === 'project'">
        <label class="label mb-1.5" :for="projectSelectId">
          <span class="label-text">Project</span>
        </label>
        <select
          :id="projectSelectId"
          v-model="projectId"
          class="select select-bordered select-sm w-full pointer-coarse:min-h-12"
          :disabled="isPending || sharing.isOff"
          data-testid="space-item-share-project"
        >
          <option
            v-for="project in sharing.projects"
            :key="project.id"
            :value="project.id"
          >
            {{ project.name }}
          </option>
        </select>
        <p
          v-if="chosenProject && !chosenProject.isShared"
          class="mt-2 text-xs text-base-content/70"
          data-testid="space-item-project-private"
        >
          Only you are in this project now. People see the {{ item.kind }}
          once the project is shared with them.
        </p>
      </div>

      <SpaceSharePeople
        v-if="audience === 'people'"
        v-model:email="email"
        :people="people"
        :noun="item.kind"
        :is-pending="isPending"
        :is-off="sharing.isOff"
        :is-add-disabled="sharing.isOff || needsGoogleOptIn"
        @add="onAddPerson"
        @remove="onRemovePerson"
      />

      <div
        v-if="isGoogleNoticeShown"
        role="note"
        class="alert alert-warning alert-soft text-sm"
        data-testid="space-item-google"
      >
        <Icon name="lucide:shield-alert" size="16" />
        <div class="grid gap-2">
          <span>
            This {{ item.kind }} was made with content from Google Drive,
            Calendar or Gmail. The people you choose would see that content.
          </span>
          <label class="flex items-center gap-2 cursor-pointer">
            <input
              v-model="includeGoogleContent"
              type="checkbox"
              class="checkbox checkbox-sm"
              data-testid="space-item-google-opt-in"
            >
            <span>Share the Google content in this {{ item.kind }}</span>
          </label>
        </div>
      </div>

      <template v-if="sharing.share">
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-box bg-base-200/60 px-4 py-3"
          data-testid="space-item-state"
        >
          <p
            class="min-w-0 grow basis-48 text-sm"
            role="status"
          >
            {{ stateText }}
          </p>
          <button
            v-if="sharing.share.hasChanges"
            type="button"
            class="btn btn-sm hitslop pointer-coarse:min-h-12"
            :disabled="isPending || sharing.isOff || isUpdateBlocked"
            data-testid="space-item-update"
            @click="onUpdate"
          >
            Update
          </button>
        </div>

        <SpaceShareLink :slug="sharing.share.slug" />
      </template>
    </template>
  </div>

  <div class="shrink-0 modal-action">
    <button
      v-if="sharing?.share"
      type="button"
      class="btn btn-error btn-soft btn-sm hitslop"
      :disabled="isPending"
      data-testid="space-item-stop"
      @click="onStop"
    >
      Stop sharing
    </button>
    <button
      type="button"
      class="btn btn-ghost btn-sm hitslop"
      @click="emit('close')"
    >
      Close
    </button>
    <button
      type="button"
      class="btn btn-primary btn-sm hitslop"
      :disabled="!canSave"
      data-testid="space-item-save"
      @click="onSave"
    >
      {{ sharing?.share ? 'Save' : 'Share' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type {
  SpaceItemProject,
  SpaceSharePerson,
} from '#shared/types/space-sharing.d'
import type { SpaceShareAudience } from '#shared/utils/space-sharing'
import type {
  SpaceItemShareChange,
  SpaceItemTarget,
} from '~/composables/space-shares'
import { widensSpaceShare } from '#shared/utils/space-sharing'

/** Colleagues read one version of an artifact or a document (BES-826). */
const props = defineProps<{
  item: SpaceItemTarget
}>()

const emit = defineEmits<{
  close: []
}>()

const audienceId = useId()
const projectSelectId = useId()
const audience = shallowRef<SpaceShareAudience | ''>('')
const projectId = shallowRef<string>('')
const includeGoogleContent = shallowRef<boolean>(false)
const email = shallowRef<string>('')
const {
  sharing,
  status,
  isPending,
  refresh,
  save,
  update,
  removePerson,
  stop,
} = useSpaceItemSharing(() => props.item)

const people = computed<SpaceSharePerson[]>(() => {
  return sharing.value?.share?.people ?? []
})

const chosenProject = computed<SpaceItemProject | null>(() => {
  return sharing.value?.projects
    .find(project => project.id === projectId.value) ?? null
})

const audienceOptions = computed(() => {
  const { organizationName, projects, share } = sharing.value!

  return [
    ...(share ? [] : [{ value: '', label: 'Only you' }]),
    ...(projects.length
      ? [{ value: 'project', label: 'People of a project' }]
      : []),
    { value: 'people', label: 'Chosen people' },
    { value: 'organization', label: `Everyone in ${organizationName}` },
  ]
})

const audienceHint = computed<string>(() => {
  if (audience.value === '') {
    return `Nobody else can open this ${props.item.kind}, not even an owner `
      + 'or admin of the organization.'
  }

  const reading = 'They can open and download it, and make a copy of their '
    + 'own. The chat where you made it stays private.'

  if (audience.value === 'people' && people.value.length === 0) {
    return `Add the first person to share the ${props.item.kind}. ${reading}`
  }

  return reading
})

/** The choice shows it to somebody new. */
const isOtherProject = computed<boolean>(() => {
  const { share } = sharing.value ?? {}

  return share?.audience === 'project'
    && audience.value === 'project'
    && share.projectId !== projectId.value
})

const hasChange = computed<boolean>(() => {
  return audience.value !== ''
    && (audience.value !== sharing.value?.share?.audience
      || isOtherProject.value)
})

/** The choice shows it to somebody new. */
const isWidening = computed<boolean>(() => {
  const { share } = sharing.value ?? {}

  return isOtherProject.value || (audience.value !== '' && widensSpaceShare(
    share ? { audience: share.audience, showFiles: false } : null,
    { audience: audience.value, showFiles: false },
  ))
})

const isGoogleNoticeShown = computed<boolean>(() => {
  const { share, holdsGoogleData } = sharing.value ?? {}

  return (audience.value !== '' || Boolean(share))
    && (Boolean(holdsGoogleData) || Boolean(share?.holdsGoogleData))
})

const needsGoogleOptIn = computed<boolean>(() => {
  const { share, holdsGoogleData } = sharing.value ?? {}
  const isShownWithGoogleData = share ? share.holdsGoogleData : holdsGoogleData

  return Boolean(isShownWithGoogleData) && !includeGoogleContent.value
})

const isUpdateBlocked = computed<boolean>(() => {
  return Boolean(sharing.value?.holdsGoogleData) && !includeGoogleContent.value
})

const canSave = computed<boolean>(() => {
  return Boolean(sharing.value)
    && !sharing.value?.isOff
    && !isPending.value
    && hasChange.value
    && !(isWidening.value && needsGoogleOptIn.value)
    && (audience.value !== 'people' || people.value.length > 0)
    && (audience.value !== 'project' || chosenProject.value !== null)
})

const stateText = computed<string>(() => {
  const { share } = sharing.value ?? {}

  if (share && !share.isOpen) {
    return 'The shared version was deleted, so nobody else can open it. '
      + 'Update to show the newest version.'
  }

  return share?.hasChanges
    ? 'You have a newer version. Others see the older one until you update.'
    : 'Others see the newest version. Later versions stay private until you '
      + 'update.'
})

watch(sharing, (current) => {
  const share = current?.share

  audience.value = share?.audience ?? ''
  projectId.value = share?.projectId
    ?? current?.suggestedProjectId
    ?? current?.projects[0]?.id
    ?? ''
  includeGoogleContent.value = false
}, { immediate: true })

function toChange(
  chosenAudience: SpaceShareAudience,
): SpaceItemShareChange {
  return {
    audience: chosenAudience,
    ...(chosenAudience === 'project' ? { projectId: projectId.value } : {}),
    includeGoogleContent: includeGoogleContent.value,
  }
}

async function onSave() {
  if (!canSave.value || audience.value === '') {
    return
  }

  const wasShared = Boolean(sharing.value?.share)

  if (await save(toChange(audience.value))) {
    useSuccessMessage(wasShared
      ? 'Sharing changed'
      : `The ${props.item.kind} is shared`)
  }
}

async function onAddPerson() {
  const address = email.value.trim()

  if (address && await save({ ...toChange('people'), email: address })) {
    email.value = ''
    useSuccessMessage(`The person can open this ${props.item.kind} now`)
  }
}

async function onRemovePerson(person: SpaceSharePerson) {
  const isRemoved = await removePerson(person.id)

  await nextTick()
  audience.value = 'people'

  if (isRemoved) {
    useSuccessMessage(
      `${person.name} cannot open this ${props.item.kind} any more`,
    )
  }
}

async function onUpdate() {
  if (await update(includeGoogleContent.value)) {
    useSuccessMessage('Others see the newest version now')
  }
}

async function onStop() {
  const answer = await useConfirm({
    text: `Stop sharing this ${props.item.kind}?`,
    subtitle: 'Nobody else can open it any more. Private copies that people '
      + 'already made stay with them.',
    alert: true,
    actions: ['Stop sharing'],
  })

  if (answer && await stop()) {
    useSuccessMessage('Sharing stopped')
  }
}
</script>
