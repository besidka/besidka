<template>
  <div class="mb-8 text-center">
    <h1 class="text-4xl font-bold">Preferences</h1>
    <h2 class="mt-2">Choose how Besidka behaves by default</h2>
  </div>
  <div class="grid gap-6">
    <ProfileSecuritySectionCard
      v-if="isColorThemeActive"
      heading="Appearance"
    >
      <template #icon>
        <Icon
          name="lucide:palette"
          size="20"
          class="shrink-0"
          aria-hidden="true"
          data-testid="preferences-appearance-icon"
        />
      </template>
      <SettingsAppearance :is-ready="isMounted" />
    </ProfileSecuritySectionCard>
    <ProfileSecuritySectionCard heading="Notifications">
      <template #icon>
        <Icon
          name="lucide:bell"
          size="20"
          class="shrink-0"
          aria-hidden="true"
          data-testid="preferences-notifications-icon"
        />
      </template>
      <div class="grid gap-2">
        <label
          class="flex items-start justify-between gap-4"
          :class="isPushToggleDisabled ? 'opacity-60' : 'cursor-pointer'"
        >
          <span class="grid gap-1">
            <span
              id="push-notifications-title"
              class="font-bold"
            >Push notifications</span>
            <span
              id="push-notifications-description"
              class="text-sm text-base-content/70"
            >
              Get a notification when a response finishes while you're away,
              when you open a shared chat in the installed app, and when a
              shared chat you branched is ready. They never include your
              messages. This applies to this browser only.
            </span>
          </span>
          <span
            v-if="!isPushReady"
            class="skeleton skeleton--default mt-1 h-6 w-10 shrink-0 rounded-full"
            data-testid="preferences-push-skeleton"
          />
          <input
            v-else
            type="checkbox"
            class="toggle mt-1 shrink-0"
            aria-labelledby="push-notifications-title"
            aria-describedby="push-notifications-description"
            data-testid="preferences-push-toggle"
            :checked="isPushEnabled"
            :disabled="isPushToggleDisabled"
            @click.prevent="togglePush()"
          >
        </label>
        <p
          class="min-h-4 text-xs text-base-content/60"
          data-testid="preferences-push-status"
        >
          {{ pushStatusNote }}
        </p>
        <UiCopyButton
          v-if="pushSettingsAddress"
          class="justify-self-start"
          :value="pushSettingsAddress"
          text="Copy settings address"
          data-testid="preferences-push-copy-address"
        />
      </div>
    </ProfileSecuritySectionCard>
    <ProfileSecuritySectionCard heading="Reasoning">
      <template #icon>
        <SvgoThinkHigh
          class="size-5 shrink-0"
          aria-hidden="true"
          data-testid="preferences-reasoning-icon"
        />
      </template>
      <div class="grid gap-5">
        <fieldset class="grid gap-2">
          <legend
            id="default-reasoning-title"
            class="font-bold"
          >
            Default reasoning effort
          </legend>
          <p
            id="default-reasoning-description"
            class="text-sm text-base-content/70"
          >
            Used for new chats. Models that can't use this level pick the
            closest one they support.
          </p>
          <div
            v-if="!isSettingsReady"
            class="skeleton skeleton--default h-11.5 w-full rounded-box pointer-coarse:h-14"
            data-testid="preferences-reasoning-skeleton"
          />
          <div
            v-else
            role="radiogroup"
            aria-labelledby="default-reasoning-title"
            aria-describedby="default-reasoning-description"
            class="tabs tabs-box tabs-sm w-full"
            data-testid="default-reasoning-level"
          >
            <label
              v-for="level in levelOptions"
              :key="level.value"
              class="tab grow basis-0 flex-nowrap gap-1 px-1 pointer-coarse:min-h-12"
            >
              <input
                type="radio"
                name="default-reasoning-level"
                :aria-label="level.label"
                :value="level.value"
                :checked="selectedLevel === level.value"
                :data-testid="`default-reasoning-level-${level.value}`"
                @click="onLevelClick(level.value)"
              >
              <component
                :is="level.iconComponent"
                class="size-3.5 shrink-0"
                aria-hidden="true"
                :data-testid="`default-reasoning-level-icon-${level.value}`"
              />
              <span>{{ level.label }}</span>
            </label>
          </div>
          <p
            class="min-h-4 text-xs text-base-content/60"
            data-testid="default-reasoning-product-default"
          >
            <template v-if="isSettingsReady && defaultReasoningLevel === null">
              Product default
            </template>
          </p>
        </fieldset>
      </div>
    </ProfileSecuritySectionCard>
    <ProfileSecuritySectionCard heading="Steps">
      <template #icon>
        <Icon
          :name="STEPS_SECTION_ICON"
          size="20"
          class="shrink-0"
          aria-hidden="true"
          data-testid="preferences-steps-icon"
        />
      </template>
      <div class="grid gap-5">
        <label class="flex items-start justify-between gap-4 cursor-pointer">
          <span class="grid gap-1">
            <span class="inline-flex items-center gap-2">
              <Icon
                :name="STEPS_EXPANDED_ICON"
                size="16"
                class="shrink-0 opacity-75"
                aria-hidden="true"
                data-testid="preferences-steps-expanded-icon"
              />
              <span
                id="steps-expanded-title"
                class="font-bold"
              >Show steps expanded</span>
            </span>
            <span
              id="steps-expanded-description"
              class="ps-6 text-sm text-base-content/70"
            >
              Keeps the steps behind a reply open: reasoning, web searches,
              skills and connector calls.
            </span>
          </span>
          <span
            v-if="!isSettingsReady"
            class="skeleton skeleton--default mt-1 h-6 w-10 shrink-0 rounded-full"
            data-testid="preferences-expanded-skeleton"
          />
          <input
            v-else
            type="checkbox"
            class="toggle mt-1 shrink-0"
            aria-labelledby="steps-expanded-title"
            aria-describedby="steps-expanded-description"
            data-testid="preferences-steps-expanded-toggle"
            :checked="stepsExpanded"
            @change="onExpandedChange"
          >
        </label>
        <label class="flex items-start justify-between gap-4 cursor-pointer">
          <span class="grid gap-1">
            <span class="inline-flex items-center gap-2">
              <Icon
                :name="STEPS_AUTO_HIDE_ICON"
                size="16"
                class="shrink-0 opacity-75"
                aria-hidden="true"
                data-testid="preferences-steps-auto-hide-icon"
              />
              <span
                id="steps-auto-hide-title"
                class="font-bold"
              >Auto-hide when done</span>
            </span>
            <span
              id="steps-auto-hide-description"
              class="ps-6 text-sm text-base-content/70"
            >
              Collapses the steps once the answer is ready. Applies when steps
              are shown expanded.
            </span>
          </span>
          <span
            v-if="!isSettingsReady"
            class="skeleton skeleton--default mt-1 h-6 w-10 shrink-0 rounded-full"
            data-testid="preferences-auto-hide-skeleton"
          />
          <input
            v-else
            type="checkbox"
            class="toggle mt-1 shrink-0"
            aria-labelledby="steps-auto-hide-title"
            aria-describedby="steps-auto-hide-description"
            data-testid="preferences-steps-auto-hide-toggle"
            :checked="stepsAutoHide"
            @change="onAutoHideChange"
          >
        </label>
      </div>
    </ProfileSecuritySectionCard>
    <ProfileSecuritySectionCard
      v-if="isVoiceInputActive || isVoiceChatActive || isReadAloudActive"
      id="voice-input"
      :heading="isVoiceChatActive || isReadAloudActive
        ? 'Voice'
        : 'Voice input'"
      class="scroll-mt-20"
    >
      <template #icon>
        <Icon
          name="lucide:mic"
          size="20"
          class="shrink-0"
          aria-hidden="true"
          data-testid="preferences-voice-input-icon"
        />
      </template>
      <div
        v-if="!isSettingsReady"
        class="skeleton skeleton--default h-32 w-full rounded-box"
        data-testid="preferences-voice-input-skeleton"
      />
      <div
        v-else
        class="grid gap-5"
      >
        <SettingsVoiceInput
          v-if="isVoiceInputActive"
          variant="page"
          data-testid="preferences-voice-input"
        />
        <SettingsVoiceChat
          v-if="isVoiceChatActive"
          variant="page"
          data-testid="preferences-voice-chat"
        />
        <SettingsReadAloud
          v-if="isReadAloudActive"
          variant="page"
          data-testid="preferences-read-aloud"
        />
      </div>
    </ProfileSecuritySectionCard>
    <ProfileSecuritySectionCard heading="Sidebar">
      <template #icon>
        <Icon
          name="lucide:panel-left"
          size="20"
          class="shrink-0"
          aria-hidden="true"
          data-testid="preferences-sidebar-icon"
        />
      </template>
      <label
        class="flex items-start justify-between gap-4"
        :class="isPinToggleAvailable ? 'cursor-pointer' : 'opacity-60'"
      >
        <span class="grid gap-1">
          <span
            id="sidebar-pinned-title"
            class="font-bold"
          >Pin sidebar</span>
          <span
            id="sidebar-pinned-description"
            class="text-sm text-base-content/70"
            data-testid="preferences-sidebar-pinned-note"
          >
            Keep the navigation bar visible instead of hiding it until you
            point at it.
            <template v-if="!isPinToggleAvailable">
              Available on desktop screens when your device doesn't ask for
              reduced motion.
            </template>
          </span>
        </span>
        <span
          v-if="!isSettingsReady"
          class="skeleton skeleton--default mt-1 h-6 w-10 shrink-0 rounded-full"
          data-testid="preferences-sidebar-pinned-skeleton"
        />
        <input
          v-else
          type="checkbox"
          class="toggle mt-1 shrink-0"
          aria-labelledby="sidebar-pinned-title"
          aria-describedby="sidebar-pinned-description"
          data-testid="preferences-sidebar-pinned-toggle"
          :checked="sidebarPinned"
          :disabled="!isPinToggleAvailable"
          @change="onSidebarPinnedChange"
        >
      </label>
    </ProfileSecuritySectionCard>
  </div>
