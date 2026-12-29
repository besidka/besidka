<template>
  <section
    class="bubble rounded-box grid gap-6 p-6"
    :aria-labelledby="headingId"
    :data-testid="`admin-site-offer-${offer?.id ?? 'new'}`"
  >
    <div class="grid gap-1">
      <div class="flex flex-wrap items-center gap-2">
        <ProviderIcon
          v-if="offer && providerIconId"
          :provider-id="providerIconId"
          class="!size-5 shrink-0"
        />
        <h2
          :id="headingId"
          class="text-lg font-bold"
        >
          {{ offer ? providerLabel : 'New offer' }}
        </h2>
        <span
          v-if="state"
          class="badge badge-soft badge-sm"
          :class="SITE_OFFER_BADGES[state].class"
          data-testid="admin-site-offer-state"
        >
          {{ SITE_OFFER_BADGES[state].label }}
        </span>
      </div>
      <p class="text-sm text-base-content/70">
        {{ stateText }}
      </p>
    </div>
    <template v-if="offer || providerOptions.length">
      <label
        v-if="!offer"
        class="grid gap-1"
      >
        <span class="text-sm font-medium">Provider key</span>
        <select
          v-model="chosenProvider"
          class="select w-full"
          :disabled="isPending"
          data-testid="admin-site-offer-provider"
        >
          <option
            :value="null"
            disabled
          >
            Choose a provider
          </option>
          <option
            v-for="option in providerOptions"
            :key="option.id"
            :value="option.id"
          >
            {{ option.label }}
          </option>
        </select>
      </label>
      <template v-if="provider">
        <div class="grid gap-3">
          <div class="grid gap-1">
            <h3 class="text-sm font-medium">Free chat models</h3>
            <p class="text-xs text-base-content/70">
              {{ defaultHint }}
            </p>
          </div>
          <ol
            v-if="chosenModels.length"
            class="grid divide-y divide-base-300"
            data-testid="admin-site-offer-chosen"
          >
            <li
              v-for="(model, index) in chosenModels"
              :key="model.id"
              class="flex items-center justify-between gap-3 py-2 pointer-coarse:min-h-12"
            >
              <span class="grid min-w-0 gap-0.5">
                <span class="text-sm font-medium wrap-anywhere">
                  {{ model.name }}
                </span>
                <span
                  v-if="model.priceText"
                  class="text-xs text-base-content/70 tabular-nums"
                >
                  {{ model.priceText }}
                </span>
                <span
                  v-if="model.warning"
                  class="text-xs text-warning"
                >
                  {{ model.warning }}
                </span>
              </span>
              <span
                v-if="index === 0 && chosenModels.length > 1"
                class="badge badge-soft badge-sm shrink-0"
              >
                First
              </span>
              <UiButton
                v-else-if="index > 0"
                text="Make first"
                size="sm"
                mode="default"
                ghost
                normal-case
                class="hitslop shrink-0 whitespace-nowrap pointer-coarse:min-h-12"
                :aria-label="`Make ${model.name} the first one`"
                :disabled="isPending"
                @click="makeFirst(model.id)"
              />
            </li>
          </ol>
          <UiSearchInput
            v-if="isSearchShown"
            v-model="search"
            :is-searching="false"
            :show-keyboard-hint="false"
            placeholder="Search models"
            data-testid="admin-site-offer-search"
          />
          <OrganizationModelGroup
            v-model:open="isListOpen"
            :group-id="provider"
            :label="offer || !providerLabel
              ? 'Choose models'
              : `Models of ${providerLabel}`"
            :options="options"
            :chosen="new Set(chosen)"
            :search="search.trim()"
            :disabled="isPending"
            @choose="choose"
          >
            <template
              v-if="isGateway && !models"
              #status
            >
              <div
                v-if="!catalogError"
                class="p-3"
              >
                <div class="skeleton skeleton--default h-12 w-full" />
              </div>
              <OrganizationLoadError
                v-else
                class="p-3"
                :message="catalogError"
                @retry="loadCatalog"
              />
            </template>
          </OrganizationModelGroup>
        </div>
        <div class="grid gap-4">
          <div class="grid gap-1">
            <h3 class="text-sm font-medium">What works in these chats</h3>
            <p class="text-xs text-base-content/70">
              People see what is off before they send a message. With a key of
              their own everything works as always.
            </p>
          </div>
          <ul class="grid divide-y divide-base-300">
            <li
              v-for="tool in OFFER_TOOL_SWITCHES"
              :key="tool.key"
              class="grid gap-3 py-4 first:pt-0 last:pb-0"
              :data-testid="`admin-site-offer-tool-${tool.key}`"
            >
              <label
                class="flex items-start justify-between gap-4 pointer-coarse:min-h-12"
                :class="{ 'cursor-pointer': !tool.lockedReason }"
              >
                <span class="grid gap-1">
                  <span class="text-sm">{{ tool.title }}</span>
                  <span class="text-xs text-base-content/70">
                    {{ tool.description }}
                  </span>
                  <span
                    v-if="tool.lockedReason"
                    class="text-xs font-medium"
                    :data-testid="`admin-site-offer-tool-locked-${tool.key}`"
                  >
                    Not available yet. {{ tool.lockedReason }}
                  </span>
                </span>
                <input
                  v-model="tools[tool.key]"
                  type="checkbox"
                  class="toggle mt-1 shrink-0"
                  :disabled="isPending || Boolean(tool.lockedReason)"
                  :data-testid="`admin-site-offer-tool-toggle-${tool.key}`"
                >
              </label>
            </li>
          </ul>
        </div>
        <div class="grid gap-3">
          <div class="grid gap-1">
            <h3 class="text-sm font-medium">Spending limits</h3>
            <p class="text-xs text-base-content/70">
              In USD. A day starts at 00:00 UTC. At the first three limits
              people wait for the next day. When a message does not fit into
              the last one, the offer stops for all its models. A network is
              one internet connection, such as a home, an office or a school,
              with all its accounts.
            </p>
          </div>
          <div class="grid gap-2">
            <div class="grid gap-3 md:grid-cols-2">
              <label
                v-for="limit in LIMIT_FIELDS"
                :key="limit.key"
                class="grid gap-1"
              >
                <span class="text-sm font-medium">{{ limit.label }}</span>
                <input
                  v-model="limits[limit.key]"
                  type="number"
                  inputmode="decimal"
                  :min="lowestLimit"
                  step="0.01"
                  class="input w-full"
                  :class="{ 'input-error': isLimitWrong(limit.key) }"
                  :aria-invalid="isLimitWrong(limit.key)"
                  :aria-describedby="limitsHintId"
                  :disabled="isPending"
                  :data-testid="`admin-site-offer-limit-${limit.key}`"
                >
              </label>
            </div>
            <p
              :id="limitsHintId"
              class="text-xs text-base-content/70"
              data-testid="admin-site-offer-limits-hint"
            >
              {{ limitsHint }}
            </p>
          </div>
        </div>
        <div class="grid gap-3">
          <div class="grid gap-1">
            <h3 class="text-sm font-medium">Who can use it</h3>
            <p class="text-xs text-base-content/70">
              Only accounts with a verified email. An offer can also ask for an
              older account, so a new one made only for free messages does not
              get them.
            </p>
          </div>
          <div class="grid gap-2">
            <div class="grid gap-3 md:grid-cols-2">
              <label class="grid gap-1">
                <span class="text-sm font-medium">Account age in days</span>
                <input
                  v-model="accountAge"
                  type="number"
                  inputmode="numeric"
                  min="1"
                  :max="MAX_ACCOUNT_AGE_DAYS"
                  step="1"
                  class="input w-full"
                  :class="{ 'input-error': isAccountAgeWrong }"
                  :aria-invalid="isAccountAgeWrong"
                  :aria-describedby="accountAgeHintId"
                  :disabled="isPending"
                  data-testid="admin-site-offer-account-age"
                >
              </label>
            </div>
            <p
              :id="accountAgeHintId"
              class="text-xs text-base-content/70"
            >
              Leave it empty to let new people in at once.
            </p>
          </div>
        </div>
        <div class="grid gap-2">
          <div class="grid gap-3 md:grid-cols-2">
            <label class="grid gap-1">
              <span class="text-sm font-medium">First day</span>
              <input
                v-model="startsOn"
                type="date"
                class="input w-full"
                :aria-describedby="datesHintId"
                :disabled="isPending"
                data-testid="admin-site-offer-starts-on"
              >
            </label>
            <label class="grid gap-1">
              <span class="text-sm font-medium">Last day</span>
              <input
                v-model="endsOn"
                type="date"
                class="input w-full"
                :min="startsOn || undefined"
                :aria-describedby="datesHintId"
                :disabled="isPending"
                data-testid="admin-site-offer-ends-on"
              >
            </label>
          </div>
          <p
            :id="datesHintId"
            class="text-xs text-base-content/70"
          >
            Whole days in UTC, both included. Leave a day empty for no limit.
          </p>
        </div>
        <div class="grid gap-4">
          <div class="grid gap-1">
            <h3 class="text-sm font-medium">Banner</h3>
            <p class="text-xs text-base-content/70">
              It announces the offer above the chats while the offer is open.
              People with a key that pays do not see it. A person who closes it
              never sees it again for this offer, also after you change the
              offer.
            </p>
          </div>
          <label
            class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
          >
            <span class="grid gap-1">
              <span class="text-sm">Show the banner</span>
              <span
                class="text-xs text-base-content/70"
                data-testid="admin-site-offer-banner-text"
              >
                {{ bannerText }}
              </span>
            </span>
            <input
              v-model="showsBanner"
              type="checkbox"
              class="toggle mt-1 shrink-0"
              :disabled="isPending"
              data-testid="admin-site-offer-banner"
            >
          </label>
        </div>
        <div class="grid gap-3">
          <p
            v-if="hint"
            class="text-sm"
            :class="problem ? 'text-error' : 'text-base-content/70'"
            role="status"
            data-testid="admin-site-offer-hint"
          >
            {{ hint }}
          </p>
          <div class="flex flex-wrap items-center gap-4">
            <UiButton
              :text="offer ? 'Save' : 'Save the offer'"
              normal-case
              size="sm"
              class="hitslop pointer-coarse:min-h-12"
              :disabled="isPending || !hasChanges || Boolean(problem)"
              data-testid="admin-site-offer-save"
              @click="save"
            />
            <template v-if="offer">
              <UiButton
                v-if="offer.isOpen"
                text="Stop now"
                mode="error"
                outline
                normal-case
                size="sm"
                class="hitslop pointer-coarse:min-h-12"
                :disabled="isPending"
                data-testid="admin-site-offer-stop"
                @click="setOpen(false)"
              />
              <UiButton
                v-else
                text="Open the offer"
                mode="default"
                outline
                normal-case
                size="sm"
                class="hitslop pointer-coarse:min-h-12"
                :disabled="isPending || hasChanges || state === 'ended'"
                data-testid="admin-site-offer-open"
                @click="setOpen(true)"
              />
              <UiCountdownButton
                text="Delete"
                :action-text="`Deleting the offer of ${providerLabel}`"
                size="sm"
                outline
                class="hitslop pointer-coarse:min-h-12"
                :disabled="isPending"
                data-testid="admin-site-offer-delete"
                @confirm="deleteOffer"
              />
            </template>
          </div>
        </div>
      </template>
    </template>
  </section>
