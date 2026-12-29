<template>
  <ClientOnly v-if="canChangeMode">
    <template #fallback>
      <SidebarSkeleton :size="size" />
    </template>
    <SidebarMenuItem
      v-if="menuItem"
      compact
      keep-open
      :label="preferenceLabel"
      :icon="preferenceIcon"
      :aria-label="`${preferenceLabel} theme. ${label}`"
      :hint="label"
      data-testid="theme-switcher"
      @click="toggle"
    />
    <UiButton
      v-else
      data-testid="theme-switcher"
      ghost
      :mode="mode"
      :circle="!showLabel"
      :icon-only="!showLabel"
      :icon-only-phone="showLabel"
      :class="{
        'max-sm:btn-circle': showLabel,
        'hitslop': size === 'xs' || size === 'sm',
      }"
      :size="size"
      :tooltip-position="tipsPosition"
      :title="label"
      :text="preferenceLabel"
      @click="toggle"
    >
      <template #icon>
        <Icon
          v-if="currentPreference === 'light'"
          data-testid="theme-icon-light"
          name="lucide:sun"
          size="20"
        />
        <Icon
          v-else-if="currentPreference === 'dark'"
          data-testid="theme-icon-dark"
          name="lucide:moon"
          size="20"
        />
        <Icon
          v-else
          data-testid="theme-icon-system"
          name="lucide:sun-moon"
          size="20"
        />
      </template>
    </UiButton>
    <Teleport to="body">
      <div
        v-if="pending"
        data-testid="theme-switcher-loading"
        class="fixed z-[9999] inset-0 grid place-content-center background-gradient"
      >
        <div class="flex flex-col gap-4 items-center z-10">
          <SvgoFaviconForAnimation
            short
            animate
            class="size-12 text-accent [&_#Spin]:animate-[spin_3s_ease-in-out_infinite] [&_#Spin]:origin-center"
          />
          Applying theme color...
        </div>
      </div>
    </Teleport>
  </ClientOnly>
</template>

<script setup lang="ts">
import type { ButtonProps } from '~/types/button.d'

interface Props {
  tips?: boolean
  tipsPosition?: 'right' | 'left' | 'top' | 'bottom'
  size?: 'xs' | 'sm' | 'md' | 'lg'
  showLabel?: boolean
  mode?: ButtonProps['mode']
  /** An item of the user menu instead of a button. */
  menuItem?: boolean
}

withDefaults(defineProps<Props>(), {
  size: 'md',
  tipsPosition: 'bottom',
  showLabel: false,
  mode: 'primary',
  menuItem: false,
})

const {
  canChangeMode,
  currentPreference,
  pending,
  toggle,
} = useThemeToggle()

const label = computed<string>(() => {
  switch (currentPreference.value) {
    case 'light': return 'Switch to dark theme'
    case 'dark': return 'Switch to system theme'
    case 'system': return 'Switch to light theme'
    default: return 'Switch theme'
  }
})

const preferenceIcon = computed<string>(() => {
  switch (currentPreference.value) {
    case 'light': return 'lucide:sun'
    case 'dark': return 'lucide:moon'
    default: return 'lucide:sun-moon'
  }
})

const preferenceLabel = computed<string>(() => {
  switch (currentPreference.value) {
    case 'light': return 'Light'
    case 'dark': return 'Dark'
    case 'system': return 'System'
    default: return 'System'
  }
})
</script>
