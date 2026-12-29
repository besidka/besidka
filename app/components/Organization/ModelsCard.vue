<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-models"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Models</h2>
      <p class="text-sm text-base-content/70">
        Which models members can chat with here. The models of dictation,
        voice chat and read aloud follow their switches in Features.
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
      <fieldset
        v-if="isEveryModel"
        class="grid gap-2"
        :disabled="isLocked"
      >
        <legend
          id="organization-models-price-title"
          class="mb-1 font-bold"
        >
          Highest price
        </legend>
        <p
          id="organization-models-price-description"
          class="text-sm text-base-content/70"
          data-testid="organization-models-price-description"
        >
          {{ priceText }}
        </p>
        <div
          role="radiogroup"
          class="tabs tabs-box tabs-sm w-full"
          aria-labelledby="organization-models-price-title"
          aria-describedby="organization-models-price-description"
        >
          <label
            v-for="option in PRICE_OPTIONS"
            :key="option.label"
            class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
          >
            <input
              type="radio"
              name="organization-models-price"
              :aria-label="option.ariaLabel"
              :value="option.value ?? 'any'"
              :checked="highestPrice === option.value"
              :data-testid="`organization-models-price-${option.testId}`"
              @change="highestPrice = option.value"
            >
            <span>{{ option.label }}</span>
          </label>
        </div>
      </fieldset>
      <template v-else>
        <UiSearchInput
          v-model="search"
          :is-searching="false"
          :show-keyboard-hint="false"
          placeholder="Search models"
          data-testid="organization-models-search"
        />
        <OrganizationAllSwitches
          v-if="!searchTerm"
          name="organization-models"
          off-text="Choose none"
          on-text="Choose all direct models"
          :disabled="isLocked"
          :can-turn-off="shownChosen.length > 0"
          :can-turn-on="directKeys.some(key => !chosen.has(key))"
          @switch="chooseAll"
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
import type { OrganizationHighestPrice } from '#shared/utils/organization-models'
import { isAllowedModel, readAllowedModelKey } from '#shared/utils/allowed-models'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { ORGANIZATION_ALLOWED_MODELS_LIMIT } from '#shared/utils/organization-features'
import { enabledGateways, providerMeta } from '#shared/utils/provider-meta'
import { NO_OFF_TOOLS } from '#shared/utils/tool-switches'

interface DirectModelGroup {
  id: string
  label: string
  options: OrganizationModelOption[]
}

const PRICE_OPTIONS: {
  value: OrganizationHighestPrice | null
  label: string
  ariaLabel: string
  testId: string
}[] = [
  { value: null, label: 'Any', ariaLabel: 'Any price', testId: 'any' },
  { value: '$$$', label: '$$$', ariaLabel: 'Up to $$$', testId: 'high' },
  { value: '$$', label: '$$', ariaLabel: 'Up to $$', testId: 'medium' },
  { value: '$', label: '$', ariaLabel: 'Only $', testId: 'low' },
]

/** How many models the text names before it only counts them. */
const NAMED_MODELS = 3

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
const highestPrice = shallowRef<OrganizationHighestPrice | null>(null)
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
      .map(({ id, name, priceTier }) => ({ key: id, name, priceTier })),
  }
})

const hiddenProviders = computed<ReadonlySet<string>>(() => {
  return new Set(policy.value?.hiddenProviders)
})

/** Without the providers that are off, whose models nobody sees. */
const shownDirectGroups = computed<DirectModelGroup[]>(() => {
  return allDirectGroups.filter(({ id }) => {
    return !hiddenProviders.value.has(providerMeta[id]?.keyProviderId ?? id)
  })
})

const directKeys = computed<string[]>(() => {
  return shownDirectGroups.value.flatMap(({ options }) => {
    return options.map(({ key }) => key)
  })
})

/** A search leaves only the providers that have a match. */
const directGroups = computed<DirectModelGroup[]>(() => {
  return shownDirectGroups.value.filter(({ options }) => {
    return filterModelOptions(options, searchTerm.value).length > 0
  })
})

/** The direct models that stay under this price. */
function listDirectKeys(price: OrganizationHighestPrice | null): string[] {
  return directKeys.value.filter((modelId) => {
    return isAllowedModel({
      allowedModels: null,
      hiddenProviders: hiddenProviders.value,
      highestPrice: price,
      offTools: NO_OFF_TOOLS,
    }, { modelId })
  })
}

