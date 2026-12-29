<template>
  <div
    v-if="isLoadingInitial"
    class="skeleton skeleton--default h-16"
  />
  <div
    v-else
    class="grid gap-4"
  >
    <div
      v-if="notice"
      ref="noticeElement"
      role="alert"
      class="alert alert-soft !items-start"
      :class="noticeAlertClass"
    >
      <Icon name="lucide:triangle-alert" size="20" class="mt-0.5 shrink-0" />
      <div class="grid gap-2">
        <p class="font-bold">{{ notice.title }}</p>
        <p class="text-sm">{{ notice.description }}</p>
        <div v-if="notice.action">
          <UiButton
            v-if="notice.action === 'change-email'"
            to="/profile/email"
            text="Change email"
            size="sm"
            class="hitslop"
          />
          <UiButton
            v-else-if="notice.action === 'sign-out'"
            text="Sign out"
            size="sm"
            mode="error"
            class="hitslop"
            :disabled="isProcessing"
            @click="handleSignOut"
          />
        </div>
      </div>
    </div>
    <ul class="grid gap-2">
      <li
        v-for="row in rows"
        :key="row.providerId"
        class="flex items-center justify-between gap-4 py-2"
      >
        <div class="flex items-center gap-3">
          <SvgoGoogle v-if="row.providerId === 'google'" class="icon" />
          <SvgoGithub v-else-if="row.providerId === 'github'" class="icon" />
          <Icon
            v-else
            :name="row.isCompany ? 'lucide:building-2' : 'lucide:mail'"
            size="24"
          />
          <div>
            <p class="font-medium">{{ row.label }}</p>
            <p class="text-sm text-base-content/70">
              <template v-if="accountFor(row.providerId)">
                Connected since
                <UiLocalDate
                  :value="accountFor(row.providerId)!.createdAt"
                />
              </template>
              <template v-else-if="row.isCompany">
                {{ company?.organizationName }} offers it. Not connected
              </template>
              <template v-else>
                Not connected
              </template>
            </p>
          </div>
        </div>
        <UiButton
          v-if="accountFor(row.providerId)"
          text="Disconnect"
          mode="error"
          outline
          size="sm"
          class="hitslop"
          :disabled="isOnlyAccount || isBusy"
          @click="disconnect(row)"
        />
        <UiButton
          v-else-if="row.providerId !== 'credential'"
          text="Connect"
          size="sm"
          class="hitslop"
          :disabled="isBusy"
          @click="connect(row)"
        />
      </li>
    </ul>
  </div>
</template>
<script setup lang="ts">
import type { CompanySignInPayload } from '#shared/types/organization-sso.d'
import type { LinkedAccount } from '~/composables/linked-accounts'

interface LinkedAccountsNotice {
  variant: 'error' | 'warning'
  title: string
  description: string
  action?: 'change-email' | 'sign-out'
}

type LinkableProvider = 'google' | 'github'

interface ProviderRow {
  providerId: string
  label: string
  isCompany?: boolean
}

const providerRows: ProviderRow[] = [
  { providerId: 'credential', label: 'Email & password' },
  { providerId: 'google', label: 'Google' },
  { providerId: 'github', label: 'GitHub' },
]

const providerLabels: Record<string, string> = {
  credential: 'Email & password',
  google: 'Google',
  github: 'GitHub',
  [COMPANY_SIGN_IN_METHOD]: 'company account',
}

const $auth = useAuth()
const { errorCodes } = $auth
const route = useRoute()
const router = useRouter()
const sessionFreshness = useSessionFreshnessError()

const {
  accounts,
  isLoading,
  isLoadingInitial,
  fetchLinkedAccounts,
} = useLinkedAccounts()

const initialErrorCode = route.query.error as string | undefined
const initialLinkedProvider = route.query.linked as string | undefined

const { data: companySignIn } = await useLazyFetch('/api/v1/company-sign-in', {
  key: 'company-sign-in',
})

const company = computed<CompanySignInPayload['company']>(() => {
  return companySignIn.value?.company ?? null
})

/** The company of the person, and every company that is connected already. */
const rows = computed<ProviderRow[]>(() => {
  const companyIds = new Set<string>([
    ...accounts.value
      .map(account => account.providerId)
      .filter(providerId => readCompanyOrganizationId(providerId) !== null),
    ...(company.value ? [company.value.providerId] : []),
  ])

  return [
    ...providerRows,
    ...[...companyIds].map((providerId) => {
      return {
        providerId,
        label: 'Company account',
        isCompany: true,
      }
    }),
  ]
})

const isProcessing = shallowRef<boolean>(false)
const notice = shallowRef<LinkedAccountsNotice | null>(null)
const noticeElement = useTemplateRef<HTMLElement>('noticeElement')

const isBusy = computed<boolean>(() => isLoading.value || isProcessing.value)
const isOnlyAccount = computed<boolean>(() => accounts.value.length <= 1)

