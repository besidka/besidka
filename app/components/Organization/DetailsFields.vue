<template>
  <UiFormFieldset>
    <UiFormInput
      v-model="name"
      label="Name"
      autocomplete="organization"
      placeholder="Acme"
      :rules="organizationNameRules"
      :disabled="disabled"
      data-testid="organization-name"
    />
    <UiFormInput
      v-model="slug"
      label="Address"
      autocomplete="off"
      placeholder="acme"
      :note="`Lowercase letters, digits and hyphens. The page of the
        organization is ${host}/organizations/${pathSlug}`"
      :rules="slugRules"
      :disabled="disabled"
      data-testid="organization-slug"
    />
  </UiFormFieldset>
</template>
<script setup lang="ts">
import type { ValidationRule } from '~/types/validation.d'

defineProps<{
  disabled: boolean
}>()

const name = defineModel<string>('name', { required: true })
const slug = defineModel<string>('slug', { required: true })

const { host } = useRequestURL()

const pathSlug = computed<string>(() => {
  return getOrganizationSlugError(slug.value) ? 'acme' : slug.value
})

const slugRules = computed<ValidationRule[]>(() => [
  {
    validate: value => !getOrganizationSlugError(String(value)),
    message: getOrganizationSlugError(slug.value),
  },
])
</script>
