<template>
  <UiBubble
    class="mb-4 !block bg-base-100 dark:bg-base-100/10 shadow-none"
    role="region"
    :aria-labelledby="headingId"
    data-testid="project-sharing-card"
  >
    <div class="flex items-start justify-between gap-4">
      <div class="min-w-0">
        <h2
          :id="headingId"
          class="text-sm font-semibold"
        >
          Sharing
        </h2>
        <p
          class="mt-1 text-sm opacity-70"
          data-testid="project-sharing-privacy"
        >
          A chat stays private to the person who writes it, also in a shared
          project, until they share it.
        </p>
      </div>
      <div
        v-if="sharing"
        class="badge badge-ghost badge-sm shrink-0"
        data-testid="project-sharing-role"
      >
        {{ PROJECT_ROLE_LABELS[sharing.role] }}
      </div>
    </div>

    <div
      v-if="!sharing && status !== 'error'"
      class="mt-4 grid gap-3"
      data-testid="project-sharing-skeleton"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="!sharing"
      role="alert"
      class="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm"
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
    <div
      v-else
      class="mt-4 grid gap-4"
    >
      <p
        v-if="sharing.isOff"
        class="rounded-box bg-base-200/60 px-4 py-3 text-sm opacity-70"
        data-testid="project-sharing-off"
      >
        Sharing is turned off in {{ sharing.organizationName }}. Only you can
        open this project until it is on again.
      </p>

      <div
        v-if="isOwner"
        class="flex flex-wrap items-center gap-3"
      >
        <select
          class="select select-sm w-full pointer-coarse:min-h-12 sm:w-72"
          aria-label="Who can open this project"
          :value="sharing.audience ?? ''"
          :disabled="isPending"
          data-testid="project-sharing-audience"
          @change="onAudienceChange"
        >
          <option
            v-for="option in audienceOptions"
            :key="option.value"
            :value="option.value"
            :disabled="sharing.isOff && option.value !== ''"
            :selected="option.value === (sharing.audience ?? '')"
          >
            {{ option.label }}
          </option>
        </select>
        <select
          v-if="sharing.audience === 'organization'"
          class="select select-sm w-auto pointer-coarse:min-h-12"
          aria-label="What everyone can do"
          :value="sharing.everyoneRole"
          :disabled="isPending || sharing.isOff"
          data-testid="project-sharing-everyone-role"
          @change="onEveryoneRoleChange"
        >
          <option
            v-for="role in PROJECT_SHARE_ROLES"
            :key="role"
            :value="role"
            :selected="role === sharing.everyoneRole"
          >
            {{ PROJECT_ROLE_LABELS[role] }}
          </option>
        </select>
      </div>
      <p
        v-else
        class="text-sm"
        data-testid="project-sharing-summary"
      >
        {{ summary }}
      </p>

      <template v-if="sharing.audience && canManage">
        <ul
          v-if="sharing.people.length"
          class="grid gap-2"
          data-testid="project-sharing-people"
        >
          <li
            v-for="person in sharing.people"
            :key="person.id"
            class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-box bg-base-200/60 px-3 py-2"
            :data-testid="`project-person-${person.id}`"
          >
            <div class="flex min-w-0 grow basis-40 flex-col">
              <span class="text-sm font-medium wrap-anywhere">
                {{ person.name }}{{ person.isYou ? ' (you)' : '' }}
              </span>
              <span class="text-xs text-base-content/70">
                <AdminUserEmail :email="person.email" />
              </span>
            </div>
            <div class="flex flex-wrap items-center gap-3">
              <select
                class="select select-sm w-auto shrink-0 pointer-coarse:min-h-12"
                :aria-label="`What ${person.name} can do`"
                :value="person.role"
                :disabled="isPending || sharing.isOff"
                :data-testid="`project-person-role-${person.id}`"
                @change="onPersonRoleChange(person, $event)"
              >
                <option
                  v-for="role in PROJECT_SHARE_ROLES"
                  :key="role"
                  :value="role"
                  :selected="role === person.role"
                >
                  {{ PROJECT_ROLE_LABELS[role] }}
                </option>
              </select>
              <button
                v-if="isOwner"
                type="button"
                class="btn btn-sm hitslop normal-case pointer-coarse:min-h-12"
                :aria-label="`Make ${person.name} the owner`"
                :disabled="isPending || sharing.isOff"
                :data-testid="`project-person-owner-${person.id}`"
                @click="onMakeOwner(person)"
              >
                Make owner
              </button>
              <UiCountdownButton
                v-if="!person.isYou"
                text="Remove"
                :action-text="`Removing ${person.name} from the project`"
                size="sm"
                outline
                class="hitslop pointer-coarse:min-h-12"
                :disabled="isPending"
                :data-testid="`project-person-remove-${person.id}`"
                @confirm="onRemove(person)"
              />
            </div>
          </li>
        </ul>
        <form
          class="flex flex-wrap items-center gap-3"
          data-testid="project-sharing-add"
          @submit.prevent="onAdd"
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
            data-testid="project-sharing-add-email"
          >
          <select
            v-model="newRole"
            class="select select-sm w-auto pointer-coarse:min-h-12"
            aria-label="What the new person can do"
            :disabled="isPending || sharing.isOff"
            data-testid="project-sharing-add-role"
          >
            <option
              v-for="role in PROJECT_SHARE_ROLES"
              :key="role"
              :value="role"
            >
              {{ PROJECT_ROLE_LABELS[role] }}
            </option>
          </select>
          <button
            type="submit"
            class="btn btn-primary btn-sm hitslop normal-case pointer-coarse:min-h-12"
            :disabled="isPending || sharing.isOff || !email.trim()"
            data-testid="project-sharing-add-submit"
          >
            Add person
          </button>
        </form>
        <p class="text-xs text-base-content/70">
          Can use: reads the instructions, the files and the project memory,
          and starts own private chats in the project. Can edit: also changes
          them and the name, and adds and removes people.
        </p>
      </template>

      <p
        v-if="sharing.audience"
        class="text-xs text-base-content/70"
        data-testid="project-sharing-limits"
      >
        {{ limitsText }} Before a connector changes anything, Besidka asks each
        time in a shared project, unless you allow that tool in the chat.
      </p>

      <p
        v-else-if="sharing.hasGivenFiles"
        class="text-xs text-base-content/70"
        data-testid="project-sharing-given"
      >
        The files and notes of this project belong to
        {{ sharing.organizationName }}, also while only you can open it.
      </p>

      <div v-if="canLeave">
        <UiCountdownButton
          text="Leave project"
          action-text="Leaving the project"
          size="sm"
          outline
          class="hitslop pointer-coarse:min-h-12"
          :disabled="isPending"
          data-testid="project-sharing-leave"
          @confirm="onLeave"
        />
        <p class="mt-2 text-xs text-base-content/70">
          Your chats stay with you, outside the project.
        </p>
      </div>
    </div>
  </UiBubble>
