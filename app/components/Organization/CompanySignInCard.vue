<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-sso"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Company sign-in</h2>
      <p class="text-sm text-base-content/70">
        People sign in to Besidka with the account you gave them in Google
        Workspace, Microsoft Entra, Okta or another service with OpenID
        Connect. New people get an account and join as a member.
      </p>
      <p
        v-if="!isOwner"
        class="text-sm text-base-content/70"
        data-testid="organization-sso-owner-only"
      >
        Only an owner can change the company sign-in.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The company sign-in did not load."
      @retry="refresh()"
    />
    <template v-else>
      <div
        v-if="data.provider"
        class="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap"
        data-testid="organization-sso-provider"
      >
        <div class="grid min-w-0 gap-1">
          <span class="flex flex-wrap items-center gap-2">
            <span class="min-w-0 font-medium wrap-anywhere">
              {{ KIND_LABELS[data.provider.kind] }}
            </span>
            <span
              class="badge badge-soft badge-sm"
              :class="data.activeDomains.length
                ? 'badge-success'
                : 'badge-warning'"
              data-testid="organization-sso-state"
            >
              {{ data.activeDomains.length ? 'On' : 'Waits for a domain' }}
            </span>
          </span>
          <span class="text-xs wrap-anywhere opacity-70">
            {{ data.provider.issuer }}
          </span>
          <span class="text-xs wrap-anywhere opacity-70">
            Client ID: {{ data.provider.clientId }}
          </span>
        </div>
        <UiCountdownButton
          v-if="isOwner"
          text="Delete"
          action-text="Deleting the company sign-in"
          size="sm"
          outline
          class="hitslop"
          :disabled="isPending"
          data-testid="organization-sso-delete"
          @confirm="deleteProvider"
        />
      </div>
      <p
        v-else
        class="text-sm text-base-content/70"
        data-testid="organization-sso-empty"
      >
        Not set up yet.
      </p>
      <p
        class="text-sm text-base-content/70"
        data-testid="organization-sso-domains"
      >
        <template v-if="data.activeDomains.length">
          Works for addresses at
          <strong class="wrap-anywhere">
            {{ data.activeDomains.join(', ') }}
          </strong>.
        </template>
        <template v-else>
          It works only for a verified domain. Add one in Work email domains
          first.
        </template>
      </p>
      <template v-if="isOwner">
        <div class="grid gap-3 rounded-box bg-base-200/60 p-4 text-sm">
          <p>
            Register Besidka as a web application in your service, with this
            redirect address:
          </p>
          <div class="flex items-center gap-3">
            <code
              class="min-w-0 flex-1 rounded-box bg-base-200 px-3 py-2 text-xs
                break-all"
              data-testid="organization-sso-redirect"
            >{{ data.redirectUrl }}</code>
            <button
              type="button"
              class="btn btn-ghost btn-sm btn-circle hitslop"
              aria-label="Copy the redirect address"
              @click="copyRedirectUrl"
            >
              <Icon
                name="lucide:copy"
                size="16"
              />
            </button>
          </div>
          <ul class="grid gap-2">
            <li
              v-for="hint in HINTS"
              :key="hint.name"
              class="wrap-anywhere"
            >
              <strong>{{ hint.name }}:</strong> {{ hint.text }}
            </li>
          </ul>
        </div>
        <UiForm
          ref="form"
          class="p-0!"
          @submit="save"
        >
          <div class="grid gap-6">
            <UiFormFieldset>
              <UiFormInput
                v-model="input.issuer"
                label="Issuer"
                autocomplete="off"
                placeholder="https://accounts.google.com"
                :rules="[Validation.required()]"
                :disabled="isPending"
                data-testid="organization-sso-issuer"
              />
              <UiFormInput
                v-model="input.clientId"
                label="Client ID"
                autocomplete="off"
                :rules="[Validation.required()]"
                :disabled="isPending"
                data-testid="organization-sso-client-id"
              />
              <UiFormInput
                v-model="input.clientSecret"
                label="Client secret"
                type="password"
                autocomplete="new-password"
                note="It is saved encrypted and never shown again. Enter it
                  with every change."
                :rules="[Validation.required()]"
                :disabled="isPending"
                data-testid="organization-sso-client-secret"
              />
            </UiFormFieldset>
            <div>
              <UiButton
                type="submit"
                :text="data.provider ? 'Replace' : 'Save'"
                icon-name="lucide:cloud-upload"
                :disabled="isPending"
                class="max-sm:btn-block"
                data-testid="organization-sso-save"
              />
            </div>
          </div>
        </UiForm>
      </template>
      <ul class="grid list-disc gap-1 ps-5 text-xs opacity-70">
        <li>
          People who already use Besidka connect their company account once, in
          Profile, Security.
        </li>
        <li>
          When somebody leaves your company, also remove them on the Members
          page. Turning off their company account does not end their Besidka
          session or their other ways to sign in.
        </li>
        <li>
          Whoever manages your company accounts can sign in as the people who
          use this.
        </li>
      </ul>
    </template>
  </section>
