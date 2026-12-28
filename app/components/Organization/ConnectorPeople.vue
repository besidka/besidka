<template>
  <div
    class="grid grid-cols-[minmax(0,1fr)] gap-4 rounded-box bg-base-200/60 p-4"
    :data-testid="`organization-connector-people-panel-${connector.id}`"
  >
    <label class="grid gap-1">
      <span class="text-sm font-bold">Who can use it</span>
      <select
        :key="selectKey"
        class="select select-sm w-full pointer-coarse:min-h-12 sm:w-80"
        :value="connector.access"
        :disabled="editor.isPending.value"
        data-testid="organization-connector-access"
        @change="onAccessChange"
      >
        <option value="everyone">Everyone</option>
        <option value="chosen">Chosen people</option>
      </select>
      <span class="text-xs opacity-70">
        {{ connector.access === 'everyone'
          ? 'Every member, also people who join later.'
          : 'Only the people below. Owners and admins need a place on the '
            + 'list too.' }}
      </span>
    </label>
    <template v-if="connector.access === 'chosen'">
      <div
        v-if="status === 'pending' && !data"
        class="skeleton skeleton--default h-12 w-full"
      />
      <OrganizationLoadError
        v-else-if="!data"
        message="The people did not load."
        @retry="refresh()"
      />
      <template v-else>
        <p
          v-if="!data.people.length"
          class="text-sm"
          data-testid="organization-connector-people-empty"
        >
          Nobody is chosen yet, so nobody can use it.
        </p>
        <ul
          v-else
          class="grid divide-y divide-base-300"
        >
          <li
            v-for="person in data.people"
            :key="person.id"
            class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
            :data-testid="`organization-connector-person-${person.id}`"
          >
            <div class="grid min-w-0">
              <span class="font-medium wrap-anywhere">{{ person.name }}</span>
              <span class="text-xs opacity-70">
                <AdminUserEmail :email="person.email" />
              </span>
            </div>
            <UiCountdownButton
              text="Remove"
              :action-text="`Removing ${person.name}`"
              size="sm"
              outline
              class="hitslop pointer-coarse:min-h-12"
              :disabled="editor.isPending.value"
              :data-testid="`organization-connector-person-remove-${person.id}`"
              @confirm="remove(person)"
            />
          </li>
        </ul>
        <form
          class="flex flex-wrap items-end gap-3"
          novalidate
          data-testid="organization-connector-person-form"
          @submit.prevent="add"
        >
          <label class="grid w-full gap-1 sm:w-80">
            <span class="text-sm font-medium">Email of a member</span>
            <input
              v-model="email"
              type="email"
              inputmode="email"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              class="input input-sm w-full pointer-coarse:min-h-12"
              :disabled="editor.isPending.value"
              data-testid="organization-connector-person-email"
            >
          </label>
          <UiButton
            type="submit"
            text="Add person"
            size="sm"
            normal-case
            class="hitslop pointer-coarse:min-h-12"
            :disabled="editor.isPending.value || !email.trim()"
            data-testid="organization-connector-person-add"
          />
        </form>
      </template>
    </template>
  </div>
</template>
<script setup lang="ts">
import type {
  OrganizationConnectorItem,
  OrganizationConnectorPeoplePayload,
  OrganizationConnectorPersonItem,
} from '#shared/types/organization-connectors.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'

const props = defineProps<{
  connector: OrganizationConnectorItem
  editor: OrganizationConnectorsEditor
}>()

const email = shallowRef<string>('')
/** A new key draws the select again with the saved choice. */
const selectKey = shallowRef<number>(0)

const { data, status, refresh } = await useLazyFetch<
  OrganizationConnectorPeoplePayload
>(
  () => `${props.editor.path}/${props.connector.id}/people` as `/api/${string}`,
  { key: `organization-connector-people:${props.connector.id}` },
)

async function onAccessChange(event: Event) {
  const access = (event.target as HTMLSelectElement).value
  const isSaved = await props.editor.change(
    `/${props.connector.id}`,
    'PUT',
    'The setting was not saved',
    { access },
  )

  selectKey.value++

  if (isSaved) {
    useSuccessMessage(access === 'everyone'
      ? `Everyone can use ${props.connector.title}`
      : `Only chosen people can use ${props.connector.title}`)
  }
}

async function add() {
  const isAdded = await props.editor.change(
    `/${props.connector.id}/people`,
    'POST',
    'The person was not added',
    { email: email.value.trim() },
  )

  if (isAdded) {
    email.value = ''
    await refresh()
    useSuccessMessage(`This person can use ${props.connector.title}`)
  }
}

async function remove(person: OrganizationConnectorPersonItem) {
  const isRemoved = await props.editor.change(
    `/${props.connector.id}/people/${person.id}`,
    'DELETE',
    'The person was not removed',
  )

  await refresh()

  if (isRemoved) {
    useSuccessMessage(
      `${person.name} can no longer use ${props.connector.title}`,
    )
  }
}
</script>