</template>
<script setup lang="ts">
import type {
  OfferableModel,
  SiteOffer,
  SiteOfferLimits,
} from '#shared/types/site-offers.d'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { OfferTools } from '#shared/utils/site-offer-tools'
import type { SiteOfferState } from '#shared/utils/site-offers'
import type { OrganizationModelOption } from '~/types/organization-models'
import { parseError } from 'evlog'
import {
  DEFAULT_NETWORK_DAILY_LIMIT,
  DEFAULT_PERSON_DAILY_LIMIT,
  DEFAULT_SITE_DAILY_LIMIT,
  formatOfferAmount,
  MAX_ACCOUNT_AGE_DAYS,
  MAX_OFFER_LIMIT,
} from '#shared/utils/free-access-limits'
import { utcDateToday } from '#shared/utils/model-lifecycle'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import {
  listOffOfferTools,
  listOfferToolSwitches,
  readOfferTools,
} from '#shared/utils/site-offer-tools'
import {
  getKeyGatewayId,
  getLowestOfferLimit,
  getSiteOfferState,
  isChatKeyProvider,
  listOfferableDirectModels,
  SITE_OFFER_MODELS_LIMIT,
} from '#shared/utils/site-offers'

interface ChosenModel {
  id: string
  name: string
  priceText: string | null
  warning: string | null
}