</template>

<script setup lang="ts">
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { VOICE_INPUT_FEATURE_KEY } from '#shared/utils/voice-input'
import { COLOR_THEMES_FEATURE_KEY } from '#shared/utils/color-themes'
import { READ_ALOUD_FEATURE_KEY } from '#shared/utils/read-aloud'
import { VOICE_CHAT_FEATURE_KEY } from '#shared/utils/voice-chat'

interface LevelOption {
  value: ReasoningLevel
  label: string
  iconComponent: string
}

definePageMeta({
  layout: 'profile',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Preferences',
  robots: 'noindex, nofollow',
})

const levelOptions: LevelOption[] = (
  ['off', 'low', 'medium', 'high'] as ReasoningLevel[]
).map((level) => {
  return {
    value: level,
    label: getReasoningLevelLabel(level, false),
    iconComponent: getReasoningLevelIconComponent(level),
  }
})

const {
  isSettingsLoaded,
  defaultReasoningLevel,
  stepsExpanded,
  stepsAutoHide,
  sidebarPinned,
  setDefaultReasoningLevel,
  setStepsExpanded,
  setStepsAutoHide,
  setSidebarPinned,
} = useUserSetting()
const { showPinToggle } = useSidebarPinToggle()
const voiceInputFeature = useFeature(VOICE_INPUT_FEATURE_KEY)

