<template>
  <ProfileKeysCard
    provider-id="cloudflare"
    :label="meta.label"
    :status="status"
    :group="group"
    :open="open"
    :has-free-models="freeModels.some(({ isUsedUp }) => !isUsedUp)"
    @expanded-change="onExpandedChange"
  >
    <ProfileKeysFreeModels
      :models="freeModels"
      :status="status"
    />
    <UiForm
      ref="form"
      class="!p-0"
      @submit="updateCredentials"
    >
      <UiFormFieldset>
        <UiFormInput
          ref="accountIdInput"
          v-model="accountId"
          autocomplete="off"
          label="Account ID"
          data-testid="account-id-field"
          placeholder="a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4"
          :rules="[Validation.required()]"
          :disabled="pending"
        >
          <template #labelBefore>
            <Icon
              name="lucide:id-card"
              size="16"
            />
          </template>
          <template #labelAfter>
            <UiFormPasteButton @paste="pasteAccountId" />
          </template>
        </UiFormInput>
        <UiFormInput
          ref="gatewayIdInput"
          v-model="gatewayId"
          autocomplete="off"
          label="Gateway ID"
          data-testid="gateway-id-field"
          placeholder="default"
          :disabled="pending"
          note="Optional. Leave blank to use your account's default gateway"
        >
          <template #labelBefore>
            <Icon
              name="lucide:waypoints"
              size="16"
            />
          </template>
          <template #labelAfter>
            <UiFormPasteButton @paste="pasteGatewayId" />
          </template>
        </UiFormInput>
        <UiFormInput
          ref="apiKeyInput"
          v-model="apiKey"
          autocomplete="off"
          type="password"
          label="API Token"
          data-testid="api-key-field"
          :placeholder="placeholder"
          :rules="[Validation.required()]"
          :disabled="pending"
        >
          <template #labelBefore>
            <Icon
              name="lucide:key-round"
              size="16"
            />
          </template>
          <template #labelAfter>
            <UiFormPasteButton @paste="pasteApiKey" />
          </template>
          <template #noteAfter>
            <span class="block">
              Create a Cloudflare API token scoped to "Workers AI - Read" and
              find your Account ID at:
              <NuxtLink
                :to="meta.dashboardUrl"
                class="link"
                target="_blank"
              >
                {{ meta.dashboardLabel || meta.dashboardUrl }}
              </NuxtLink>
            </span>
            <span class="mt-1 block">
              The token must be re-entered every time you save, even if you're
              only updating the Account ID or Gateway ID.
              {{ meta.label }} never sends a saved token back to the browser.
            </span>
            <span class="mt-1 block">
              The Gateway ID also decides billing: a gateway funded with
              Cloudflare credits pays for Workers AI models from those
              credits; left blank, the default gateway bills them as regular
              Workers AI usage.
            </span>
          </template>
        </UiFormInput>
        <div class="max-md:grid md:flex md:place-content-end gap-2">
          <UiCountdownButton
            v-if="hasKey"
            text="Delete"
            :action-text="deletingText"
            icon-name="lucide:trash"
            :disabled="pending"
            class="w-full"
            outline
            data-testid="cloudflare-gateway-delete"
            @confirm="deleteCredentials"
          />
          <UiButton
            type="submit"
            text="Save"
            icon-name="lucide:cloud-upload"
            :disabled="pending"
            class="w-full"
          />
        </div>
      </UiFormFieldset>
    </UiForm>
    <ProfileKeysGuide
      provider="cloudflare"
      :doc="guide"
      :status="status"
      :card-open="isCardExpanded"
      :card-open-trigger="cardOpenTrigger"
    />
  </ProfileKeysCard>
</template>

<script setup lang="ts">
import { parseError } from 'evlog'
import type { KeyGuidesCollectionItem } from '@nuxt/content'
import type { KeyGuideOpenTrigger } from '#shared/types/analytics.d'
import { providerMeta } from '#shared/utils/provider-meta'
import type { UserKeyStatus } from '~/composables/user-keys'
import UiForm from '~/components/ui/Form.vue'
import UiFormInput from '~/components/ui/Form/Input.vue'

interface CloudflareGatewayKeyResponse {
  accountId: string
  gatewayId: string
  hasKey: boolean
}

type FormInputInstance = InstanceType<typeof UiFormInput>