const props = defineProps<{
  /** Null for the form of a new offer. */
  offer: SiteOffer | null
  /** The providers whose key on this site can pay. */
  payingProviders: SiteKeyProviderId[]
  /** Models of this provider that another offer opens today. */
  freeElsewhere?: readonly string[]
}>()

const emit = defineEmits<{
  changed: []
}>()

/** A longer list gets a search field. */
const SEARCH_FROM_MODELS = 15

const OFFER_TOOL_SWITCHES = listOfferToolSwitches()

type LimitKey = keyof SiteOfferLimits

const LIMIT_FIELDS: readonly { key: LimitKey, label: string }[] = [
  { key: 'personDailyLimit', label: 'One person a day' },
  { key: 'networkDailyLimit', label: 'One network a day' },
  { key: 'siteDailyLimit', label: 'Everybody a day' },
  { key: 'totalLimit', label: 'In total' },
]

const headingId = useId()
const limitsHintId = useId()
const accountAgeHintId = useId()
const datesHintId = useId()
const { isPending, run } = useOrganizationChange()

const chosenProvider = shallowRef<SiteKeyProviderId | null>(null)
const chosen = shallowRef<readonly string[]>([])
const startsOn = shallowRef<string>('')
const endsOn = shallowRef<string>('')
const tools = ref<OfferTools>(readOfferTools(null))
/** An empty number field gives an empty string. */
const limits = ref<Record<LimitKey, number | string>>({
  personDailyLimit: DEFAULT_PERSON_DAILY_LIMIT,
  networkDailyLimit: DEFAULT_NETWORK_DAILY_LIMIT,
  siteDailyLimit: DEFAULT_SITE_DAILY_LIMIT,
  totalLimit: '',
})
const accountAge = shallowRef<number | string>('')
const showsBanner = shallowRef<boolean>(true)
const search = shallowRef<string>('')
const isListOpen = shallowRef<boolean>(false)
const catalog = shallowRef<OfferableModel[] | null>(null)
const catalogError = shallowRef<string | null>(null)

