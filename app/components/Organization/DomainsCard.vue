<template>
  <section
    class="bubble rounded-box grid gap-4 p-6"
    data-testid="organization-domains"
  >
    <div class="grid gap-1">
      <h2 class="text-lg font-bold">Work email domains</h2>
      <p class="text-sm text-base-content/70">
        People with a confirmed address on your domain find the organization
        and join without an invitation. You prove the domain with a DNS record.
      </p>
      <p
        v-if="!isOwner"
        class="text-sm text-base-content/70"
        data-testid="organization-domains-owner-only"
      >
        Only an owner can change the domains.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="skeleton skeleton--default h-12 w-full"
    />
    <OrganizationLoadError
      v-else-if="!data"
      message="The domains did not load."
      @retry="refresh()"
    />
    <template v-else>
      <p
        v-if="!data.domains.length"
        class="text-sm text-base-content/70"
        data-testid="organization-domains-empty"
      >
        No domain yet. People join by invitation only.
      </p>
      <ul
        v-else
        class="grid divide-y divide-base-300"
      >
        <OrganizationDomainRow
          v-for="domain in data.domains"
          :key="domain.id"
          :domain="domain"
          :can-change="isOwner"
          :disabled="isPending"
          @check="check(domain)"
          @mode="(joinMode: OrganizationJoinMode) => {
            return setMode(domain, joinMode)
          }"
          @delete="deleteDomain(domain)"
        />
      </ul>
      <UiForm
        v-if="isOwner && data.domains.length < MAX_ORGANIZATION_DOMAINS"
        ref="form"
        class="p-0!"
        @submit="add"
      >
        <div class="grid gap-6">
          <UiFormFieldset>
            <UiFormInput
              v-model="newDomain"
              label="Domain"
              autocomplete="off"
              placeholder="example.com"
              note="The part after the @ in your work addresses. A subdomain
                is a domain of its own."
              :rules="organizationDomainRules"
              :disabled="isPending"
              data-testid="organization-domain-input"
            />
          </UiFormFieldset>
          <div>
            <UiButton
              type="submit"
              text="Add domain"
              icon-name="lucide:plus"
              :disabled="isPending"
              class="max-sm:btn-block"
              data-testid="organization-domain-add"
            />
          </div>
        </div>
      </UiForm>
    </template>
  </section>
</template>
<script setup lang="ts">
import type {
  OrganizationDomainItem,
  OrganizationDomainsPayload,
} from '#shared/types/organization-domains.d'
import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { OrganizationJoinMode } from '#shared/utils/organization-domains'
import { MAX_ORGANIZATION_DOMAINS } from '#shared/utils/organization-domains'
import UiForm from '~/components/ui/Form.vue'

const props = defineProps<{
  organization: OrganizationDetail
}>()

const emit = defineEmits<{
  changed: []
}>()

const { isPending, run } = useOrganizationChange()

const form = useTemplateRef<{ resetValidation: () => void }>('form')
const newDomain = shallowRef<string>('')

const path = computed<`/api/v1/organizations/${string}`>(() => {
  return `/api/v1/organizations/${props.organization.slug}/domains`
})

const isOwner = computed<boolean>(() => props.organization.role === 'owner')

const { data, status, refresh } = await useLazyFetch<
  OrganizationDomainsPayload
>(path, {
  key: computed(() => `organization-domains:${props.organization.slug}`),
})

async function add() {
  const isAdded = await run(
    () => changeOrganization(path.value, 'POST', { domain: newDomain.value }),
    'The domain was not added',
  )

  if (!isAdded) {
    return
  }

  newDomain.value = ''
  form.value?.resetValidation()
  await refresh()
  useSuccessMessage(
    'The domain is on the list',
    'Add its DNS record to prove that it is yours.',
  )
}

async function check(domain: OrganizationDomainItem) {
  let checked: OrganizationDomainItem | null = null
  const isChecked = await run(async () => {
    checked = await changeOrganization<OrganizationDomainItem>(
      `${path.value}/${domain.id}/check`,
      'POST',
    )
  }, 'The domain was not checked')

  await refresh()
  emit('changed')

  if (isChecked) {
    announceDomainCheck(checked)
  }
}

async function setMode(
  domain: OrganizationDomainItem,
  joinMode: OrganizationJoinMode,
) {
  const isSaved = await run(
    () => changeOrganization(`${path.value}/${domain.id}`, 'PUT', { joinMode }),
    'The setting was not saved',
  )

  await refresh()

  if (isSaved) {
    useSuccessMessage(joinMode === 'join'
      ? `People at ${domain.domain} join at once`
      : `People at ${domain.domain} wait for an approval`)
  }
}

async function deleteDomain(domain: OrganizationDomainItem) {
  const isDeleted = await run(
    () => changeOrganization(`${path.value}/${domain.id}`, 'DELETE'),
    'The domain was not deleted',
  )

  await refresh()
  emit('changed')

  if (isDeleted) {
    useSuccessMessage(
      `${domain.domain} is deleted`,
      'People who joined through it stay members.',
    )
  }
}
</script>
