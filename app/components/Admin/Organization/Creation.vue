<template>
  <section
    class="bubble rounded-box relative z-10 grid gap-4 p-6"
    data-testid="admin-organization-creation"
  >
    <div class="grid gap-1">
      <h2
        :id="headingId"
        class="text-lg font-bold"
      >
        Who can create organizations
      </h2>
      <p class="text-sm text-base-content/70">
        Organizations that exist stay as they are, whatever you pick.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
    >
      <span>The setting did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        @click="refresh()"
      />
    </div>
    <template v-else>
      <div class="grid gap-2">
        <div
          role="radiogroup"
          :aria-labelledby="headingId"
          :aria-describedby="hintId"
          class="tabs tabs-box tabs-sm w-full flex-nowrap"
        >
          <label
            v-for="mode in ORGANIZATION_CREATION_MODES"
            :key="mode"
            class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
          >
            <input
              v-model="pickedMode"
              type="radio"
              :name="`${headingId}-mode`"
              :aria-label="MODES[mode].label"
              :value="mode"
              :disabled="isPending || isClosed(mode)"
              :data-testid="`admin-organization-creation-${mode}`"
              @change="setMode(mode)"
            >
            {{ MODES[mode].label }}
          </label>
        </div>
        <p
          :id="hintId"
          class="text-sm text-base-content/70"
          data-testid="admin-organization-creation-hint"
        >
          {{ hint }}
        </p>
      </div>
      <template v-if="data.mode !== 'everyone'">
        <div class="grid gap-2">
          <h3 class="text-sm font-medium">Chosen people</h3>
          <ul
            v-if="data.people.length"
            class="grid divide-y divide-base-300"
            data-testid="admin-organization-creators"
          >
            <li
              v-for="person in data.people"
              :key="person.grantId"
              class="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <span class="grid min-w-0">
                <AdminUserEmail
                  :email="person.email ?? `Deleted account #${person.userId}`"
                  class="text-sm font-medium"
                />
                <span
                  v-if="person.name"
                  class="text-xs wrap-anywhere opacity-70"
                >
                  {{ person.name }}
                </span>
              </span>
              <UiCountdownButton
                text="Remove"
                :action-text="`Removing ${person.name ?? 'this person'}`"
                size="sm"
                outline
                class="hitslop"
                :disabled="isPending"
                :data-testid="`admin-organization-creator-${person.grantId}`"
                @confirm="removePerson(person.grantId)"
              />
            </li>
          </ul>
          <p
            v-else
            class="text-sm text-base-content/70"
            data-testid="admin-organization-creators-empty"
          >
            Nobody yet, so only site admins are on the list.
          </p>
        </div>
        <AdminUserSearch
          placeholder="Add a person by email or name"
          @select="addPerson"
        />
      </template>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationCreationMode } from '#shared/utils/features/admin-schemas'
import type { AdminSearchUser } from '~/utils/admin-features'
import { ORGANIZATION_CREATION_MODES } from '#shared/utils/features/admin-schemas'

const MODES: Record<
  OrganizationCreationMode,
  { label: string, hint: string }
> = {
  nobody: {
    label: 'Nobody',
    hint: 'Nobody can create one now, site admins included. The list of '
      + 'chosen people stays saved.',
  },
  chosen: {
    label: 'Chosen people',
    hint: 'Site admins and the people below can create one.',
  },
  everyone: {
    label: 'Everyone',
    hint: 'Everyone who has the Organizations feature can create one. This '
      + 'does not give the feature to anybody.',
  },
}

const headingId = useId()
const hintId = useId()
const { isPending, run } = useOrganizationChange()

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/organizations/creation',
  { key: 'admin-organization-creation' },
)

type SavedMode = NonNullable<typeof data.value>['mode']

const pickedMode = shallowRef<SavedMode | null>(null)

watch(data, (value) => {
  pickedMode.value = value?.mode ?? null
}, { immediate: true })

const hint = computed<string>(() => {
  const mode = data.value?.mode ?? 'chosen'
  const text = mode === 'custom'
    ? 'A rule from the Features page is in use. Your pick here replaces it.'
    : MODES[mode].hint

  return data.value?.canOpenToEveryone
    ? text
    : `${text} Everyone is locked while the site cannot open features.`
})

function isClosed(mode: OrganizationCreationMode): boolean {
  return mode === 'everyone' && !data.value?.canOpenToEveryone
}

async function setMode(mode: OrganizationCreationMode) {
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch('/api/v1/admin/organizations/creation', {
        method: 'PUT',
        body: { mode },
      })
    })
  }, 'Failed to save who can create organizations')

  if (!isSaved) {
    pickedMode.value = data.value?.mode ?? null

    return
  }

  await refresh()
  useSuccessMessage('Saved')
}

async function addPerson(user: AdminSearchUser) {
  if (data.value?.people.some(person => person.userId === user.id)) {
    useSuccessMessage(`${user.email} is already on the list`)

    return
  }

  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch('/api/v1/admin/organizations/creation/people', {
        method: 'POST',
        body: { userId: user.id },
      })
    })
  }, 'Failed to add the person')

  if (isSaved) {
    await refresh()
    useSuccessMessage(`${user.email} is on the list`)
  }
}

async function removePerson(grantId: number) {
  const isSaved = await run(() => {
    return withAdminStepUp(() => {
      return $fetch(`/api/v1/admin/features/grants/${grantId}/revoke`, {
        method: 'POST',
      })
    })
  }, 'Failed to remove the person')

  if (isSaved) {
    await refresh()
    useSuccessMessage('Removed from the list')
  }
}
</script>