const props = withDefaults(defineProps<{
  group?: string
  open?: boolean
  guide?: KeyGuidesCollectionItem | null
}>(), {
  group: undefined,
  open: false,
  guide: null,
})

const emit = defineEmits<{
  expandedChange: [isExpanded: boolean]
}>()

const isCardExpanded = shallowRef<boolean>(props.open)
const cardOpenTrigger = shallowRef<KeyGuideOpenTrigger>('auto')

function onExpandedChange(
  isExpanded: boolean,
  trigger: KeyGuideOpenTrigger,
) {
  isCardExpanded.value = isExpanded
  cardOpenTrigger.value = trigger
  emit('expandedChange', isExpanded)
}

const meta = providerMeta.cloudflare!
const place = useKeyPlace()
const freeModels = useKeyFreeModels('cloudflare')
const deletingText
  = `Deleting ${place.ownerText} ${meta.label} credentials`
const keyRoute = `${place.apiPath}/cloudflare-gateway` as const

const {
  data: fetchedCredentials,
  error,
  refresh,
} = await useFetch<CloudflareGatewayKeyResponse>(keyRoute)

if (error.value) {
  const parsedException = parseError(error.value)

  useErrorMessage(
    parsedException.message || `Failed to fetch ${meta.label} credentials`,
    parsedException.why,
  )
}

const form = ref<InstanceType<typeof UiForm> | null>()
const accountIdInput = ref<FormInputInstance | null>()
const gatewayIdInput = ref<FormInputInstance | null>()
const apiKeyInput = ref<FormInputInstance | null>()

const { Validation } = useValidation()
const { refresh: refreshKeys } = place.keys

const accountId = shallowRef<string>(
  fetchedCredentials.value?.accountId || '',
)
const gatewayId = shallowRef<string>(
  fetchedCredentials.value?.gatewayId || '',
)
const apiKey = shallowRef<string>('')
const hasKey = shallowRef<boolean>(fetchedCredentials.value?.hasKey ?? false)

const pending = shallowRef<boolean>(false)

/**
 * Sourced from this gateway's own endpoint rather than the key summary: the
 * summary only reports that a `cloudflare-gateway` row exists, while this
 * route additionally treats an undecryptable blob as no credentials at all.
 */
const status = computed<UserKeyStatus>(() => {
  if (error.value) {
    return 'unknown'
  }

  return hasKey.value ? 'saved' : 'missing'
})

const placeholder = computed<string>(() => {
  if (hasKey.value) {
    return 'Enter a new token to replace the saved one'
  }

  return 'xxxx...'
})

async function pasteInto(
  text: string,
  target: Ref<string>,
  input: Ref<FormInputInstance | null | undefined>,
) {
  target.value = text
  await nextTick()
  input.value?.dispatchChange()
}

function pasteAccountId(text: string) {
  return pasteInto(text, accountId, accountIdInput)
}

function pasteGatewayId(text: string) {
  return pasteInto(text, gatewayId, gatewayIdInput)
}

function pasteApiKey(text: string) {
  return pasteInto(text, apiKey, apiKeyInput)
}

async function updateCredentials() {
  pending.value = true

  try {
    await place.change(() => {
      return $fetch(keyRoute, {
        method: 'post',
        body: {
          accountId: accountId.value,
          gatewayId: gatewayId.value || undefined,
          apiKey: apiKey.value,
        },
      })
    })
    await refresh()
    await refreshKeys()
    hasKey.value = true
    apiKey.value = ''
    useSuccessMessage(`${meta.label} credentials updated successfully`)
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message
      || `Failed to update ${meta.label} credentials`,
      parsedException.why,
    )
  } finally {
    pending.value = false
  }
}

async function deleteCredentials() {
  pending.value = true

  try {
    await place.change(() => {
      return $fetch(keyRoute, {
        method: 'delete',
      })
    })
    await refresh()
    await refreshKeys()
    useSuccessMessage(`${meta.label} credentials deleted successfully`)
    accountId.value = ''
    gatewayId.value = ''
    apiKey.value = ''
    hasKey.value = false
    await nextTick()
    form.value?.resetValidation()
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message
      || `Failed to delete ${meta.label} credentials`,
      parsedException.why,
    )
  } finally {
    pending.value = false
  }
}
</script>