const provider = computed<SiteKeyProviderId | null>(() => {
  return props.offer?.provider ?? chosenProvider.value
})

const providerLabel = computed<string>(() => {
  return provider.value ? getSiteKeyLabel(provider.value) : ''
})

const providerIconId = computed<string | null>(() => {
  return provider.value
    ? resolveProviderMetaByKeyProviderId(provider.value)?.id ?? null
    : null
})

const isGateway = computed<boolean>(() => {
  return provider.value !== null && getKeyGatewayId(provider.value) !== null
})

const providerOptions = computed(() => {
  return props.payingProviders
    .filter(isChatKeyProvider)
    .map(id => ({ id, label: getSiteKeyLabel(id) }))
})

const state = computed<SiteOfferState | null>(() => {
  return props.offer
    ? getSiteOfferState(
      props.offer,
      props.payingProviders.includes(props.offer.provider),
      utcDateToday(),
    )
    : null
})

const stateText = computed<string>(() => {
  if (props.offer && state.value) {
    return describeSiteOfferState(state.value, props.offer)
  }

  return providerOptions.value.length
    ? 'It stays closed after you save it, until you open it.'
    : 'Add a key on the Site keys page first. A Gemini key also needs its '
      + 'paid tier confirmed.'
})

const defaultHint = computed<string>(() => {
  return isGateway.value
    ? 'People pick these themselves. A gateway model is never the default.'
    : `People without a key for ${providerLabel.value} start on the default `
      + 'chat model of the site if it is in this list, else on the first one. '
      + 'A model that a person picked stays.'
})

/** Null while the list of a gateway loads. */
const models = computed<OfferableModel[] | null>(() => {
  if (!provider.value) {
    return null
  }

  return isGateway.value
    ? catalog.value
    : listOfferableDirectModels(provider.value)
})

const modelsById = computed<Map<string, OfferableModel>>(() => {
  return new Map((models.value ?? []).map(model => [model.id, model]))
})

const isSearchShown = computed<boolean>(() => {
  return (models.value?.length ?? 0) > SEARCH_FROM_MODELS
})

