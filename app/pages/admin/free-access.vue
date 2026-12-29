<template>
  <div class="grid gap-6">
    <p class="text-sm text-base-content/70">
      What people can use without a key of their own. The keys on the
      <NuxtLink
        to="/admin/site-keys"
        class="link"
      >Site keys</NuxtLink>
      page pay for it. Only the models that you choose here are free, and a new
      model of a provider is never added by itself.
    </p>
    <div
      role="note"
      class="alert alert-soft alert-info !items-start"
      data-testid="admin-free-access-people-note"
    >
      <Icon
        name="lucide:info"
        size="20"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <p class="text-sm">
        An open offer works only for people who have the feature
        <NuxtLink
          :to="`/admin/features/${FREE_ACCESS_FEATURE_KEY}`"
          class="link"
        >Free access</NuxtLink>.
        Only chats can be free for now, and the tools of a provider, such as its
        web search, stay off.
      </p>
    </div>
    <div
      v-if="status === 'pending' && !data"
      class="grid gap-2"
    >
      <div class="skeleton skeleton--default h-48 w-full" />
      <div class="skeleton skeleton--default h-32 w-full" />
    </div>
    <div
      v-else-if="error || !data"
      role="alert"
      class="alert alert-error alert-soft"
      data-testid="admin-free-access-error"
    >
      <span>The offers did not load.</span>
      <UiButton
        text="Retry"
        size="sm"
        mode="default"
        outline
        normal-case
        class="hitslop"
        @click="refresh()"
      />
    </div>
    <template v-else>
      <AdminSiteOfferCard
        v-for="offer in data.offers"
        :key="offer.id"
        :offer="offer"
        :paying-providers="data.payingProviders"
        :free-elsewhere="listModelsFreeElsewhere(
          offer,
          data.offers,
          data.payingProviders,
        )"
        @changed="onChanged"
      />
      <AdminSiteOfferCard
        :key="`new-${newCardKey}`"
        :offer="null"
        :paying-providers="data.payingProviders"
        @changed="onCreated"
      />
      <section class="bubble rounded-box p-6">
        <AdminChangeHistory
          :history-key="ADMIN_SITE_OFFERS_HISTORY_KEY"
          :target="{ action: 'site-offer.set' }"
          :describe="describeSiteOfferChange"
          empty-text="No offer was changed yet."
          is-card
        />
      </section>
    </template>
  </div>
</template>
<script setup lang="ts">
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Free access · Admin',
  robots: 'noindex, nofollow',
})

const { refreshFeatures } = useFeatures()

const newCardKey = shallowRef<number>(0)

const { data, status, error, refresh } = await useLazyFetch(
  '/api/v1/admin/free-access',
)

async function onChanged() {
  await Promise.all([
    refresh(),
    refreshNuxtData(ADMIN_SITE_OFFERS_HISTORY_KEY),
    refreshFeatures(),
  ])
}

/** The new offer now has a card of its own, so the form starts empty. */
async function onCreated() {
  await onChanged()

  newCardKey.value += 1
}
</script>