</template>
<script setup lang="ts">
import type { OrganizationSsoPayload } from '#shared/types/organization-sso.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { CompanyProviderKind } from '#shared/utils/organization-sso'
import UiForm from '~/components/ui/Form.vue'

const KIND_LABELS: Record<CompanyProviderKind, string> = {
  google: 'Google Workspace',
  microsoft: 'Microsoft Entra',
  okta: 'Okta',
  other: 'OpenID Connect',
}

const HINTS: { name: string, text: string }[] = [
  {
    name: 'Google Workspace',
    text: 'the issuer is https://accounts.google.com. Set the audience of '
      + 'the consent screen to Internal.',
  },
  {
    name: 'Microsoft Entra',
    text: 'the issuer is https://login.microsoftonline.com/<tenant ID>/v2.0. '
      + 'Add the optional claim "email" to the ID token.',
  },
  {
    name: 'Okta',
    text: 'the issuer is the address of your organization, such as '
      + 'https://company.okta.com.',
  },
]

const props = defineProps<{
  organization: OrganizationDetail
}>()

const { Validation } = useValidation()
const { isPending, run } = useOrganizationChange()
const { copy } = useClipboard({ legacy: true })

const form = useTemplateRef<{ resetValidation: () => void }>('form')
const input = shallowReactive<{
  issuer: string
  clientId: string
  clientSecret: string
}>({
  issuer: '',
  clientId: '',
  clientSecret: '',
})

const path = computed<`/api/v1/organizations/${string}`>(() => {
  return `/api/v1/organizations/${props.organization.slug}/sso`
})

const isOwner = computed<boolean>(() => props.organization.role === 'owner')

const { data, status, refresh } = await useLazyFetch<OrganizationSsoPayload>(
  path,
  { key: computed(() => `organization-sso:${props.organization.slug}`) },
)

async function copyRedirectUrl() {
  await copy(data.value?.redirectUrl ?? '')
  useSuccessMessage('The redirect address is copied')
}

async function save() {
  const isSaved = await run(
    () => changeOrganization(path.value, 'PUT', { ...input }),
    'The company sign-in was not saved',
  )

  if (!isSaved) {
    return
  }

  Object.assign(input, { issuer: '', clientId: '', clientSecret: '' })
  form.value?.resetValidation()
  await refresh()
  useSuccessMessage(
    'Company sign-in is saved',
    'Try it yourself first: connect your company account in Profile, '
    + 'Security.',
  )
}

async function deleteProvider() {
  const isDeleted = await run(
    () => changeOrganization(path.value, 'DELETE'),
    'The company sign-in was not deleted',
  )

  await refresh()

  if (isDeleted) {
    useSuccessMessage(
      'Company sign-in is deleted',
      'Everybody stays a member. People without another way to sign in can '
      + 'set a password with "Forgot password".',
    )
  }
}
</script>
