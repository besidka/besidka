<template>
  <UiBubble class="grow sm:w-md max-w-full">
    <div class="my-2 sm:my-4 text-center">
      <h1 class="mb-2 text-3xl font-bold">
        Company sign-in
      </h1>
      <p class="opacity-80">
        Use the account that your company gave you
      </p>
    </div>
    <div
      v-if="problem"
      role="alert"
      class="alert alert-soft alert-error mx-3 items-start!"
      data-testid="company-sign-in-problem"
    >
      <Icon
        name="lucide:triangle-alert"
        size="20"
        class="mt-0.5 shrink-0"
      />
      <div class="grid gap-2">
        <p class="font-bold">{{ problem.title }}</p>
        <p class="text-sm">{{ problem.description }}</p>
      </div>
    </div>
    <UiForm
      class="w-full"
      @submit="onSubmit"
    >
      <UiFormFieldset>
        <UiFormInput
          v-model="email"
          autocomplete="email"
          type="email"
          label="Work email"
          placeholder="you@company.com"
          :rules="[Validation.required(), Validation.email()]"
          :disabled="isPending"
          data-testid="company-sign-in-email"
        >
          <template #labelBefore>
            <Icon
              name="lucide:at-sign"
              size="16"
            />
          </template>
        </UiFormInput>
      </UiFormFieldset>
      <UiFormFieldset class="flex justify-center mt-4">
        <UiButton
          type="submit"
          block
          :text="isPending ? 'Opening...' : 'Continue'"
          icon-name="lucide:building-2"
          :disabled="isPending"
          data-testid="company-sign-in-continue"
        />
      </UiFormFieldset>
    </UiForm>
    <AuthOAuthNotice method="your company account" />
    <div class="grid gap-3 p-3">
      <p class="text-sm opacity-80">
        If you are new, this makes a Besidka account for you and adds you to
        the organization of your company. Whoever manages your company account
        could use it to sign in as you.
      </p>
      <OrganizationVisibility />
    </div>
    <p class="flex items-center justify-center gap-2 py-2 text-center">
      <Icon
        name="lucide:arrow-left"
        size="16"
      />
      <NuxtLink
        :to="signinLink"
        class="underline hover:no-underline"
      >Back to Sign in</NuxtLink>
    </p>
  </UiBubble>
</template>
<script setup lang="ts">
import type { CompanySignInErrorText } from '#shared/utils/organization-sso'
import UiForm from '~/components/ui/Form.vue'

/**
 * A `signin/` directory would make this page a child of `signin.vue`, so the
 * file sits next to it and names its address here.
 */
definePageMeta({
  path: '/signin/company',
  layout: 'auth',
  auth: {
    only: 'guest',
  },
})

useSeoMeta({
  title: 'Company Sign In',
  robots: 'noindex, nofollow',
})

const { Validation } = useValidation()
const route = useRoute()

const email = shallowRef<string>('')
const isPending = shallowRef<boolean>(false)

const safeNext = computed<string | null>(() => {
  return resolveSafeNextPath(route.query.next)
})
const signinLink = computed<string>(() => {
  return appendSignedOAuthQueryToPath(
    appendNextToPath('/signin', safeNext.value),
    pickSignedOAuthQuery(route.query),
  )
})
const problem = computed<CompanySignInErrorText | null>(() => {
  const code = route.query.error

  return typeof code === 'string' && code
    ? describeCompanySignInError(code)
    : null
})

const { data } = await useFetch('/api/v1/company-sign-in', {
  key: 'company-sign-in',
})

if (data.value?.isAvailable === false) {
  throw createError({
    status: 404,
    statusText: 'Page not found',
    fatal: true,
  })
}

async function onSubmit() {
  if (isPending.value) {
    return
  }

  isPending.value = true

  try {
    await startCompanySignIn({
      email: email.value.trim(),
      ...(safeNext.value ? { callbackURL: safeNext.value } : {}),
    })
  } finally {
    isPending.value = false
  }
}
</script>
