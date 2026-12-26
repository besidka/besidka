<template>
  <UiBubble class="grow sm:w-lg max-w-full">
    <div
      v-if="!request"
      class="grid gap-4 p-3 text-center"
      data-testid="oauth-consent-invalid"
    >
      <template v-if="status === 'pending'">
        <div class="skeleton skeleton--default h-8 w-2/3 mx-auto" />
        <div class="skeleton skeleton--default h-24 w-full" />
      </template>
      <template v-else>
        <h1 class="text-2xl font-bold">
          {{ consentError?.title ?? 'This connection request isn\'t valid' }}
        </h1>
        <p class="opacity-80">
          {{ invalidReason }}
        </p>
        <UiButton
          to="/chats/new"
          mode="default"
          outline
          text="Back to Besidka"
        />
      </template>
    </div>
    <div
      v-else
      class="grid gap-6 p-3"
    >
      <div class="grid justify-items-center gap-3 text-center">
        <div class="avatar avatar-placeholder">
          <div class="w-14 rounded-box bg-base-200">
            <Icon
              name="lucide:plug"
              size="28"
              aria-hidden="true"
            />
          </div>
        </div>
        <h1 class="text-2xl font-bold text-balance">
          Connect {{ request.client.name }} to Besidka
        </h1>
        <p class="text-sm opacity-80">
          <a
            v-if="request.client.uri"
            :href="request.client.uri"
            target="_blank"
            rel="noopener noreferrer"
            class="underline hover:no-underline"
          >{{ request.client.name }}</a>
          <span v-else>{{ request.client.name }}</span>
          wants to access your Besidka account. After you decide, you go back
          to
          <strong
            class="break-all"
            data-testid="oauth-redirect-host"
          >{{ request.redirectHost || 'the app' }}</strong>.
        </p>
        <p class="text-xs opacity-70">
          The app chose its own name. Besidka hasn't verified it, so check
          that you started this connection yourself.
        </p>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          Signed in as
          <strong data-testid="oauth-signed-in-email">{{ user?.email }}</strong>
        </span>
        <button
          type="button"
          class="underline hover:no-underline"
          :disabled="isSubmitting"
          data-testid="oauth-switch-account"
          @click="switchAccount"
        >
          Use a different account
        </button>
      </div>
      <form
        method="post"
        :action="CONSENT_FORM_ACTION"
        class="grid gap-6"
        data-testid="oauth-consent-form"
        @submit="onFormSubmit"
      >
        <button
          type="submit"
          name="decision"
          value="none"
          class="hidden"
          aria-hidden="true"
          tabindex="-1"
        />
        <input
          type="hidden"
          name="oauth_query"
          :value="oauthQuery"
        >
        <input
          type="hidden"
          name="user_id"
          :value="shownUserId ?? ''"
        >
        <OAuthScopePicker
          v-model="selectedScopes"
          :scopes="request.scopes"
          :previous="request.previous"
          :disabled="isSubmitting"
        />
        <div
          class="rounded-box bg-base-200/60 p-4 text-sm grid gap-2"
          data-testid="oauth-consent-legal"
        >
          <p>
            Your chats, projects, files and memory can contain sensitive
            information, including information about other people.
          </p>
          <p>
            By approving, you explicitly consent to Besidka sending the data
            you allow above to {{ request.client.name }}. The app may be run
            from outside the EU, and Besidka has no contract with it, so its
            own terms and privacy policy apply to what it receives.
            <NuxtLink
              to="/privacy-policy#connected-ai-apps"
              target="_blank"
              class="underline hover:no-underline"
            >How connected apps work</NuxtLink>
          </p>
          <p>
            You can disconnect the app at any time in Profile, Connected apps.
          </p>
        </div>
        <div
          v-if="consentError"
          role="alert"
          class="alert alert-error alert-soft text-sm grid gap-1"
          data-testid="oauth-consent-error"
        >
          <strong>{{ consentError.title }}</strong>
          <span>{{ consentError.description }}</span>
        </div>
        <p
          v-if="!canApprove"
          class="text-sm text-center opacity-80"
          data-testid="oauth-consent-nothing-selected"
        >
          Choose at least one thing to share to approve, or deny the request.
        </p>
        <div class="grid grid-cols-2 gap-3">
          <UiButton
            type="submit"
            name="decision"
            value="deny"
            mode="default"
            outline
            block
            text="Deny"
            :disabled="isSubmitting"
            data-testid="oauth-consent-deny"
          />
          <UiButton
            type="submit"
            name="decision"
            value="approve"
            mode="primary"
            block
            :text="isSubmitting ? 'Connecting...' : 'Approve'"
            :disabled="isSubmitting || !canApprove"
            data-testid="oauth-consent-approve"
          />
        </div>
      </form>
    </div>
  </UiBubble>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  buildApprovedMcpScope,
  initialSelectedMcpScopes,
} from '#shared/utils/mcp-oauth-scopes'
import {
  isOAuthConsentErrorCode,
  OAUTH_CONSENT_ERROR_PARAM,
  OAUTH_CONSENT_ERRORS,
} from '#shared/utils/oauth-consent-errors'

