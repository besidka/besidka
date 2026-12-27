<template>
  <UiBubble class="grow sm:w-md max-w-full">
    <div class="my-2 sm:my-4 text-center">
      <h1 class="mb-2 text-3xl font-bold capitalize">
        Welcome back
      </h1>
      <p class="opacity-80">
        Sign in to your account to continue
      </p>
    </div>
    <ul class="grid gap-4 p-3">
      <li>
        <AuthLastUsedContainer>
          <Transition name="slide-fade">
            <LazyAuthLastUsedBadge v-if="lastLoginMethod === 'google'" />
          </Transition>
          <UiButton
            text="Sign in with Google"
            block
            :mode="lastLoginMethod === 'google' ? 'accent' : 'primary'"
            :disabled="pending || isSocialOAuthDisabled"
            @click="socialSignIn('google')"
          >
            <template #icon>
              <SvgoGoogle class="icon" />
            </template>
          </UiButton>
        </AuthLastUsedContainer>
      </li>
      <li>
        <AuthLastUsedContainer>
          <Transition name="slide-fade">
            <LazyAuthLastUsedBadge v-if="lastLoginMethod === 'github'" />
          </Transition>
          <UiButton
            text="Sign in with GitHub"
            block
            :mode="lastLoginMethod === 'github' ? 'accent' : 'primary'"
            :disabled="pending || isSocialOAuthDisabled"
            @click="socialSignIn('github')"
          >
            <template #icon>
              <SvgoGithub class="icon" />
            </template>
          </UiButton>
        </AuthLastUsedContainer>
      </li>
      <li v-if="isCompanySignInOffered">
        <AuthCompanyButton
          text="Sign in with your company"
          :disabled="pending || isSocialOAuthDisabled"
        />
      </li>
    </ul>
    <AuthOAuthNotice />
    <LazyAuthInAppAlert v-if="displayEmbeddedBrowserWarning" />
    <div class="divider max-sm:my-2">or continue with</div>
    <UiForm
      class="w-full"
      @submit="onSubmit"
    >
      <UiFormFieldset>
        <UiFormInput
          v-model="data.email"
          autocomplete="email webauthn"
          type="email"
          placeholder="example@example.com"
          :rules="[Validation.required(), Validation.email()]"
          :disabled="pending"
        >
          <template #labelBefore>
            <Icon
              name="lucide:at-sign"
              size="16"
            />
          </template>
          <template #labelAfter>
            <span
              class="tooltip tooltip-left"
              :class="lastLoginMethod === 'passkey' ? 'tooltip-accent' : ''"
              :data-tip="`Sign in with passkey${lastLoginMethod === 'passkey'
                ? ' (last used)'
                : ''}`
              "
            >
              <button
                type="button"
                class="btn btn-ghost btn-circle btn-xs hitslop"
                :class="lastLoginMethod === 'passkey' ? 'btn-accent' : 'btn-primary dark:btn-ghost-legacy'"
                :disabled="pending"
                data-testid="signin-passkey"
                aria-label="Sign in with passkey"
                @click="signInWithPasskey"
              >
                <Icon
                  name="lucide:fingerprint"
                  size="16"
                />
                <span class="sr-only">Sign in with passkey</span>
              </button>
            </span>
          </template>
        </UiFormInput>
        <UiFormInput
          v-model="data.password"
          autocomplete="current-password"
          :type="type"
          placeholder="Enter your password"
          :rules="[Validation.required()]"
          :disabled="pending"
        >
          <template #labelBefore>
            <Icon
              :name="labelIcon"
              size="16"
            />
          </template>
          <template #labelAfter>
            <span
              :class="{
                'tooltip tooltip-left': data.password.length,
              }"
              :data-tip="revealTip"
            >
              <button
                type="button"
                class="btn btn-ghost btn-circle btn-xs hitslop"
                :disabled="!data.password.length"
                @click="displayPassword = !displayPassword"
              >
                <Icon
                  :name="revealIcon"
                  size="16"
                />
                <span class="sr-only">{{ revealTip }}</span>
              </button>
            </span>
          </template>
        </UiFormInput>
        <div class="flex items-center justify-between gap-2 sm:-mt-3">
          <UiFormCheckbox
            v-model="data.rememberMe"
            :disabled="pending"
          >
            Remember me
          </UiFormCheckbox>
          <NuxtLink
            to="/reset-password"
            class="text-sm underline hover:no-underline"
          >
            Forgot password?
          </NuxtLink>
        </div>
      </UiFormFieldset>
      <AuthTurnstile ref="turnstile" action="auth" />
      <UiFormFieldset class="flex justify-center mt-4">
        <AuthLastUsedContainer>
          <Transition name="slide-fade">
            <LazyAuthLastUsedBadge v-if="lastLoginMethod === 'email'" />
          </Transition>
          <UiButton
            type="submit"
            block
            :mode="lastLoginMethod === 'email' ? 'accent' : 'primary'"
            :text="pending ? 'Signing in...' : 'Sign in'"
            icon-name="lucide:log-in"
            :disabled="pending"
          />
        </AuthLastUsedContainer>
      </UiFormFieldset>
    </UiForm>
    <p class="py-2 text-center">
      Don't have an account? <NuxtLink :to="signupLink" class="underline hover:no-underline">Sign up</NuxtLink>
    </p>
  </UiBubble>
</template>
<script setup lang="ts">
import { parseError } from 'evlog'
import UiForm from '~/components/ui/Form.vue'
import type TurnstileComponent from '~/components/Auth/Turnstile.client.vue'

interface Data {
  email: string
  password: string
  rememberMe?: boolean
}

definePageMeta({
  layout: 'auth',
  auth: {
    only: 'guest',
  },
})

useSeoMeta({
  title: 'Sign In',
  robots: 'noindex, nofollow',
})

const { Validation } = useValidation()

const displayPassword = shallowRef<boolean>(false)

const type = computed<'password' | 'text'>(() => {
  return displayPassword.value ? 'text' : 'password'
})
const labelIcon = computed<
  'lucide:lock-keyhole' | 'lucide:lock-keyhole-open'
>(() => {
  return displayPassword.value
    ? 'lucide:lock-keyhole-open'
    : 'lucide:lock-keyhole'
})
const revealIcon = computed<
  'lucide:eye' | 'lucide:eye-closed'
>(() => {
  return displayPassword.value
    ? 'lucide:eye-closed'
    : 'lucide:eye'
})
const revealTip = computed(() => {
  return displayPassword.value ? 'Hide password' : 'Show password'
})

const data = shallowReactive<Data>({
  email: '',
  password: '',
  rememberMe: true,
})

const {
  signIn,
  lastLoginMethod,
  options,
} = useAuth()

const { resolveUtm, withUtm } = useUtmAttribution()
const route = useRoute()

const safeNext = computed<string | null>(() => {
  return resolveSafeNextPath(route.query.next)
})
const signedOAuthQuery = computed<SignedOAuthQuery | null>(() => {
  return pickSignedOAuthQuery(route.query)
})
const signupLink = computed<string>(() => {
  return appendSignedOAuthQueryToPath(
    withUtm(appendNextToPath('/signup', safeNext.value)),
    signedOAuthQuery.value,
  )
})

const isCompanySignInOffered = useCompanySignInOffer()

const turnstile = ref<InstanceType<typeof TurnstileComponent> | null>(null)
const { requestToken } = useCaptcha(() => turnstile.value)
const pending = shallowRef<boolean>(false)

const isSocialOAuthDisabled = computed<boolean>(() => {
  if (!import.meta.client) {
    return false
  }

  return isLikelyEmbeddedBrowser()
})
const displayEmbeddedBrowserWarning = computed<boolean>(() => {
  return isSocialOAuthDisabled.value
})

// Conditional-mediation autofill can resolve arbitrarily late (or after the
// user gives up and clicks the visible button instead), so both passkey
// entry points share this counter — mirroring the latestSessionFetchId
// pattern in useAuth() — to detect when their own attempt has been
// superseded and skip navigating on a stale result.
let latestPasskeySignInAttemptId = 0

onMounted(async () => {
  try {
    const supportsAutofill = await browserSupportsWebAuthnAutofill()

    if (!supportsAutofill) {
      return
    }

    await runPasskeySignIn({ autoFill: true })
  } catch {
    return
  }
})

async function runPasskeySignIn(
  { autoFill = false }: { autoFill?: boolean } = {},
) {
  const attemptId = ++latestPasskeySignInAttemptId
  const { data, error } = await signIn.passkey({ autoFill })

  if (error) {
    if (!autoFill) {
      const errorCode = 'code' in error ? error.code : undefined

      if (!isPasskeyCeremonyCanceled(errorCode)) {
        useErrorMessage(error.message || 'Failed to sign in with passkey')
      }
    }

    return
  }

  if (attemptId !== latestPasskeySignInAttemptId) {
    return
  }

  useSuccessMessage('Successfully signed in')

  if (readOAuthRedirectUrl(data)) {
    return
  }

  const path = typeof options.redirectUserTo === 'string'
    ? options.redirectUserTo
    : options.redirectUserTo?.path

  reloadNuxtApp({
    path: safeNext.value || path || '/chats/new',
    force: true,
  })
}

async function socialSignIn(provider: 'google' | 'github') {
  pending.value = true

  try {
    await signInWithSocialOAuth(
      provider,
      appendUtmToPath(safeNext.value ?? '/chats/new', resolveUtm()),
    )
  } finally {
    pending.value = false
  }
}

async function signInWithPasskey() {
  pending.value = true

  try {
    await runPasskeySignIn()
  } finally {
    pending.value = false
  }
}

async function onSubmit() {
  if (pending.value) {
    return
  }

  pending.value = true

  try {
    const token = await requestToken()

    if (token === null) {
      return
    }

    const { data: result, error } = await signIn.email({
      email: data.email,
      password: data.password,
      rememberMe: data.rememberMe,
      callbackURL: safeNext.value ?? '/chats/new',
      fetchOptions: {
        headers: token ? { 'x-captcha-response': token } : {},
      },
    })

    if (error) {
      useErrorMessage(error.message)
      // if (error.code === errorCodes.EMAIL_NOT_VERIFIED) {
      //   useErrorMessage('Please verify your email before signing in.')
      // } else {
      //   useErrorMessage(error.message)
      // }
      turnstile.value?.reset()

      return
    }

    if (result && 'twoFactorRedirect' in result && result.twoFactorRedirect) {
      await navigateTo(appendSignedOAuthQueryToPath(
        appendNextToPath('/2fa', safeNext.value),
        signedOAuthQuery.value,
      ))

      return
    }

    useSuccessMessage('Successfully signed in')
  } catch (exception) {
    const parsedException = parseError(exception)

    useErrorMessage(
      parsedException.message || 'Something went wrong',
      parsedException.why,
    )
    turnstile.value?.reset()
  } finally {
    pending.value = false
  }
}
</script>
<style scoped>
  .slide-fade-enter-active {
    transition: all 0.3s ease-out;
  }

  .slide-fade-leave-active {
    transition: all 0.8s cubic-bezier(1, 0.5, 0.8, 1);
  }

  .slide-fade-enter-from,
  .slide-fade-leave-to {
    transform: translateY(5px);
    opacity: 0;
  }
</style>
