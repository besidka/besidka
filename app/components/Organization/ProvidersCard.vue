<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-providers"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Providers and gateways</h2>
      <p class="text-sm text-base-content/70">
        One that is off is not in the model picker, and nothing here runs on
        its key: no chat, voice or deep research. Its models can still come
        through a gateway that is on.
      </p>
    </div>
    <div
      v-if="!policy && editor.status.value === 'pending'"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
      <div class="skeleton skeleton--default h-12 w-full" />
    </div>
    <OrganizationLoadError
      v-else-if="!policy"
      message="The providers did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <OrganizationAllSwitches
        name="organization-providers"
        :disabled="isLocked"
        :can-turn-off="rows.some(row => row.isShown)"
        :can-turn-on="rows.some(row => !row.isShown)"
        @switch="switchAll"
      />
      <div
        v-if="!rows.some(row => row.isShown)"
        role="status"
        class="alert alert-warning alert-soft"
        data-testid="organization-providers-none"
      >
        <Icon
          name="lucide:triangle-alert"
          size="16"
          class="shrink-0"
          aria-hidden="true"
        />
        <span>
          Everything is off, so nobody can chat here. Turn on what members
          should use.
        </span>
      </div>
      <ul class="grid divide-y divide-base-300">
        <li
          v-for="row in rows"
          :key="row.keyProviderId"
          class="py-4 first:pt-0 last:pb-0"
          :data-testid="`organization-provider-${row.id}`"
        >
          <label
            class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
          >
            <span class="flex min-w-0 items-start gap-3">
              <ProviderIcon
                :provider-id="row.id"
                :label="row.label"
                class="mt-0.5 !size-5 shrink-0"
              />
              <span class="grid min-w-0 gap-1">
                <span class="font-bold">{{ row.label }}</span>
                <span class="text-sm text-base-content/70">
                  {{ row.isGateway ? 'Gateway' : 'Provider' }}{{
                    row.hasKey ? '' : ', the organization has no key for it' }}
                </span>
              </span>
            </span>
            <input
              type="checkbox"
              class="toggle mt-1 shrink-0"
              :data-testid="`organization-provider-toggle-${row.id}`"
              :checked="row.isShown"
              :disabled="isLocked"
              @change="onToggle(row, $event)"
            >
          </label>
        </li>
      </ul>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationModelProvider } from '#shared/utils/organization-models'
import type { OrganizationPolicyEditor } from '~/composables/organization-policy'
import { ORGANIZATION_MODEL_PROVIDERS } from '#shared/utils/organization-models'

interface ProviderRow extends OrganizationModelProvider {
  isShown: boolean
  hasKey: boolean
}

const props = defineProps<{
  editor: OrganizationPolicyEditor
  organization: OrganizationDetail
}>()

const { hasKeyForProvider } = useKeyList(
  () => `/api/v1/organizations/${props.organization.slug}/keys`,
  () => `organization-keys:${props.organization.slug}`,
)

const policy = computed(() => props.editor.policy.value)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

const rows = computed<ProviderRow[]>(() => {
  return ORGANIZATION_MODEL_PROVIDERS.map((provider) => {
    return {
      ...provider,
      isShown: !policy.value?.hiddenProviders.includes(provider.keyProviderId),
      hasKey: hasKeyForProvider(provider.id),
    }
  })
})

async function onToggle(row: ProviderRow, event: Event) {
  const input = event.target as HTMLInputElement
  const isShown = input.checked
  const isSaved = await props.editor.save('providers', {
    providers: [row.keyProviderId],
    isShown,
  })

  if (isSaved) {
    useSuccessMessage(`${row.label} is ${isShown ? 'on' : 'off'} for members`)
  }

  input.checked = !policy.value?.hiddenProviders.includes(row.keyProviderId)
}

async function switchAll(isShown: boolean) {
  const isSaved = await props.editor.save('providers', {
    providers: rows.value
      .filter(row => row.isShown !== isShown)
      .map(({ keyProviderId }) => keyProviderId),
    isShown,
  })

  if (isSaved) {
    useSuccessMessage(isShown
      ? 'Every provider and gateway is on for members'
      : 'Every provider and gateway is off for members')
  }
}
</script>