const priceText = computed<string>(() => {
  if (!highestPrice.value) {
    return 'Hide expensive models, also the ones that Besidka adds later. '
      + 'The signs are the same as in the model picker.'
  }

  const left = new Set(listDirectKeys(highestPrice.value))
  const hiddenNames = shownDirectGroups.value.flatMap(({ options }) => {
    return options.filter(({ key }) => !left.has(key)).map(({ name }) => name)
  })
  const names = hiddenNames.length > NAMED_MODELS
    ? [
      ...hiddenNames.slice(0, NAMED_MODELS),
      `${hiddenNames.length - NAMED_MODELS} more`,
    ]
    : hiddenNames
  const list = new Intl.ListFormat('en-US', { type: 'conjunction' })
    .format(names)

  return `${names.length ? `Hides ${list}. ` : ''}Gateway models `
    + 'follow the same limit, and one without a known price is hidden too.'
})

/** A gateway without a key stays while a model of it is chosen. */
const gateways = computed<{ id: GatewayId, hasKey: boolean }[]>(() => {
  const chosenGatewayIds = new Set([...chosen.value].map((key) => {
    return readAllowedModelKey(key).gatewayId
  }))

  return enabledGateways
    .filter((id) => {
      return !hiddenProviders.value.has(providerMeta[id]?.keyProviderId ?? id)
    })
    .map(id => ({ id, hasKey: hasKeyForProvider(id) }))
    .filter(({ id, hasKey }) => hasKey || chosenGatewayIds.has(id))
})

/** The choice under a provider that is off stays saved, but does not count. */
const shownChosen = computed<string[]>(() => {
  return [...chosen.value].filter((key) => {
    const { gatewayId, modelId } = readAllowedModelKey(key)
    const providerId = gatewayId ?? getModel(modelId).provider?.id ?? ''

    return !hiddenProviders.value.has(
      providerMeta[providerId]?.keyProviderId ?? providerId,
    )
  })
})

/**
 * A new list starts with every model that members see now, so nobody loses a
 * model by accident.
 * It watches the content: every change on this page loads the policy again,
 * and the same list must not drop a choice that is not saved yet.
 */
watch(() => JSON.stringify([
  policy.value?.allowedModels,
  policy.value?.highestPrice,
]), () => {
  if (!policy.value) {
    return
  }

  const { allowedModels } = policy.value

  isEveryModel.value = allowedModels === null
  highestPrice.value = policy.value.highestPrice
  chosen.value = new Set(
    allowedModels ?? listDirectKeys(policy.value.highestPrice),
  )
}, { immediate: true })

/** A new list also follows a price that is picked but not saved. */
watch(highestPrice, (price) => {
  if (policy.value && !policy.value.allowedModels) {
    chosen.value = new Set(listDirectKeys(price))
  }
})

const hasChanges = computed<boolean>(() => {
  const saved = policy.value?.allowedModels ?? null

  if (isEveryModel.value && !saved) {
    return highestPrice.value !== (policy.value?.highestPrice ?? null)
  }

  if (isEveryModel.value || !saved) {
    return true
  }

  return saved.length !== chosen.value.size
    || saved.some(key => !chosen.value.has(key))
})

const countText = computed<string>(() => {
  return shownChosen.value.length === 1
    ? '1 model chosen'
    : `${shownChosen.value.length} models chosen`
})

const problem = computed<string | null>(() => {
  if (isEveryModel.value) {
    return null
  }

  if (!shownChosen.value.length) {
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

function chooseAll(isChosen: boolean) {
  choose(isChosen ? directKeys.value : shownChosen.value, isChosen)
}

async function save() {
  const isSaved = await props.editor.save('models', {
    allowedModels: isEveryModel.value ? null : [...chosen.value],
    highestPrice: isEveryModel.value ? highestPrice.value : null,
  })

  if (isSaved) {
    useSuccessMessage(policy.value?.allowedModels
      ? 'Members can use the models that you chose'
      : policy.value?.highestPrice
        ? `Members can use every model up to ${policy.value.highestPrice}`
        : 'Members can use every model')
  }
}
</script>
