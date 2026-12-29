<template>
  <ProfileKeysCard
    :provider-id="providerId"
    :label="meta.label"
    :status="status"
    :group="group"
    :open="open"
    :has-free-models="freeModels.some(({ isUsedUp }) => !isUsedUp)"
    @expanded-change="onExpandedChange"
  >
    <div
      v-if="googleDataNote"
      class="alert alert-info alert-soft mb-4 items-start text-sm"
      role="note"
      :data-testid="`key-google-data-note-${providerId}`"
    >
      <Icon
        name="lucide:info"
        size="16"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <span>{{ googleDataNote }}</span>
    </div>
    <ProfileKeysFreeModels
      :models="freeModels"
      :status="status"
    />
    <UiForm
      ref="form"
      class="!p-0"
      @submit="updateKey"
    >
      <UiFormFieldset>
        <UiFormInput
          ref="apiKeyInput"
          v-model="apiKey"
          autocomplete="off"
          type="password"
          label="API Key"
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
              Get your API key from {{ meta.label }}:
              <NuxtLink
                :to="meta.dashboardUrl"
                class="link"
                target="_blank"
              >
                {{ meta.dashboardLabel || meta.dashboardUrl }}
              </NuxtLink>
            </span>
            <span
              v-if="status === 'saved'"
              class="mt-1 block"
            >
              A saved key is never sent back to the browser. Enter a new one
              to replace it.
            </span>
          </template>
        </UiFormInput>
        <div
          v-if="keyCheckStatus === 'rejected' && status === 'saved'"
          role="alert"
          class="alert alert-warning alert-soft items-start"
          data-testid="api-key-check-rejected"
        >
          <Icon
            name="lucide:key-square"
            size="20"
            class="shrink-0"
            aria-hidden="true"
          />
          <span class="min-w-0 wrap-anywhere">
            {{ meta.label }} did not accept this key. It may be mistyped,
            revoked or from another account. Copy it again from
            <NuxtLink
              :to="meta.dashboardUrl"
              class="link"
              target="_blank"
            >
              {{ meta.dashboardLabel || meta.dashboardUrl }}
            </NuxtLink>
            and save it here.
          </span>
        </div>
        <div
          v-if="leftSkillCopiesText"
          role="alert"
          class="alert alert-warning alert-soft items-start"
          data-testid="api-key-left-skill-copies"
        >
          <Icon
            name="lucide:file-terminal"
            size="20"
            class="shrink-0"
            aria-hidden="true"
          />
          <span class="min-w-0 wrap-anywhere">
            {{ leftSkillCopiesText }}
          </span>
        </div>
        <div class="max-md:grid md:flex md:place-content-end gap-2">
          <UiCountdownButton
            v-if="status === 'saved'"
            text="Delete"
            :action-text="`Deleting ${place.ownerText} ${meta.label} API key`"
            icon-name="lucide:trash"
            :disabled="pending"
            class="w-full"
            outline
            data-testid="provider-key-delete"
            @confirm="onDeleteKey"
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
    <ProfileKeysGeminiPaidTier
      v-if="providerId === 'google' && status === 'saved'"
    />
    <ProfileKeysTypesafeChecks
      v-if="areTypesafeChecksShown"
    />
    <ProfileKeysGuide
      :provider="providerId"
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
import type { ProviderMeta } from '#shared/utils/provider-meta'
import { defaultKeyPlaceholder, providerMeta } from '#shared/utils/provider-meta'
import { getGoogleDataKeyCardNote } from '#shared/utils/google-tools-withheld'
import type { UserKeyStatus } from '~/composables/user-keys'
import UiForm from '~/components/ui/Form.vue'
import UiFormInput from '~/components/ui/Form/Input.vue'

