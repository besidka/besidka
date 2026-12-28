<template>
  <ProfileSecuritySectionCard
    heading="Appearance"
    data-testid="organization-appearance"
  >
    <div class="grid gap-5">
      <fieldset class="grid gap-2">
        <legend
          id="organization-mode-title"
          class="font-bold"
        >
          Light or dark
        </legend>
        <p
          id="organization-mode-description"
          class="text-sm text-base-content/70"
        >
          With only one, everybody sees it in this organization, and nobody can
          switch it here.
        </p>
        <SettingsColorModePicker
          name="organization-mode"
          :options="MODE_OPTIONS"
          :selected="colorMode ?? 'both'"
          :is-ready="isMounted"
          aria-labelledby="organization-mode-title"
          aria-describedby="organization-mode-description"
          @pick="mode => pickColorMode(mode === 'both' ? null : mode)"
        />
      </fieldset>
      <fieldset class="grid gap-2">
        <legend
          id="organization-theme-title"
          class="font-bold"
        >
          Color theme
        </legend>
        <p
          id="organization-theme-description"
          class="text-sm text-base-content/70"
        >
          The colors of this organization, in its chats and on these pages.
          Personal spaces stay as they are.
        </p>
        <SettingsColorThemePicker
          name="organization-color-theme"
          :selected="colorTheme"
          :is-ready="isMounted"
          aria-labelledby="organization-theme-title"
          aria-describedby="organization-theme-description"
          data-testid="organization-themes"
          @pick="pickColorTheme"
        />
        <p
          v-if="ownColorTheme && areMemberColorsAllowed"
          class="text-sm text-base-content/70"
          data-testid="organization-appearance-own"
        >
          You see your own colors here, because you picked them in
          <NuxtLink
            to="/profile/preferences"
            class="link"
          >
            Preferences</NuxtLink>.
        </p>
      </fieldset>
      <fieldset class="grid gap-2">
        <legend class="font-bold">Own colors of the organization</legend>
        <p
          id="organization-own-colors-description"
          class="text-sm text-base-content/70"
        >
          Pick a color and a gray. Besidka picks the shades, so text stays
          readable in light and dark.
        </p>
        <SettingsOwnColorsPicker
          name="organization-own-colors"
          description-id="organization-own-colors-description"
          :selected="colorTheme"
          :is-ready="isMounted"
          data-testid="organization-own-colors"
          @pick="pickColorTheme"
        />
      </fieldset>
      <label
        class="flex cursor-pointer items-start justify-between gap-4 pointer-coarse:min-h-12"
      >
        <span class="grid gap-1">
          <span class="font-bold">Members can use their own colors</span>
          <span class="text-sm text-base-content/70">
            A theme that a member picks in Preferences replaces this one for
            them. Turn it off to show everybody the same colors.
          </span>
        </span>
        <input
          type="checkbox"
          class="toggle mt-1 shrink-0"
          data-testid="organization-member-colors-toggle"
          :checked="areMemberColorsAllowed"
          :disabled="isMemberColorsPending"
          @change="onToggle"
        >
      </label>
    </div>
  </ProfileSecuritySectionCard>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { ForcedColorMode } from '#shared/utils/color-themes'
import type { ColorModeOption } from '~/types/color-mode.d'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const MODE_OPTIONS: ColorModeOption<ForcedColorMode | 'both'>[] = [
  { value: 'both', label: 'Both', icon: 'lucide:sun-moon' },
  { value: 'light', label: 'Only light', icon: 'lucide:sun' },
  { value: 'dark', label: 'Only dark', icon: 'lucide:moon' },
]

const { ownColorTheme } = useColorTheme()
const {
  colorTheme,
  colorMode,
  areMemberColorsAllowed,
  isMemberColorsPending,
  pickColorTheme,
  pickColorMode,
  setMemberColors,
} = useOrganizationAppearance(() => props.organization)

const isMounted = shallowRef<boolean>(false)

onMounted(() => {
  isMounted.value = true
})

async function onToggle(event: Event) {
  const input = event.target as HTMLInputElement
  const isAllowed = input.checked
  const isSaved = await setMemberColors(isAllowed)

  input.checked = areMemberColorsAllowed.value

  if (isSaved) {
    useSuccessMessage(isAllowed
      ? 'Members can use their own colors here'
      : 'Everybody sees the colors of the organization here')
  }
}
</script>