/** With the chosen models that left the list, so they can be taken out. */
const options = computed<OrganizationModelOption[]>(() => {
  const listed = (models.value ?? []).map(({ id, name, priceTier }) => {
    return { key: id, name, priceTier }
  })
  const others = models.value
    ? chosen.value.filter(id => !modelsById.value.has(id))
    : []

  return [
    ...others.map(id => ({ key: id, name: id, priceTier: null })),
    ...listed,
  ]
})

function getWarning(modelId: string): string | null {
  if (models.value && !modelsById.value.has(modelId)) {
    return 'It has retired or has no known price, so it is not free. Take it '
      + 'out of the list.'
  }

  const model = isGateway.value ? null : getModel(modelId).model

  if (model?.retiredAt) {
    return `${getRetireNotice(model)} From that day it is not free.`
  }

  if (props.freeElsewhere?.includes(modelId)) {
    return 'Another open offer makes it free too. Stop both to close it.'
  }

  return modelsById.value.get(modelId)?.isAlwaysHighReasoning
    && !tools.value['high-reasoning']
    ? 'It always reasons on High, so it does that here too.'
    : null
}

const chosenModels = computed<ChosenModel[]>(() => {
  return chosen.value.map((id) => {
    const model = modelsById.value.get(id)

    return {
      id,
      name: model?.name ?? id,
      priceText: model
        ? `${model.inputPrice} input, ${model.outputPrice} output per 1M `
        + 'tokens'
        : null,
      warning: getWarning(id),
    }
  })
})

/** The page loads the offers again after each change of any card. */
watch(() => JSON.stringify(props.offer), () => {
  if (!props.offer) {
    return
  }

  chosen.value = props.offer.items.map(({ model }) => model)
  startsOn.value = props.offer.startsOn ?? ''
  endsOn.value = props.offer.endsOn ?? ''
  tools.value = { ...props.offer.tools }
  limits.value = {
    personDailyLimit: props.offer.personDailyLimit ?? '',
    networkDailyLimit: props.offer.networkDailyLimit ?? '',
    siteDailyLimit: props.offer.siteDailyLimit ?? '',
    totalLimit: props.offer.totalLimit ?? '',
  }
  accountAge.value = props.offer.minimumAccountAgeDays ?? ''
  showsBanner.value = props.offer.showsBanner
}, { immediate: true })

/** Gateway models show their id, as in the banner itself. */
const bannerText = computed<string>(() => {
  if (!chosen.value.length) {
    return 'Choose the models first, the banner names them.'
  }

  return describeFreeBanner({
    names: chosen.value.map((id) => {
      return isGateway.value ? id : getModel(id).modelName
    }),
    startsOn: startsOn.value || null,
    endsOn: endsOn.value || null,
  })
})

const lowestLimit = computed<number>(() => {
  return getLowestOfferLimit(chosen.value.flatMap((id) => {
    return modelsById.value.get(id) ?? []
  }))
})

const limitsHint = computed<string>(() => {
  return chosen.value.length
    ? `One message holds back up to ${formatOfferAmount(lowestLimit.value)} `
    + 'until its real cost is known, usually much less. No limit can be lower.'
    : 'Choose the models first, their prices decide the lowest limit.'
})

function isLimitMissing(key: LimitKey): boolean {
  return typeof limits.value[key] !== 'number'
}

function isLimitWrong(key: LimitKey): boolean {
  const limit = limits.value[key]

  return typeof limit === 'number'
    && chosen.value.length > 0
    && (limit < lowestLimit.value || limit > MAX_OFFER_LIMIT)
}

const limitsProblem = computed<string | null>(() => {
  if (LIMIT_FIELDS.some(({ key }) => isLimitWrong(key))) {
    return `Set each limit from ${formatOfferAmount(lowestLimit.value)} to `
      + `${formatOfferAmount(MAX_OFFER_LIMIT)}.`
  }

  return LIMIT_FIELDS.some(({ key }) => isLimitMissing(key))
    ? 'Set all four spending limits.'
    : null
})

const isAccountAgeWrong = computed<boolean>(() => {
  const age = accountAge.value

  return typeof age === 'number'
    && (!Number.isInteger(age) || age < 1 || age > MAX_ACCOUNT_AGE_DAYS)
})