type ConsentDecision = 'approve' | 'deny' | 'none'

const CONSENT_FORM_ACTION = '/api/v1/profiles/connected-apps/consent'
const CONSENT_DECISIONS = new Set<string>(['approve', 'deny', 'none'])

definePageMeta({
  layout: 'auth',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Connect an app',
  robots: 'noindex, nofollow',
})

const $auth = useAuth()
const { user } = $auth
const route = useRoute()

const signedOAuthQuery = computed<SignedOAuthQuery | null>(() => {
  return pickSignedOAuthQuery(route.query)
})
const oauthQuery = computed<string>(() => {
  return signedOAuthQuery.value
    ? signedOAuthQueryToString(signedOAuthQuery.value)
    : ''
})

const { data: request, error, status } = await useFetch(
  '/api/v1/profiles/connected-apps/authorization-request',
  {
    query: { oauth_query: oauthQuery },
    immediate: !!oauthQuery.value,
    watch: false,
  },
)

const selectedScopes = ref<string[]>(
  initialSelectedMcpScopes(
    request.value?.scopes ?? [],
    request.value?.previous ?? null,
  ),
)
const isSubmitting = shallowRef<boolean>(false)
const shownUserId = shallowRef<string | null>(
  user.value ? String(user.value.id) : null,
)

const consentError = computed(() => {
  const code = route.query[OAUTH_CONSENT_ERROR_PARAM]

  return isOAuthConsentErrorCode(code) ? OAUTH_CONSENT_ERRORS[code] : null
})

const invalidReason = computed<string>(() => {
  if (consentError.value) {
    return consentError.value.description
  }

  if (!oauthQuery.value) {
    return 'The link is missing the details of the app that asked to connect.'
  }

  return error.value?.message
    || 'It may have expired. Go back to the app and start again.'
})

function buildApprovedScope(): string {
  return buildApprovedMcpScope(
    request.value?.scopes ?? [],
    selectedScopes.value,
  )
}

const canApprove = computed<boolean>(() => {
  return buildApprovedScope().length > 0
})

async function isShownAccountStillSignedIn(): Promise<boolean> {
  await $auth.fetchSession({ disableCookieCache: true })

  return !!user.value && String(user.value.id) === shownUserId.value
}

function isRequestExpired(): boolean {
  const expiresAt = request.value?.expiresAt

  return !expiresAt || new Date(expiresAt).getTime() < Date.now()
}

function sendDecision(accept: boolean) {
  return $auth.client.oauth2.consent(
    accept
      ? { accept: true, scope: buildApprovedScope() }
      : { accept: false },
  )
}

async function submit(accept: boolean) {
  if (isSubmitting.value || (accept && !canApprove.value)) {
    return
  }

  if (isRequestExpired()) {
    useErrorMessage(
      'This connection request has expired',
      'Go back to the app you were connecting and start again.',
    )

    return
  }

  isSubmitting.value = true

  try {
    if (!await isShownAccountStillSignedIn()) {
      useErrorMessage(
        'Your account changed in another tab',
        'Reload this page to see which account you are connecting.',
      )
      isSubmitting.value = false

      return
    }

    let consentResult = await sendDecision(accept)

    if (consentResult.error?.code === ADMIN_STEP_UP_REQUIRED) {
      if (!await requestAdminStepUp()) {
        isSubmitting.value = false

        return
      }

      consentResult = await sendDecision(accept)
    }

    const { data, error: consentRequestError } = consentResult

    if (consentRequestError) {
      useErrorMessage(
        consentRequestError.message || 'Failed to save your decision',
      )
      isSubmitting.value = false

      return
    }

    if (!readOAuthRedirectUrl(data)) {
      useErrorMessage(
        OAUTH_CONSENT_ERRORS.failed.title,
        OAUTH_CONSENT_ERRORS.failed.description,
      )
      isSubmitting.value = false
    }
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Failed to save your decision',
      parsedException.why,
    )
    isSubmitting.value = false
  }
}

function readSubmittedDecision(event: SubmitEvent): ConsentDecision | null {
  const submitter = event.submitter

  if (!(submitter instanceof HTMLButtonElement)) {
    return null
  }

  return CONSENT_DECISIONS.has(submitter.value)
    ? submitter.value as ConsentDecision
    : null
}

async function onFormSubmit(event: SubmitEvent) {
  const decision = readSubmittedDecision(event)

  if (!decision) {
    return
  }

  event.preventDefault()

  if (decision === 'none') {
    return
  }

  await submit(decision === 'approve')
}

async function switchAccount() {
  const signedQuery = signedOAuthQuery.value

  await $auth.signOut()
  await navigateTo(appendSignedOAuthQueryToPath('/signin', signedQuery))
}
</script>