const props = withDefaults(defineProps<{
  providerId: string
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

const meta = computed<ProviderMeta>(() => {
  const providerMetaEntry = providerMeta[props.providerId]

  if (!providerMetaEntry) {
    throw new Error(`Unknown provider id: ${props.providerId}`)
  }

  return providerMetaEntry
})

const place = useKeyPlace()
const freeModels = useKeyFreeModels(props.providerId)

const isGoogleAvailable = useGoogleToolsAvailability()

const googleDataNote = computed<string | null>(() => {
  return isGoogleAvailable.value
    ? getGoogleDataKeyCardNote(props.providerId)
    : null
})

const keyRoute = computed<string>(() => {
  return `${place.apiPath}/${meta.value.keyProviderId}`
})

const form = ref<InstanceType<typeof UiForm> | null>()
const apiKeyInput = ref<InstanceType<typeof UiFormInput> | null>()

const { Validation } = useValidation()
const { keyStatusForProvider, refresh: refreshKeys } = place.keys
const spaceKeys = props.providerId === 'typesafe' && place.owner === 'person'
  ? useUserKeys()
  : null
const { ensureTransferConsent } = useLegalConsent()

/** The names of the own skills, or how many there are in an organization. */
interface KeyChangeResult {
  leftSkillCopies?: string[] | number
}

type KeyCheckStatus = 'idle' | 'valid' | 'rejected' | 'unknown'

const apiKey = shallowRef<string>('')
const pending = shallowRef<boolean>(false)
const keyCheckStatus = shallowRef<KeyCheckStatus>('idle')
const leftSkillCopies = shallowRef<string[] | number>([])

const leftSkillCopiesText = computed<string>(() => {
  const copies = leftSkillCopies.value

  if (typeof copies === 'number') {
    const counted = copies === 1
      ? '1 copy of a skill'
      : `${copies} copies of skills`

    return `Besidka could not delete ${counted} that members run in the `
      + 'earlier Anthropic workspace. Delete them in the Anthropic Console, '
      + 'under Skills. Their titles start with "Besidka".'
  }

  return copies.length > 0
    ? 'Besidka could not delete the copies of these skills in your earlier '
    + `Anthropic workspace: ${joinSkillNames(copies)}. Delete them in the `
    + 'Anthropic Console, under Skills.'
    : ''
})

const isCardExpanded = shallowRef<boolean>(props.open)
const cardOpenTrigger = shallowRef<KeyGuideOpenTrigger>('auto')
const isHydrating = shallowRef<boolean>(!!useNuxtApp().isHydrating)

const status = computed<UserKeyStatus>(() => {
  if (isHydrating.value) {
    return 'unknown'
  }

  return keyStatusForProvider(props.providerId)
})

/**
 * The switches are the person's own, also for the key of the organization
 * they are in, so they never show on the page of the organization's keys.
 */
const areTypesafeChecksShown = computed<boolean>(() => {
  return !!spaceKeys
    && !isHydrating.value
    && (status.value === 'saved'
      || spaceKeys.keyStatusForProvider('typesafe') === 'saved')
})

onMounted(() => {
  isHydrating.value = false
})

function onExpandedChange(
  isExpanded: boolean,
  trigger: KeyGuideOpenTrigger,
) {
  isCardExpanded.value = isExpanded
  cardOpenTrigger.value = trigger
  emit('expandedChange', isExpanded)
}

const placeholder = computed<string>(() => {
  if (status.value === 'saved') {
    return 'Enter a new key to replace the saved one'
  }

  return meta.value.keyPlaceholder || defaultKeyPlaceholder
})

async function pasteApiKey(text: string) {
  apiKey.value = text
  await nextTick()
  apiKeyInput.value?.dispatchChange()
}

async function updateKey() {
  const isAllowed = place.owner !== 'person'
    || await ensureTransferConsent(props.providerId, 'key')

  if (!isAllowed) {
    return
  }

  pending.value = true

  try {
    const result = await place.change(() => {
      return $fetch<KeyChangeResult | undefined>(keyRoute.value, {
        method: 'post',
        body: {
          apiKey: apiKey.value,
        },
      })
    })

    if (result?.leftSkillCopies) {
      leftSkillCopies.value = result.leftSkillCopies
    }

    await refreshKeys()
    apiKey.value = ''
    await nextTick()
    form.value?.resetValidation()
    keyCheckStatus.value = await checkSavedKey()

    if (keyCheckStatus.value === 'rejected') {
      useWarningMessage(
        `Saved, but ${meta.value.label} did not accept this key`,
        'Copy the key again from your provider account and save it.',
      )

      return
    }

    useSuccessMessage(`${meta.value.label} API key updated successfully`)
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message
      || `Failed to update ${meta.value.label} API key`,
      parsedException.why,
    )
  } finally {
    pending.value = false
  }
}

/**
 * Asks the server to try the saved key with one free provider request. Any
 * failure of the check itself is `unknown`, so it never blocks or undoes a
 * save.
 */
async function checkSavedKey(): Promise<KeyCheckStatus> {
  try {
    const result = await $fetch<{ status: KeyCheckStatus }>(
      `${place.apiPath}/check`,
      {
        method: 'post',
        body: { provider: meta.value.keyProviderId },
      },
    )

    return result.status
  } catch {
    return 'unknown'
  }
}

async function deleteKey() {
  pending.value = true
  keyCheckStatus.value = 'idle'

  try {
    const result = await place.change(() => {
      return $fetch<KeyChangeResult | undefined>(keyRoute.value, {
        method: 'delete',
      })
    })

    if (result?.leftSkillCopies) {
      leftSkillCopies.value = result.leftSkillCopies
    }

    await refreshKeys()
    useSuccessMessage(`${meta.value.label} API key deleted successfully`)
    apiKey.value = ''
    await nextTick()
    form.value?.resetValidation()
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message
      || `Failed to delete ${meta.value.label} API key`,
      parsedException.why,
    )
  } finally {
    pending.value = false
  }
}

const LIVE_UPLOAD_NAMES_SHOWN = 5

function joinSkillNames(names: string[]): string {
  const shown = names.slice(0, LIVE_UPLOAD_NAMES_SHOWN).join(', ')

  return names.length > LIVE_UPLOAD_NAMES_SHOWN
    ? `${shown} and ${names.length - LIVE_UPLOAD_NAMES_SHOWN} more`
    : shown
}

async function describeLiveUploads(): Promise<string> {
  if (props.providerId !== 'anthropic' || place.owner !== 'person') {
    return ''
  }

  try {
    const { skills } = await $fetch(
      '/api/v1/profiles/keys/anthropic/skill-copies',
    )

    if (skills.length === 0) {
      return ''
    }

    const names = joinSkillNames(skills.map(skill => skill.name))

    return ` Skills you allowed scripts for are still uploaded to your `
      + `Anthropic workspace (${names}). Without the key Besidka `
      + 'cannot delete those copies: turn scripts off for them first, or '
      + 'delete them in the Anthropic Console.'
  } catch {
    return ''
  }
}

async function onDeleteKey() {
  const liveUploads = (await describeLiveUploads()).trim()

  if (liveUploads) {
    const result = await useConfirm({
      text: `Delete your ${meta.value.label} API key anyway?`,
      subtitle: liveUploads,
      actions: ['Delete'],
      labelDecline: 'Cancel',
    })

    if (!result) {
      return
    }
  }

  await deleteKey()
}
</script>
