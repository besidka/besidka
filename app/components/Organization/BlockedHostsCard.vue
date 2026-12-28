<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-blocked-hosts"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Blocked addresses</h2>
      <p class="text-sm text-base-content/70">
        Nobody can use a connector at these addresses here, also when it is on
        the list.
      </p>
    </div>
    <div
      v-if="!data && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The blocked addresses did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <p
        v-if="!data.blockedHosts.length"
        class="text-sm text-base-content/70"
        data-testid="organization-blocked-hosts-empty"
      >
        No address is blocked.
      </p>
      <ul
        v-else
        class="grid divide-y divide-base-300"
      >
        <li
          v-for="blocked in data.blockedHosts"
          :key="blocked.id"
          class="flex flex-wrap items-center justify-between gap-3 py-3"
          :data-testid="`organization-blocked-host-${blocked.id}`"
        >
          <span class="min-w-0 font-medium wrap-anywhere">
            {{ blocked.host }}
          </span>
          <UiButton
            text="Unblock"
            size="sm"
            mode="default"
            outline
            normal-case
            class="hitslop pointer-coarse:min-h-12"
            :aria-label="`Unblock ${blocked.host}`"
            :disabled="isLocked"
            :data-testid="`organization-blocked-host-unblock-${blocked.id}`"
            @click="unblock(blocked)"
          />
        </li>
      </ul>
      <UiForm
        v-if="data.blockedHosts.length < MAX_ORGANIZATION_BLOCKED_HOSTS"
        ref="form"
        class="p-0!"
        @submit="block"
      >
        <div class="grid gap-6">
          <UiFormFieldset>
            <UiFormInput
              v-model="address"
              label="Address"
              autocomplete="off"
              placeholder="mcp.example.com"
              note="Everything under it is blocked too: example.com also
                blocks mcp.example.com."
              :rules="blockedHostRules"
              :disabled="isLocked"
              data-testid="organization-blocked-host-input"
            />
          </UiFormFieldset>
          <div>
            <UiButton
              type="submit"
              text="Block address"
              icon-name="lucide:ban"
              :disabled="isLocked"
              class="max-sm:btn-block"
              data-testid="organization-blocked-host-add"
            />
          </div>
        </div>
      </UiForm>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationBlockedHostItem } from '#shared/types/organization-connectors.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationConnectorsEditor } from '~/composables/organization-connectors'
import type { ValidationRule } from '~/types/validation.d'
import {
  MAX_ORGANIZATION_BLOCKED_HOSTS,
  normalizeBlockedHostInput,
} from '#shared/utils/organization-connectors'
import UiForm from '~/components/ui/Form.vue'

const props = defineProps<{
  editor: OrganizationConnectorsEditor
  organization: OrganizationDetail
}>()

const blockedHostRules: ValidationRule[] = [
  {
    validate: value => normalizeBlockedHostInput(String(value)) !== null,
    message: 'Enter an address such as mcp.example.com',
  },
]

const form = useTemplateRef<{ resetValidation: () => void }>('form')
const address = shallowRef<string>('')

const data = computed(() => props.editor.data.value)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

async function block() {
  const isBlocked = await props.editor.change(
    '/blocked-hosts',
    'POST',
    'The address was not blocked',
    { address: address.value },
  )

  if (!isBlocked) {
    return
  }

  useSuccessMessage(`${normalizeBlockedHostInput(address.value)} is blocked`)
  address.value = ''
  form.value?.resetValidation()
}

async function unblock({ id, host }: OrganizationBlockedHostItem) {
  if (await props.editor.change(
    `/blocked-hosts/${id}`,
    'DELETE',
    'The address is still blocked',
  )) {
    useSuccessMessage(`${host} is no longer blocked`)
  }
}
</script>