const isVoiceInputActive = computed<boolean>(() => {
  return voiceInputFeature.value.active
})
const voiceChatFeature = useFeature(VOICE_CHAT_FEATURE_KEY)
const isVoiceChatActive = computed<boolean>(() => {
  return voiceChatFeature.value.active
})
const readAloudFeature = useFeature(READ_ALOUD_FEATURE_KEY)
const isReadAloudActive = computed<boolean>(() => {
  return readAloudFeature.value.active
})

const colorThemeFeature = useFeature(COLOR_THEMES_FEATURE_KEY)
const isColorThemeActive = computed<boolean>(() => {
  return colorThemeFeature.value.active
})

const {
  isSupported: isPushSupported,
  isStateKnown: isPushStateKnown,
  isEnabled: isPushEnabled,
  isBlocked: isPushBlocked,
  pushServiceFailure,
  pending: isPushPending,
  toggle: togglePush,
} = usePushToggle()

const isMounted = shallowRef<boolean>(false)

const isSettingsReady = computed<boolean>(() => {
  return isMounted.value && isSettingsLoaded.value
})

const isPinToggleAvailable = computed<boolean>(() => {
  return isMounted.value && showPinToggle.value
})

const isPushReady = computed<boolean>(() => {
  return isMounted.value && isPushStateKnown.value
})

const isPushToggleDisabled = computed<boolean>(() => {
  return !isPushReady.value
    || !isPushSupported.value
    || isPushBlocked.value
    || isPushPending.value
})

const pushStatusNote = computed<string>(() => {
  if (!isPushReady.value) {
    return ''
  }

  if (!isPushSupported.value) {
    return 'This browser doesn\'t support push notifications.'
  }

  if (isPushBlocked.value) {
    return 'Blocked in browser settings. Allow notifications for this site '
      + 'to turn them on.'
  }

  if (!pushServiceFailure.value) {
    return ''
  }

  const { title, description } = pushServiceFailure.value

  return `${title}. ${description}`
})

const pushSettingsAddress = computed<string>(() => {
  if (!isPushReady.value || isPushBlocked.value) {
    return ''
  }

  return pushServiceFailure.value?.settingsAddress ?? ''
})

const prefStorage = usePreferenceStorage()

const selectedLevel = computed<ReasoningLevel>(() => {
  return resolveInitialReasoningLevel(
    defaultReasoningLevel.value,
    prefStorage.getItem('settings_reasoning_level'),
  )
})

async function onLevelClick(level: ReasoningLevel) {
  if (level === defaultReasoningLevel.value) {
    return
  }

  await setDefaultReasoningLevel(level)
}

async function onExpandedChange(event: Event) {
  const input = event.target as HTMLInputElement

  await setStepsExpanded(input.checked)
}

async function onAutoHideChange(event: Event) {
  const input = event.target as HTMLInputElement

  await setStepsAutoHide(input.checked)
}

async function onSidebarPinnedChange(event: Event) {
  const input = event.target as HTMLInputElement

  await setSidebarPinned(input.checked)
}

onMounted(() => {
  isMounted.value = true
})
</script>
