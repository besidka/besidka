<template>
  <ProfileSecuritySectionCard
    heading="General"
    data-testid="organization-general"
  >
    <div class="grid gap-6">
      <OrganizationLogoField
        :logo-url="organization.logoUrl"
        :disabled="isPending"
        :upload="uploadLogo"
      >
        <UiCountdownButton
          v-if="organization.logoUrl"
          text="Delete logo"
          action-text="Deleting the logo"
          icon-name="lucide:trash-2"
          :icon-size="16"
          size="sm"
          outline
          class="hitslop"
          :disabled="isPending"
          data-testid="organization-logo-delete"
          @confirm="deleteLogo"
        />
      </OrganizationLogoField>
      <UiForm
        class="p-0!"
        @submit="save"
      >
        <OrganizationDetailsFields
          v-model:name="data.name"
          v-model:slug="data.slug"
          :disabled="isPending"
        />
        <UiButton
          type="submit"
          :text="isPending ? 'Saving...' : 'Save'"
          :disabled="isPending || !hasChanges"
          class="mt-6 max-sm:btn-block"
          data-testid="organization-save"
        />
      </UiForm>
    </div>
  </ProfileSecuritySectionCard>
</template>
<script setup lang="ts">
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { ImageUploadInput } from '~/types/image-upload.d'
import UiForm from '~/components/ui/Form.vue'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: [slug?: string]
}>()

const { isPending, run } = useOrganizationChange()

const data = shallowReactive({
  name: props.organization.name,
  slug: props.organization.slug,
})

const hasChanges = computed<boolean>(() => {
  return data.name.trim() !== props.organization.name
    || data.slug !== props.organization.slug
})

async function save() {
  const { slug } = data
  const name = data.name.trim()
  const isSaved = await run(
    () => postOrganization('update', {
      organizationId: props.organization.id,
      data: { name, slug },
    }),
    'The organization was not saved',
  )

  if (isSaved) {
    useSuccessMessage('The organization is saved')
    emit('changed', slug)
  }
}

async function uploadLogo({ file }: ImageUploadInput) {
  await uploadOrganizationLogo(props.organization.slug, file)
  useSuccessMessage('The logo is saved')
  emit('changed')
}

async function deleteLogo() {
  const isDeleted = await run(
    () => withAdminStepUp(() => {
      return $fetch(`/api/v1/organizations/${props.organization.slug}/logo`, {
        method: 'DELETE',
      })
    }),
    'The logo was not deleted',
  )

  if (isDeleted) {
    useSuccessMessage('The logo is deleted')
  }

  emit('changed')
}
</script>
