<template>
  <h1 class="mb-2 text-4xl font-bold text-center">
    Create an organization
  </h1>
  <p class="mb-8 text-sm text-base-content/70 text-center">
    You become its owner. You can invite people and change everything here
    later.
  </p>
  <OrganizationTwoFactorAlert
    v-if="data?.isTwoFactorMissing"
    purpose="create an organization"
  />
  <UiBubble v-else>
    <UiForm
      class="w-full"
      @submit="create"
    >
      <div class="grid gap-6">
        <OrganizationLogoField
          :logo-url="logoPreview"
          :disabled="isPending"
          :upload="pickLogo"
        />
        <OrganizationDetailsFields
          v-model:name="name"
          v-model:slug="slug"
          :disabled="isPending"
        />
        <div class="flex flex-col gap-3 sm:items-center">
          <p
            class="px-3 text-xs text-center opacity-80"
            data-testid="organization-create-terms"
          >
            By creating the organization, you confirm that you may act for it
            and accept the
            <NuxtLink
              to="/terms-of-use#organizations"
              class="underline hover:no-underline"
            >Terms of Use</NuxtLink>
            for it, with the
            <NuxtLink
              to="/terms-of-use#data-processing-for-an-organization"
              class="underline hover:no-underline"
            >data processing terms</NuxtLink>.
          </p>
          <UiButton
            type="submit"
            :text="isPending ? 'Creating...' : 'Create organization'"
            icon-name="lucide:building-2"
            :disabled="isPending"
            class="max-sm:btn-block sm:btn-wide sm:w-64"
            data-testid="organization-create-submit"
          />
        </div>
      </div>
    </UiForm>
  </UiBubble>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import {
  ORGANIZATIONS_CREATE_FLAG,
  suggestOrganizationSlug,
} from '#shared/utils/organizations'
import type { ImageUploadInput } from '~/types/image-upload.d'
import UiForm from '~/components/ui/Form.vue'

definePageMeta({
  layout: 'profile',
  middleware: ['organizations'],
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Create an organization',
  robots: 'noindex, nofollow',
})

const createFeature = useFeature(ORGANIZATIONS_CREATE_FLAG)

if (!createFeature.value.active) {
  throw createError({
    status: 404,
    statusText: 'Page not found',
    fatal: true,
  })
}

const { data } = await useLazyFetch('/api/v1/organizations', {
  key: 'organizations',
})

const { isPending, run } = useOrganizationChange()
const { refreshFeatures } = useFeatures()

const name = shallowRef<string>('')
const slug = shallowRef<string>('')
const logo = shallowRef<File | null>(null)
const logoPreview = shallowRef<string | null>(null)

/** The address follows the name until the user types an address. */
watch(name, (value, previousValue) => {
  if (slug.value === suggestOrganizationSlug(previousValue)) {
    slug.value = suggestOrganizationSlug(value)
  }
})

function clearPreview() {
  if (logoPreview.value) {
    URL.revokeObjectURL(logoPreview.value)
  }
}

async function pickLogo({ file }: ImageUploadInput) {
  clearPreview()
  logo.value = file
  logoPreview.value = URL.createObjectURL(file)
}

async function saveLogo(newSlug: string) {
  if (!logo.value) {
    return
  }

  try {
    await uploadOrganizationLogo(newSlug, logo.value)
  } catch (exception) {
    useWarningMessage(
      'The organization is created, but its logo was not saved',
      `${parseError(exception).message} You can add it in Settings.`,
    )
  }
}

async function create() {
  const newSlug = slug.value
  const isCreated = await run(
    () => postOrganization('create', {
      name: name.value.trim(),
      slug: newSlug,
      keepCurrentActiveOrganization: true,
    }),
    'The organization was not created',
  )

  if (!isCreated) {
    return
  }

  await saveLogo(newSlug)
  await refreshFeatures()
  await navigateTo(`/organizations/${newSlug}`)
}

onBeforeUnmount(clearPreview)
</script>