</template>

<script setup lang="ts">
import type { ProjectPerson } from '#shared/types/project-sharing.d'
import type {
  ProjectAudience,
  ProjectShareRole,
} from '#shared/utils/project-sharing'
import {
  PROJECT_ROLE_LABELS,
  PROJECT_SHARE_ROLES,
  hasProjectRole,
} from '#shared/utils/project-sharing'

const props = defineProps<{
  projectId: string
  projectName: string
}>()

const emit = defineEmits<{
  /** `isFirstSharing`: nobody else could open the project before. */
  changed: [isFirstSharing?: boolean]
  left: []
}>()

const headingId = useId()
const email = shallowRef<string>('')
const newRole = shallowRef<ProjectShareRole>('use')
const {
  sharing,
  status,
  isPending,
  refresh,
  setAudience,
  addPerson,
  changeRole,
  removePerson,
  makeOwner,
} = useProjectSharing(() => props.projectId)

const isOwner = computed<boolean>(() => sharing.value?.role === 'owner')

const canManage = computed<boolean>(() => {
  return Boolean(sharing.value && hasProjectRole(sharing.value.role, 'edit'))
})

/**
 * A person who only uses a project shared with everyone has no place in the
 * list to give up.
 */
const canLeave = computed<boolean>(() => {
  if (!sharing.value || isOwner.value) {
    return false
  }

  return sharing.value.audience === 'people'
    || sharing.value.people.some(person => person.isYou)
})

const audienceOptions = computed(() => [
  { value: '', label: 'Only you' },
  { value: 'people', label: 'Chosen people' },
  {
    value: 'organization',
    label: `Everyone in ${sharing.value?.organizationName}`,
  },
])

const summary = computed<string>(() => {
  if (!sharing.value) {
    return ''
  }

  const { ownerName, organizationName, audience } = sharing.value

  return audience === 'organization'
    ? `${ownerName} shares this project with everyone in ${organizationName}.`
    : `${ownerName} shares this project with chosen people.`
})

