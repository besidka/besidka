<template>
  <section
    class="bubble grid gap-4 p-6"
    data-testid="organization-features"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Features</h2>
      <p class="text-sm text-base-content/70">
        What members can use in the chats and projects of this organization.
        Their personal space stays as it is.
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
      message="The features did not load."
      @retry="editor.refresh()"
    />
    <template v-else>
      <p
        v-if="!policy.isPaidByOrganization"
        class="text-sm text-base-content/70"
        data-testid="organization-features-own-keys"
      >
        Members can use their own keys here, so nothing that costs money can
        be on for everyone. You can change that on the
        <NuxtLink
          :to="buildOrganizationKeysPath(organization.slug)"
          class="link"
        >
          Keys page</NuxtLink>.
      </p>
      <OrganizationAllSwitches
        name="organization-features"
        :disabled="isLocked"
        :can-turn-off="openKeys.some(isGroupOn)"
        :can-turn-on="!openKeys.every(isGroupOn)"
        @switch="switchAll"
      />
      <ul class="grid divide-y divide-base-300">
        <li
          v-for="row in rows"
          :key="row.key"
          class="grid gap-3 py-4 first:pt-0 last:pb-0"
          :data-testid="`organization-feature-${row.key}`"
        >
          <label
            class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
          >
            <span class="grid gap-1">
              <span class="font-bold">{{ row.title }}</span>
              <span class="text-sm text-base-content/70">
                {{ row.description }}
              </span>
              <span
                v-if="row.isBlocked"
                class="text-sm font-medium"
                :data-testid="`organization-feature-blocked-${row.key}`"
              >
                The site admin turned this off for the organization.
              </span>
            </span>
            <input
              type="checkbox"
              class="toggle mt-1 shrink-0"
              :data-testid="`organization-feature-toggle-${row.key}`"
              :checked="row.state !== 'off' && !row.isBlocked"
              :disabled="isLocked || row.isBlocked"
              @change="onToggle(row.key, $event)"
            >
          </label>
          <label
            v-if="row.labsTitle && row.state !== 'off' && !row.isBlocked"
            class="flex cursor-pointer items-start justify-between gap-4 pl-4 pointer-coarse:min-h-12"
            :class="{ 'cursor-default': !row.canTurnOn }"
          >
            <span class="grid gap-1">
              <span class="text-sm font-medium">
                {{ row.labsTitle }}: on for everyone
              </span>
              <span class="text-sm text-base-content/70">
                No member has to turn it on in Labs. The organization pays.
              </span>
            </span>
            <input
              type="checkbox"
              class="toggle toggle-sm mt-0.5 shrink-0"
              :data-testid="`organization-feature-everyone-${row.key}`"
              :checked="row.state === 'on'"
              :disabled="isLocked || !row.canTurnOn"
              @change="onToggleEveryone(row.key, $event)"
            >
          </label>
        </li>
      </ul>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type {
  OrganizationFeatureGroupKey,
  OrganizationFeatureState,
} from '#shared/utils/organization-features'
import type { OrganizationPolicyEditor } from '~/composables/organization-policy'
import {
  ORGANIZATION_FEATURE_GROUPS,
  ORGANIZATION_FEATURE_GROUP_KEYS,
} from '#shared/utils/organization-features'
import { buildOrganizationKeysPath } from '#shared/utils/organization-keys'

interface FeatureRow {
  key: OrganizationFeatureGroupKey
  title: string
  description: string
  state: OrganizationFeatureState
  labsTitle: string | null
  isBlocked: boolean
  /** A saved "on" can always be turned off again. */
  canTurnOn: boolean
}

const props = defineProps<{
  editor: OrganizationPolicyEditor
  organization: OrganizationDetail
}>()

const policy = computed(() => props.editor.policy.value)

const isLocked = computed<boolean>(() => {
  return props.editor.isPending.value || !props.organization.canUse
})

const rows = computed<FeatureRow[]>(() => {
  return ORGANIZATION_FEATURE_GROUP_KEYS.map((key) => {
    const { title, description, labs } = ORGANIZATION_FEATURE_GROUPS[key]
    const state = policy.value?.features[key] ?? 'allowed'

    return {
      key,
      title,
      description,
      state,
      labsTitle: labs?.title ?? null,
      isBlocked: policy.value?.blockedFeatures.includes(key) ?? false,
      canTurnOn: state === 'on'
        || Boolean(policy.value?.isPaidByOrganization),
    }
  })
})

/** What the site admin blocked is not theirs to switch. */
const openKeys = computed<OrganizationFeatureGroupKey[]>(() => {
  return ORGANIZATION_FEATURE_GROUP_KEYS.filter((key) => {
    return !policy.value?.blockedFeatures.includes(key)
  })
})

function isGroupOn(key: OrganizationFeatureGroupKey): boolean {
  return policy.value?.features[key] !== 'off'
}

const STATE_TEXTS: Record<OrganizationFeatureState, string> = {
  off: 'is off for members',
  allowed: 'is up to each member',
  on: 'is on for everyone',
}

async function change(
  feature: OrganizationFeatureGroupKey,
  state: OrganizationFeatureState,
): Promise<OrganizationFeatureState> {
  const isSaved = await props.editor.save('features', { feature, state })

  if (isSaved) {
    const { title } = ORGANIZATION_FEATURE_GROUPS[feature]

    useSuccessMessage(`${title} ${STATE_TEXTS[state]}`)
  }

  return policy.value?.features[feature] ?? 'allowed'
}

/** What is on for everyone stays so when the rest is turned on. */
async function switchAll(isOn: boolean) {
  const isForEveryone = openKeys.value.some((key) => {
    return policy.value?.features[key] === 'on'
  })

  if (!isOn && isForEveryone && !await useConfirm({
    text: 'Turn all features off?',
    subtitle: 'What is on for everyone loses that too. When you turn it back '
      + 'on, each member decides again.',
    alert: true,
    actions: ['Turn all off'],
    labelDecline: 'Cancel',
  })) {
    return
  }

  const isSaved = await props.editor.save('features', {
    feature: openKeys.value.filter(key => isGroupOn(key) !== isOn),
    state: isOn ? 'allowed' : 'off',
  })

  if (isSaved) {
    useSuccessMessage(isOn
      ? 'Every feature is up to each member'
      : 'Every feature is off for members')
  }
}

async function onToggle(feature: OrganizationFeatureGroupKey, event: Event) {
  const input = event.target as HTMLInputElement
  const state = await change(feature, input.checked ? 'allowed' : 'off')

  input.checked = state !== 'off'
}

async function onToggleEveryone(
  feature: OrganizationFeatureGroupKey,
  event: Event,
) {
  const input = event.target as HTMLInputElement
  const state = await change(feature, input.checked ? 'on' : 'allowed')

  input.checked = state === 'on'
}
</script>
