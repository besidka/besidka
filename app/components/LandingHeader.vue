<template>
  <header class="sticky top-0 z-40 px-3 sm:px-4 pt-3">
    <nav
      class="bubble max-w-3xl mx-auto rounded-full px-4 sm:px-5 h-13
        flex items-center justify-between gap-4"
      aria-label="Main navigation"
    >
      <NuxtLink
        to="/"
        class="btn btn-sm btn-ghost btn-ghost-legacy -translate-x-2.5 rounded-full"
        aria-label="Besidka home"
      >
        <Logo class="h-7 w-auto" />
      </NuxtLink>

      <ul
        class="hidden md:flex items-center gap-6 text-sm
          list-none m-0 p-0"
      >
        <template v-if="isHomePage">
          <li>
            <a
              href="#features"
              class="link link-hover text-sm"
            >
              Features
            </a>
          </li>
          <li>
            <a
              href="#how-it-works"
              class="link link-hover text-sm"
            >
              How it works
            </a>
          </li>
          <li>
            <a
              href="#faq"
              class="link link-hover text-sm"
            >
              FAQ
            </a>
          </li>
        </template>
        <li>
          <NuxtLink
            to="/help"
            class="link link-hover text-sm"
            data-testid="landing-header-help-link"
          >
            Help
          </NuxtLink>
        </li>
      </ul>

      <div class="flex items-center gap-2 translate-x-2.5">
        <NuxtLink
          to="/help"
          class="btn btn-ghost btn-circle btn-sm md:hidden"
          aria-label="Help"
          data-testid="landing-header-help-icon"
        >
          <Icon
            name="lucide:circle-question-mark"
            size="16"
            aria-hidden="true"
          />
        </NuxtLink>
        <SidebarThemeSwitcher tips tips-position="bottom" size="sm" />
        <NuxtLink
          v-if="loggedIn"
          to="/chats/new"
          class="group/cta btn btn-accent btn-sm rounded-full max-xs:btn-circle"
          @click="track('header_cta_click', { target: '/chats/new' })"
        >
          <span class="max-xs:sr-only">New chat</span>
          <Icon
            name="lucide:message-circle-plus"
            size="16"
            class="cta-icon"
            aria-hidden="true"
          />
        </NuxtLink>
        <NuxtLink
          v-else
          :to="withAuthUtm('/signup')"
          class="btn btn-accent btn-sm rounded-full max-xs:btn-circle"
          @click="track('header_cta_click', { target: '/signup' })"
        >
          <span class="max-xs:sr-only">Get started</span>
          <Icon
            name="lucide:user-plus"
            size="16"
            class="cta-icon"
            aria-hidden="true"
          />
        </NuxtLink>
      </div>
    </nav>
  </header>
</template>

<script setup lang="ts">
const { loggedIn } = useAuth()
const { track } = useLandingAnalytics()
const { withAuthUtm } = useUtmAttribution()
const route = useRoute()
const isHomePage = computed<boolean>(() => route.path === '/')
</script>