const noticeAlertClass = computed<string>(() => {
  return notice.value?.variant === 'warning' ? 'alert-warning' : 'alert-error'
})

function accountFor(providerId: string): LinkedAccount | undefined {
  return accounts.value.find((account) => {
    return account.providerId === providerId
  })
}

function clearRedirectQuery() {
  const { error: _error, linked: _linked, ...rest } = route.query

  router.replace({ query: rest })
}

function applyRedirectOutcome() {
  if (initialErrorCode === 'email_doesn\'t_match') {
    notice.value = {
      variant: 'error',
      title: 'Emails don\'t match',
      description: 'Linking only works when both accounts share the same '
        + 'verified email address. Change your account email first, then '
        + 'try connecting again.',
      action: 'change-email',
    }
  } else if (initialErrorCode === 'account_already_linked_to_different_user') {
    useErrorMessage(
      'Account already connected',
      'That account is already connected to a different user.',
    )
  } else if (initialErrorCode && isCompanySignInError(initialErrorCode)) {
    const { title, description } = describeCompanySignInError(initialErrorCode)

    notice.value = { variant: 'error', title, description }
  } else if (initialErrorCode) {
    useErrorMessage(
      'Could not connect account',
      `Something went wrong (${initialErrorCode}). Please try again.`,
    )
  }

  if (initialLinkedProvider) {
    useSuccessMessage(
      `Connected ${providerLabels[initialLinkedProvider] || initialLinkedProvider}`,
    )
  }

  if (initialErrorCode || initialLinkedProvider) {
    clearRedirectQuery()
  }
}

onMounted(async () => {
  applyRedirectOutcome()
  await fetchLinkedAccounts()
})

watch(noticeElement, (element) => {
  if (initialErrorCode) {
    element?.scrollIntoView({ block: 'center' })
  }
})

/** What connecting means for a person who is not in the organization yet. */
const joinNote = computed(() => {
  if (!company.value?.willJoin) {
    return undefined
  }

  return {
    text: `This also makes you a member of ${company.value.organizationName} `
      + 'at once. Its owners and admins then see your name, your email '
      + 'address, your role and what you use on its keys, and it can send a '
      + 'record of those requests to a monitoring service of its own. They do '
      + 'not see what is in your chats, projects and files, unless you share it '
      + 'with them. Read more in the',
    linkText: 'Privacy Policy',
    to: '/privacy-policy#organizations',
  }
})

async function connectCompany() {
  const result = await useConfirm({
    text: `Connect your ${company.value?.organizationName} account?`,
    subtitle: 'You can then sign in with it. Whoever manages the accounts of '
      + 'your company could also use it to sign in as you, and so reach your '
      + 'personal space. This way to sign in does not ask for your Besidka '
      + 'two-factor code.',
    note: joinNote.value,
    actions: ['Connect'],
    labelDecline: 'Cancel',
  })

  if (!result) {
    return
  }

  isProcessing.value = true

  try {
    await startCompanySignIn({})
  } finally {
    isProcessing.value = false
  }
}

async function connect(row: ProviderRow) {
  if (row.isCompany) {
    await connectCompany()

    return
  }

  const provider = row.providerId as LinkableProvider

  isProcessing.value = true

  try {
    const { error } = await $auth.client.linkSocial({
      provider,
      callbackURL: `/profile/security?linked=${provider}`,
      errorCallbackURL: '/profile/security',
    })

    if (error) {
      useErrorMessage(error.message || 'Failed to connect account')
    }
  } finally {
    isProcessing.value = false
  }
}

async function disconnect(row: ProviderRow) {
  const account = accountFor(row.providerId)

  if (!account) {
    return
  }

  const result = await useConfirm({
    text: `Disconnect ${row.label}?`,
    subtitle: 'You will no longer be able to sign in using this method.',
    actions: ['Disconnect'],
    labelDecline: 'Cancel',
  })

  if (!result) {
    return
  }

  isProcessing.value = true

  try {
    const { error } = await $auth.client.unlinkAccount({
      accountId: account.id,
    })

    if (error) {
      if (error.code === errorCodes.FAILED_TO_UNLINK_LAST_ACCOUNT.code) {
        useErrorMessage(
          'This is your only sign-in method',
          'Connect another sign-in method before disconnecting this one.',
        )
      } else if (sessionFreshness.isSessionNotFresh(error.code)) {
        notice.value = {
          variant: 'warning',
          ...sessionFreshness.describeSessionFreshnessNotice(),
          action: 'sign-out',
        }
      } else {
        useErrorMessage(error.message || 'Failed to disconnect account')
      }

      return
    }

    useSuccessMessage(`Disconnected ${row.label}`)
    await fetchLinkedAccounts({ force: true })
  } finally {
    isProcessing.value = false
  }
}

async function handleSignOut() {
  await sessionFreshness.signOutForFreshSession()
}
</script>
