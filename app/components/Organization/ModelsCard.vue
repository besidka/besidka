<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-models"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Models</h2>
      <p class="text-sm text-base-content/70">
        Which models members can chat with here. The models of voice follow
        the switch of Voice.
      </p>
    </div>
    <div
      v-if="!policy && editor.status.value === 'pending'"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!policy"
      message="The models did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <label
        class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid gap-1">
          <span class="font-bold">Every model</span>
          <span class="text-sm text-base-content/70">
            Also the ones that Besidka adds later. Turn it off to choose the
            models yourself.
          </span>
        </span>
        <input
          v-model="isEveryModel"
          type="checkbox"
          class="toggle mt-1 shrink-0"
          data-testid="organization-models-every"
          :disabled="isLocked"
        >
      </label>
      <template v-if="!isEveryModel">
        <UiSearchInput
          v-model="search"
          :is-searching="false"
          :show-keyboard-hint="false"
          placeholder="Search models"
          data-testid="organization-models-search"
        />
        <div class="grid gap-3">
          <OrganizationModelGroup
            v-for="group in directGroups"
            :key="group.id"
            :group-id="group.id"
            :label="group.label"
            :options="group.options"
            :chosen="chosen"
            :search="searchTerm"
            :disabled="isLocked"
            can-choose-all
            @choose="choose"
          />
          <p
            v-if="!directGroups.length && !gateways.length"
            class="text-sm text-base-content/70"
          >
            No model matches your search.
          </p>
          <OrganizationGatewayModelGroup
            v-for="gateway in gateways"
            :key="gateway.id"
            :gateway-id="gateway.id"
            :organization-id="organization.id"
            :has-key="gateway.hasKey"
            :chosen="chosen"
            :search="searchTerm"
            :disabled="isLocked"
            @choose="choose"
          />
        </div>
      </template>
      <div
        v-if="!isEveryModel || hasChanges"
        class="flex flex-wrap items-center gap-x-4 gap-y-2"
      >
        <UiButton
          :text="editor.isPending.value ? 'Saving...' : 'Save'"
          :disabled="isLocked || !hasChanges || Boolean(problem)"
          class="max-sm:btn-block"
          data-testid="organization-models-save"
          @click="save"
        />
        <p
          v-if="!isEveryModel"
          class="text-sm"
          :class="problem ? 'text-error' : 'text-base-content/70'"
          role="status"
          data-testid="organization-models-count"
        >
          {{ problem ?? countText }}
        </p>
      </div>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { GatewayId } from '#shared/types/gateways.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationPolicyEditor } from '~/composables/organization-policy'
import type { OrganizationModelOption } from '~/types/organization-models'
import { readAllowedModelKey } from '#shared/utils/allowed-models'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { ORGANIZATION_ALLOWED_MODELS_LIMIT } from '#shared/utils/organization-features'
import { enabledGateways } from '#shared/utils/provider-meta'

interface DirectModelGroup {
  id: string
  label: string
  options: OrganizationModelOption[]
}

const props = defineProps<{
  editor: OrganizationPolicyEditor
  organization: OrganizationDetail
}>()

const { providers } = getProviders()
const { hasKeyForProvider } = useKeyList(
  () => `/api/v1/organizations/${props.organization.slug}/keys`,
  () => `organization-keys:${props.organization.slug}`,
)

const isEveryModel = shallowRef<boolean>(true)
const chosen = shallowRef<ReadonlySet<string>>(new Set())
const search = shallowRef<string>('')
const searchTerm = computed<string>(() => search.value.trim())

const policy = computed(() => props.editor.policy.value)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

const allDirectGroups: DirectModelGroup[] = providers.map((provider) => {
  return {
    id: provider.id,
    label: provider.name,
    options: provider.models
      .filter(model => !isModelLegacy(model))
      .map(({ id, name }) => ({ key: id, name })),
  }
})

/** A search leaves only the providers that have a match. */
const directGroups = computed<DirectModelGroup[]>(() => {
  return allDirectGroups.filter(({ options }) => {
    return filterModelOptions(options, searchTerm.value).length > 0
  })
})

/** A gateway without a key stays while a model of it is chosen. */
const gateways = computed<{ id: GatewayId, hasKey: boolean }[]>(() => {
  const chosenGatewayIds = new Set([...chosen.value].map((key) => {
    return readAllowedModelKey(key).gatewayId
  }))

  return enabledGateways
    .map(id => ({ id, hasKey: hasKeyForProvider(id) }))
    .filter(({ id, hasKey }) => hasKey || chosenGatewayIds.has(id))
})

/**
 * A new list starts with every model, so nobody loses a model by accident.
 * It watches the content: every change on this page loads the policy again,
 * and the same list must not drop a choice that is not saved yet.
 */
watch(() => JSON.stringify(policy.value?.allowedModels), () => {
  const allowedModels = policy.value?.allowedModels

  if (allowedModels === undefined) {
    return
  }

  isEveryModel.value = allowedModels === null
  chosen.value = new Set(allowedModels ?? allDirectGroups.flatMap(
    ({ options }) => options.map(({ key }) => key),
  ))
}, { immediate: true })

const hasChanges = computed<boolean>(() => {
  const saved = policy.value?.allowedModels ?? null

  if (isEveryModel.value || !saved) {
    return isEveryModel.value !== (saved === null)
  }

  return saved.length !== chosen.value.size
    || saved.some(key => !chosen.value.has(key))
})

const countText = computed<string>(() => {
  return chosen.value.size === 1
    ? '1 model chosen'
    : `${chosen.value.size} models chosen`
})

const problem = computed<string | null>(() => {
  if (isEveryModel.value) {
    return null
  }

  if (!chosen.value.size) {
    return 'Choose at least one model.'
  }

  return chosen.value.size > ORGANIZATION_ALLOWED_MODELS_LIMIT
    ? `${countText.value}. Choose ${ORGANIZATION_ALLOWED_MODELS_LIMIT} or `
    + 'fewer.'
    : null
})

function choose(keys: string[], isChosen: boolean) {
  const next = new Set(chosen.value)

  for (const key of keys) {
    if (isChosen) {
      next.add(key)
    } else {
      next.delete(key)
    }
  }

  chosen.value = next
}

async function save() {
  const isSaved = await props.editor.save('models', {
    allowedModels: isEveryModel.value ? null : [...chosen.value],
  })

  if (isSaved) {
    useSuccessMessage(policy.value?.allowedModels
      ? 'Members can use the models that you chose'
      : 'Members can use every model')
  }
}
</script>