const hasChanges = computed<boolean>(() => {
  if (!props.offer) {
    return chosen.value.length > 0
  }

  const { items, tools: savedTools, ...dates } = props.offer

  return startsOn.value !== (dates.startsOn ?? '')
    || endsOn.value !== (dates.endsOn ?? '')
    || listOffOfferTools(tools.value).join()
    !== listOffOfferTools(savedTools).join()
    || chosen.value.join('\n') !== items.map(({ model }) => model).join('\n')
    || accountAge.value !== (dates.minimumAccountAgeDays ?? '')
    || showsBanner.value !== dates.showsBanner
    || LIMIT_FIELDS.some(({ key }) => {
      return limits.value[key] !== (props.offer![key] ?? '')
    })
})

const problem = computed<string | null>(() => {
  if (props.offer && !chosen.value.length) {
    return 'Choose at least one model, or delete the offer.'
  }

  if (chosen.value.length > SITE_OFFER_MODELS_LIMIT) {
    return `Choose ${SITE_OFFER_MODELS_LIMIT} models or fewer.`
  }

  if (startsOn.value && endsOn.value && endsOn.value < startsOn.value) {
    return 'The last day is before the first one.'
  }

  if (isAccountAgeWrong.value) {
    return `Set the account age from 1 to ${MAX_ACCOUNT_AGE_DAYS} whole days, `
      + 'or leave it empty.'
  }

  return chosen.value.length ? limitsProblem.value : null
})

const hint = computed<string | null>(() => {
  if (problem.value || !props.offer || !hasChanges.value) {
    return problem.value
  }

  return props.offer.isOpen
    ? 'People get your changes as soon as you save them.'
    : 'Save your changes before you open the offer.'
})

async function loadCatalog() {
  const providerId = provider.value

  if (!providerId || !isGateway.value) {
    return
  }

  catalog.value = null
  catalogError.value = null

  try {
    const result = await $fetch(
      `/api/v1/admin/free-access/models/${providerId}`,
    )

    if (provider.value === providerId) {
      catalog.value = result.models
    }
  } catch (exception) {
    if (provider.value === providerId) {
      catalogError.value = parseError(exception).message
        || 'The models did not load.'
    }
  }
}

watch(chosenProvider, () => {
  chosen.value = []
  search.value = ''
  isListOpen.value = true
  loadCatalog()
})

onMounted(loadCatalog)

function choose(keys: string[], isChosen: boolean) {
  const others = chosen.value.filter(id => !keys.includes(id))

  chosen.value = isChosen ? [...others, ...keys] : others
}

function makeFirst(modelId: string) {
  chosen.value = [modelId, ...chosen.value.filter(id => id !== modelId)]
}

/** Resolves to true once the change is saved. */
async function change(
  request: () => Promise<unknown>,
  failureMessage: string,
  successMessage: string,
) {
  if (await run(() => withAdminStepUp(request), failureMessage)) {
    useSuccessMessage(successMessage)
    emit('changed')
  }
}

async function save() {
  const { offer } = props
  const body = {
    startsOn: startsOn.value || null,
    endsOn: endsOn.value || null,
    items: chosen.value.map(model => ({ service: 'chat' as const, model })),
    tools: tools.value,
    ...limits.value,
    minimumAccountAgeDays: accountAge.value || null,
    showsBanner: showsBanner.value,
  }

  await change(() => {
    return offer
      ? $fetch(`/api/v1/admin/free-access/${offer.id}`, {
        method: 'PUT', body,
      })
      : $fetch('/api/v1/admin/free-access', {
        method: 'POST', body: { provider: provider.value, ...body },
      })
  }, 'Failed to save the offer', offer
    ? 'Offer saved'
    : 'Offer saved. Open it when you are ready')
}

async function setOpen(isOpen: boolean) {
  await change(() => {
    return $fetch(`/api/v1/admin/free-access/${props.offer!.id}/state`, {
      method: 'PUT', body: { isOpen },
    })
  }, isOpen
    ? 'Failed to open the offer'
    : 'Failed to stop the offer', isOpen ? 'Offer opened' : 'Offer stopped')
}

async function deleteOffer() {
  await change(() => {
    return $fetch(`/api/v1/admin/free-access/${props.offer!.id}`, {
      method: 'DELETE',
    })
  }, 'Failed to delete the offer', 'Offer deleted')
}
</script>
