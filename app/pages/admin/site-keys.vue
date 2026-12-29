<template>
  <div class="grid gap-6">
    <p class="text-sm text-base-content/70">
      Provider keys that the site pays for. A key alone opens nothing: no
      request of a person uses it until you pick what is free on the
      <NuxtLink
        to="/admin/free-access"
        class="link"
      >Free access</NuxtLink>
      page. An offer that is still open there works again as soon as you save a
      key for its provider. Keys are encrypted and never shown again, not even
      to you.
    </p>
    <div
      role="note"
      class="alert alert-soft alert-info !items-start"
      data-testid="admin-site-keys-limit-note"
    >
      <Icon
        name="lucide:info"
        size="20"
        class="mt-0.5 shrink-0"
        aria-hidden="true"
      />
      <p class="text-sm">
        Make a separate key or project for the site at each provider, with a
        spending limit where the provider has one. It protects your budget even
        if this site makes a mistake.
      </p>
    </div>
    <ProfileKeysSections />
    <section class="bubble p-6">
      <AdminChangeHistory
        :history-key="ADMIN_SITE_KEYS_HISTORY_KEY"
        :target="{ action: 'site-key.set' }"
        :describe="describeSiteKeyChange"
        empty-text="No key was changed yet."
        is-card
      />
    </section>
  </div>
</template>
<script setup lang="ts">
definePageMeta({
  layout: 'admin',
  middleware: 'admin',
  auth: {
    only: 'user',
  },
})

useSeoMeta({
  title: 'Site keys · Admin',
  robots: 'noindex, nofollow',
})

provideSiteKeyPlace()
</script>