const limitsText = computed<string>(() => {
  const files = `The files and notes belong to ${
    sharing.value?.organizationName
  } and stay in the project when the person who added them leaves.`

  return isOwner.value
    ? `${files} The skills of this project stay with you, and so does what `
    + 'Besidka remembers from your chats. Other people do not see or use it.'
    : `${files} The skills of ${sharing.value?.ownerName} and what Besidka `
      + 'remembers from the chats of each person are not shared.'
})

/** Null when nothing changes hands. The files are given only once. */
const givingText = computed<string | null>(() => {
  if (!sharing.value || sharing.value.hasGivenFiles) {
    return null
  }

  const { filesCount, organizationName } = sharing.value

  if (filesCount === 0) {
    return null
  }

  return `Its ${filesCount} ${
    filesCount === 1 ? 'file or note goes' : 'files and notes go'
  } to ${organizationName}. They leave your library, and they stay in the `
  + 'project when you leave or delete your account. A file that you also use '
  + 'in your chats or other projects stays yours, and the project gets a '
  + 'copy. Making the project private again does not give them back.'
})

function describeNarrowing(audience: ProjectAudience | null): string | null {
  if (!sharing.value?.audience || audience === 'organization') {
    return null
  }

  if (audience === null) {
    return 'Everyone else loses access, and the list of people is cleared. '
      + 'They keep their own chats, outside the project.'
  }

  return sharing.value.audience === 'organization'
    ? 'Only the people in the list keep access. The others keep their own '
    + 'chats, outside the project.'
    : null
}

async function confirmAudience(
  audience: ProjectAudience | null,
): Promise<boolean> {
  const { projectName } = props

  if (audience !== null && givingText.value) {
    return Boolean(await useConfirm({
      text: `Share ${projectName} and give away its files?`,
      subtitle: givingText.value,
      actions: ['Share'],
      labelDecline: 'Cancel',
    }))
  }

  const warning = describeNarrowing(audience)

  return !warning || Boolean(await useConfirm({
    text: audience === null
      ? `Stop sharing ${projectName}?`
      : `Share ${projectName} only with chosen people?`,
    subtitle: warning,
    actions: [audience === null ? 'Stop sharing' : 'Change'],
    labelDecline: 'Cancel',
  }))
}

async function onAudienceChange(event: Event) {
  const select = event.target as HTMLSelectElement
  const audience = (select.value || null) as ProjectAudience | null

  if (audience !== null && !sharing.value?.hasGivenFiles) {
    await refresh()
  }

  const givesFiles = audience !== null && givingText.value !== null
  const wasPrivate = !sharing.value?.audience
  const isConfirmed = await confirmAudience(audience)

  if (isConfirmed && await setAudience(audience, { givesFiles })) {
    emit('changed', wasPrivate && audience !== null)
  }

  select.value = sharing.value?.audience ?? ''
}

async function onEveryoneRoleChange(event: Event) {
  const select = event.target as HTMLSelectElement

  await setAudience('organization', {
    everyoneRole: select.value as ProjectShareRole,
  })
  select.value = sharing.value?.everyoneRole ?? 'use'
}

async function onPersonRoleChange(person: ProjectPerson, event: Event) {
  const select = event.target as HTMLSelectElement
  const role = select.value as ProjectShareRole
  const isSaved = await changeRole(person.id, role)

  if (!isSaved) {
    select.value = person.role

    return
  }

  if (person.isYou) {
    emit('changed')
  }
}

async function onAdd() {
  if (!await addPerson(email.value.trim(), newRole.value)) {
    return
  }

  email.value = ''
  newRole.value = 'use'
  useSuccessMessage('The person can open the project now')
}

async function onRemove(person: ProjectPerson) {
  if (await removePerson(person.id)) {
    useSuccessMessage(`${person.name} is not in the project any more`)
  }
}

async function onLeave() {
  if (await removePerson('me')) {
    emit('left')
  }
}

async function onMakeOwner(person: ProjectPerson) {
  const answer = await useConfirm({
    text: `Make ${person.name} the owner of ${props.projectName}?`,
    subtitle: 'You stay in the project, can edit it and keep your own '
      + 'memory notes. Your skills stop working in it, and only the new '
      + 'owner can give the project back.',
    actions: ['Make owner'],
    labelDecline: 'Cancel',
  })

  if (answer && await makeOwner(person.id)) {
    useSuccessMessage(`${person.name} owns the project now`)
    emit('changed')
  }
}
</script>
