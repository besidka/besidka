<template>
  <div
    class="flex-1 min-h-0 overflow-y-auto mt-2.5 py-1.5 -mx-1.5 px-1.5 space-y-4"
    data-testid="space-share"
  >
    <div
      v-if="!sharing && status !== 'error'"
      class="space-y-4"
      data-testid="space-share-skeleton"
    >
      <div class="skeleton skeleton--default h-9 w-full rounded-lg" />
      <div class="skeleton skeleton--default h-6 w-full rounded-lg" />
      <div class="skeleton skeleton--default h-16 w-full rounded-box" />
    </div>
    <div
      v-else-if="!sharing"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-3 text-sm"
    >
      The sharing did not load.
      <button
        type="button"
        class="btn btn-sm hitslop"
        @click="refresh()"
      >
        Try again
      </button>
    </div>
    <template v-else>
      <div
        v-if="sharing.isOff"
        role="note"
        class="alert alert-info alert-soft text-sm"
        data-testid="space-share-off"
      >
        <Icon name="lucide:info" size="16" />
        <span>
          Sharing is turned off in {{ sharing.organizationName }}. Only you can
          open this chat until it is on again.
        </span>
      </div>

      <div>
        <label class="label mb-1.5" :for="audienceId">
          <span class="label-text">Who can read this chat</span>
        </label>
        <select
          :id="audienceId"
          v-model="audience"
          class="select select-bordered select-sm w-full pointer-coarse:min-h-12"
          :disabled="isPending || (sharing.isOff && !sharing.share)"
          data-testid="space-share-audience"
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

      <div
        v-if="audience === 'people'"
        class="space-y-3"
      >
        <ul
          v-if="people.length"
          class="grid gap-2"
          aria-label="People who can read this chat"
          data-testid="space-share-people"
        >
          <li
            v-for="person in people"
            :key="person.id"
            class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-box bg-base-200/60 px-3 py-2"
            :data-testid="`space-share-person-${person.id}`"
          >
            <div class="flex min-w-0 grow basis-40 flex-col">
              <span class="text-sm font-medium wrap-anywhere">
                {{ person.name }}
              </span>
              <span class="text-xs text-base-content/70">
                <AdminUserEmail :email="person.email" />
              </span>
            </div>
            <UiCountdownButton
              text="Remove"
              :action-text="`Removing ${person.name}`"
              size="sm"
              outline
              class="hitslop pointer-coarse:min-h-12"
              :disabled="isPending"
              :data-testid="`space-share-person-remove-${person.id}`"
              @confirm="onRemovePerson(person)"
            />
          </li>
        </ul>
        <form
          class="flex flex-wrap items-center gap-3"
          data-testid="space-share-add"
          @submit.prevent="onAddPerson"
        >
          <input
            v-model="email"
            type="email"
            class="input input-sm w-full pointer-coarse:min-h-12 sm:w-72"
            aria-label="Email address of a member"
            placeholder="Email of a member"
            autocomplete="off"
            required
            :disabled="isPending || sharing.isOff"
            data-testid="space-share-add-email"
          >
          <button
            type="submit"
            class="btn btn-primary btn-sm hitslop normal-case pointer-coarse:min-h-12"
            :disabled="isPending
              || sharing.isOff
              || !email.trim()
              || needsGoogleOptIn"
            data-testid="space-share-add-submit"
          >
            Add person
          </button>
        </form>
      </div>

      <div
        v-if="sharing.hasFiles"
        class="form-control"
      >
        <label
          class="label cursor-pointer w-full flex items-center
            justify-between gap-3"
        >
          <span class="label-text flex-1 min-w-0 text-start">
            Show images & file names
          </span>
          <input
            v-model="showFiles"
            type="checkbox"
            class="toggle toggle-sm shrink-0"
            :disabled="isPending || sharing.isOff"
            data-testid="space-share-files"
          >
        </label>
      </div>

      <template v-if="audience || sharing.share">
        <div
          v-if="sharing.usedConnector"
          role="note"
          class="alert alert-warning alert-soft text-sm"
          data-testid="space-share-connector-warning"
        >
          <Icon name="lucide:cable" size="16" />
          <span>
            Replies may repeat data from a connected service, such as your
            issues or documents. The people you choose can read it. They never
            see the steps and results of the connectors themselves.
          </span>
        </div>

        <div
          role="note"
          class="alert alert-info alert-soft text-sm"
          data-testid="space-share-memory-warning"
        >
          <Icon name="lucide:book-user" size="16" />
          <span>
            Replies may restate your saved profile and preferences from memory.
            The people you choose can read them.
          </span>
        </div>

        <div
          v-if="sharing.holdsGoogleData"
          role="note"
          class="alert alert-warning alert-soft text-sm"
          data-testid="space-share-google"
        >
          <Icon name="lucide:shield-alert" size="16" />
          <div class="grid gap-2">
            <span>
              This chat holds content from Google Drive, Calendar or Gmail.
              Replies that repeat it would be visible to the people you choose.
              Google files themselves are never shared.
            </span>
            <ul
              v-if="sharing.googleItems.length > 0"
              class="list-disc ps-5 break-all"
              data-testid="space-share-google-items"
            >
              <li
                v-for="item in sharing.googleItems"
                :key="item"
              >
                {{ item }}
              </li>
            </ul>
            <label class="flex items-center gap-2 cursor-pointer">
              <input
                v-model="includeGoogleContent"
                type="checkbox"
                class="checkbox checkbox-sm"
                data-testid="space-share-google-opt-in"
              >
              <span>Share the Google content in this chat</span>
            </label>
          </div>
        </div>
      </template>

      <template v-if="sharing.share">
        <div
          class="flex flex-wrap items-center justify-between gap-3 rounded-box bg-base-200/60 px-4 py-3"
          data-testid="space-share-state"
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
            data-testid="space-share-update"
            @click="onUpdate"
          >
            Update
          </button>
        </div>

        <div class="pt-2 space-y-2">
          <label class="label" :for="linkId">
            <span class="label-text">Link for these people</span>
          </label>
          <div class="join w-full">
            <input
              :id="linkId"
              type="text"
              readonly
              class="input input-bordered join-item flex-1"
              :value="shareUrl"
              data-testid="space-share-link"
            >
            <button
              type="button"
              class="btn join-item gap-1.5"
              data-testid="space-share-copy-link"
              @click="onCopyLink"
            >
              <Icon
                :name="isCopied ? 'lucide:check' : 'lucide:copy'"
                size="14"
              />
              <span>{{ isCopied ? 'Copied!' : 'Copy' }}</span>
            </button>
          </div>
          <a
            :href="sharePath"
            target="_blank"
            rel="noopener noreferrer"
            class="link link-primary text-sm"
          >
            Open shared page
          </a>
        </div>
      </template>
    </template>
  </div>

  <div class="shrink-0 modal-action">
    <button
      v-if="sharing?.share"
      type="button"
      class="btn btn-error btn-soft btn-sm hitslop"
      :disabled="isPending"
      data-testid="space-share-stop"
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
      data-testid="space-share-save"
      @click="onSave"
    >
      {{ sharing?.share ? 'Save' : 'Share' }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type { SpaceSharePerson } from '#shared/types/space-sharing.d'
import type { SpaceShareAudience } from '#shared/utils/space-sharing'
import { widensSpaceShare } from '#shared/utils/space-sharing'

/** The part of the share window for colleagues, see BES-825. */
const props = defineProps<{
  chatSlug: string
}>()

const emit = defineEmits<{
  close: []
}>()

const audienceId = useId()
const linkId = useId()
const audience = shallowRef<SpaceShareAudience | ''>('')
const showFiles = shallowRef<boolean>(false)
const includeGoogleContent = shallowRef<boolean>(false)
const email = shallowRef<string>('')
const isCopied = refAutoReset<boolean>(false, 2000)
const {
  sharing,
  status,
  isPending,
  refresh,
  save,
  update,
  removePerson,
  stop,
} = useChatSpaceSharing(() => props.chatSlug)

const people = computed<SpaceSharePerson[]>(() => {
  return sharing.value?.share?.people ?? []
})

const audienceOptions = computed(() => {
  const { organizationName, project, share } = sharing.value!

  return [
    ...(share ? [] : [{ value: '', label: 'Only you' }]),
    ...(project
      ? [{ value: 'project', label: `People of ${project.name}` }]
      : []),
    { value: 'people', label: 'Chosen people' },
    { value: 'organization', label: `Everyone in ${organizationName}` },
  ]
})

const audienceHint = computed<string>(() => {
  if (audience.value === '') {
    return 'Nobody else can open this chat, not even an owner or admin of '
      + 'the organization.'
  }

  const reading = 'They read the messages up to now and cannot write here. '
    + 'They can go on in a private copy of their own.'

  if (audience.value === 'people' && people.value.length === 0) {
    return `Add the first person to share the chat. ${reading}`
  }

  return audience.value === 'project'
    ? `Everyone who can open the project. ${reading}`
    : reading
})

/** The choice shows the chat, or more of it, to somebody new. */
const isWidening = computed<boolean>(() => {
  return audience.value !== '' && widensSpaceShare(
    sharing.value?.share ?? null,
    { audience: audience.value, showFiles: showFiles.value },
  )
})

const isShownWithGoogleData = computed<boolean>(() => {
  const { share, holdsGoogleData } = sharing.value ?? {}

  return share ? share.holdsGoogleData : Boolean(holdsGoogleData)
})

/** A new person always needs it, a narrower choice does not. */
const needsGoogleOptIn = computed<boolean>(() => {
  return isShownWithGoogleData.value && !includeGoogleContent.value
})

const isUpdateBlocked = computed<boolean>(() => {
  return Boolean(sharing.value?.holdsGoogleData) && !includeGoogleContent.value
})

const canSave = computed<boolean>(() => {
  if (
    !sharing.value
    || sharing.value.isOff
    || isPending.value
    || audience.value === ''
    || (audience.value === 'people' && people.value.length === 0)
  ) {
    return false
  }

  const { share } = sharing.value
  const hasChange = !share
    || share.audience !== audience.value
    || share.showFiles !== showFiles.value

  return hasChange && !(isWidening.value && needsGoogleOptIn.value)
})

const stateText = computed<string>(() => {
  const { share } = sharing.value ?? {}

  if (!share?.hasChanges) {
    return 'The shared copy has everything in this chat. New messages stay '
      + 'private until you update it.'
  }

  const { newMessagesCount } = share

  if (newMessagesCount === 0) {
    return 'The chat changed after you shared it. Others see it as it was '
      + 'until you update.'
  }

  return newMessagesCount === 1
    ? '1 new message stays private until you update.'
    : `${newMessagesCount} new messages stay private until you update.`
})

const sharePath = computed<string>(() => {
  return getSpaceSharePath(sharing.value?.share?.slug ?? '')
})

const shareUrl = computed<string>(() => {
  return import.meta.client
    ? `${window.location.origin}${sharePath.value}`
    : sharePath.value
})

watch(() => sharing.value?.share, (share) => {
  audience.value = share?.audience ?? ''
  showFiles.value = share?.showFiles ?? false
  includeGoogleContent.value = false
}, { immediate: true })

async function onCopyLink() {
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    isCopied.value = true
  } catch {
    useErrorMessage('Failed to copy link')
  }
}

async function onSave() {
  if (!canSave.value || audience.value === '') {
    return
  }

  const wasShared = Boolean(sharing.value?.share)
  const isSaved = await save({
    audience: audience.value,
    showFiles: showFiles.value,
    includeGoogleContent: includeGoogleContent.value,
  })

  if (isSaved) {
    useSuccessMessage(wasShared ? 'Sharing changed' : 'Chat shared')
  }
}

async function onAddPerson() {
  const address = email.value.trim()
  const isSaved = address && await save({
    audience: 'people',
    showFiles: showFiles.value,
    email: address,
    includeGoogleContent: includeGoogleContent.value,
  })

  if (!isSaved) {
    return
  }

  email.value = ''
  useSuccessMessage('The person can read this chat now')
}

async function onRemovePerson(person: SpaceSharePerson) {
  const isRemoved = await removePerson(person.id)

  await nextTick()
  audience.value = 'people'

  if (isRemoved) {
    useSuccessMessage(`${person.name} cannot read this chat any more`)
  }
}

async function onUpdate() {
  if (await update(includeGoogleContent.value)) {
    useSuccessMessage('The shared copy is up to date')
  }
}

async function onStop() {
  const answer = await useConfirm({
    text: 'Stop sharing this chat?',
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
