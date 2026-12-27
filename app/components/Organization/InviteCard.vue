<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-invite"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Invite a person</h2>
      <p class="text-sm text-base-content/70">
        We send an email with a link that works for 7 days, only for this
        address.
      </p>
      <p
        v-if="organization.seats"
        class="text-sm text-base-content/70 tabular-nums"
        data-testid="organization-seats"
      >
        {{ describeOrganizationSeats(organization.seats) }}
      </p>
    </div>
    <UiForm
      ref="form"
      class="p-0!"
      @submit="invite"
    >
      <div class="grid gap-6">
        <UiFormFieldset>
          <UiFormInput
            v-model="email"
            label="Email address"
            type="email"
            autocomplete="off"
            placeholder="person@example.com"
            :rules="emailRules"
            :disabled="isPending"
            data-testid="organization-invite-email"
          />
          <UiFormLabel class="[--radius-field:0.5rem]">
            <UiFormFieldLabel label="Role" />
            <select
              v-model="role"
              class="select w-full"
              :disabled="isPending"
              data-testid="organization-invite-role"
            >
              <option
                v-for="assignable in assignableRoles"
                :key="assignable"
                :value="assignable"
              >
                {{ ORGANIZATION_ROLE_LABELS[assignable] }}
              </option>
            </select>
            <UiFormFieldLabel
              :label="ROLE_NOTES[role]"
              position="after"
            />
          </UiFormLabel>
        </UiFormFieldset>
        <div>
          <UiButton
            type="submit"
            :text="isPending ? 'Sending...' : 'Send invitation'"
            icon-name="lucide:mail"
            :disabled="isPending || organization.seats?.left === 0"
            class="max-sm:btn-block"
            data-testid="organization-invite-submit"
          />
        </div>
        <p
          v-if="organization.seats?.left === 0"
          class="text-sm text-base-content/70"
          data-testid="organization-no-seats"
        >
          No seats are left. Remove a member or cancel an invitation first.
        </p>
      </div>
    </UiForm>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationDetail,
  SentOrganizationInvitation,
} from '#shared/types/organizations.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import type { ValidationRule } from '~/types/validation.d'
import UiForm from '~/components/ui/Form.vue'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  invited: []
}>()

const ROLE_NOTES: Record<OrganizationRole, string> = {
  owner: 'Can do everything, also delete the organization.',
  admin: 'Can invite and remove people and change the settings.',
  member: 'Can use the organization, but does not see the other members.',
}

const { Validation } = useValidation()
const { isPending, run } = useOrganizationChange()

const form = useTemplateRef<{ resetValidation: () => void }>('form')
const email = shallowRef<string>('')
const role = shallowRef<OrganizationRole>('member')

const emailRules: ValidationRule[] = [
  Validation.required(),
  Validation.email(),
]

const assignableRoles = computed<OrganizationRole[]>(() => {
  return getAssignableOrganizationRoles(props.organization.role).toReversed()
})

async function invite() {
  const address = email.value.trim()
  let invitation: SentOrganizationInvitation | null = null
  const isSaved = await run(async () => {
    invitation = await postOrganization<SentOrganizationInvitation>(
      'invite-member',
      {
        organizationId: props.organization.id,
        email: address,
        role: role.value,
      },
    )
  }, 'The invitation was not sent')

  if (!isSaved) {
    return
  }

  announceInvitation(invitation)
  email.value = ''
  form.value?.resetValidation()
  emit('invited')
}
</script>
