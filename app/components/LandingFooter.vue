<template>
  <footer class="px-3 sm:px-4 pb-8 pt-2">
    <div class="bubble max-w-3xl mx-auto rounded-2xl px-6 py-8">
      <div class="flex flex-col gap-8">
        <div class="grid items-start grid-cols-1 sm:grid-cols-3 gap-8">
          <div class="flex flex-col gap-3 sm:col-span-3 md:col-span-2 max-md:items-center">
            <NuxtLink
              to="/"
              class="btn btn-ghost btn-ghost-legacy btn-sm md:self-start -translate-x-4 rounded-full"
              aria-label="Besidka home"
            >
              <Logo class="h-7 w-auto" />
            </NuxtLink>
            <p class="text-sm text-base-content/70 max-w-xs leading-relaxed max-md:text-center">
              Your digital besidka for all AI chats. Bring your API key.
              Open-source and private.
            </p>
          </div>

          <div class="flex items-center justify-center md:justify-end sm:max-md:col-span-3 gap-3">
            <a
              href="https://github.com/besidka/besidka"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-circle"
              aria-label="Besidka on GitHub"
              @click="track('footer_link_click', { target: 'github' })"
            >
              <Icon
                name="streamline-logos:github-logo-2-solid"
                size="24"
                aria-hidden="true"
              />
              <span class="sr-only">(opens in new tab)</span>
            </a>
            <a
              href="https://x.com/besidka_ai"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-circle"
              aria-label="Besidka on X (formerly Twitter)"
              @click="track('footer_link_click', { target: 'twitter' })"
            >
              <Icon
                name="streamline-logos:twitter-logo-1-solid"
                size="24"
                aria-hidden="true"
              />
              <span class="sr-only">(opens in new tab)</span>
            </a>
            <a
              href="https://www.linkedin.com/company/besidka"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-circle"
              aria-label="Besidka on LinkedIn"
              @click="track('footer_link_click', {
                target: 'linkedin',
              })"
            >
              <Icon
                name="streamline-logos:linkedin-logo-block"
                size="24"
                aria-hidden="true"
              />
              <span class="sr-only">(opens in new tab)</span>
            </a>
          </div>
        </div>

        <div
          class="grid items-start gap-8"
          :class="isHomePage
            ? 'grid-cols-1 sm:grid-cols-3'
            : 'grid-cols-1 sm:grid-cols-2'"
        >
          <div v-if="isHomePage" class="flex flex-col gap-3 items-start max-sm:items-center">
            <h3
              class="text-sm font-black text-base-content uppercase
                tracking-wide"
            >
              On this page
            </h3>
            <nav
              class="flex flex-col gap-2 items-start max-sm:items-center"
              aria-label="Sections on this page"
            >
              <a
                v-for="section in sections"
                :key="section.hash"
                :href="section.hash"
                class="link link-hover text-sm"
                @click="track('footer_link_click', { target: section.hash })"
              >
                {{ section.label }}
              </a>
            </nav>
          </div>

          <div class="flex flex-col gap-8">
            <div class="flex flex-col gap-3 items-start max-sm:items-center">
              <h3
                class="text-sm font-black text-base-content uppercase
                  tracking-wide"
              >
                Guides
              </h3>
              <nav
                aria-label="Guides"
                class="flex flex-col gap-2 items-start max-sm:items-center"
              >
                <NuxtLink
                  to="/help"
                  data-testid="landing-footer-help-link"
                  class="link link-hover text-sm"
                  @click="track('footer_link_click', { target: 'help' })"
                >
                  Help
                </NuxtLink>
                <NuxtLink
                  to="/byok"
                  data-testid="landing-footer-byok-link"
                  class="link link-hover text-sm"
                  @click="track('footer_link_click', { target: 'byok' })"
                >
                  BYOK guide
                </NuxtLink>
                <NuxtLink
                  to="/memory"
                  data-testid="landing-footer-memory-link"
                  class="link link-hover text-sm"
                  @click="track('footer_link_click', { target: 'memory' })"
                >
                  Memory guide
                </NuxtLink>
                <NuxtLink
                  v-for="keyGuide in keyGuides"
                  :key="keyGuide.path"
                  :to="keyGuide.path"
                  :data-testid="`landing-footer-guide-link-${
                    resolveGuideSlug(keyGuide.path)}`"
                  class="link link-hover text-sm"
                  @click="track('footer_link_click', {
                    target: resolveGuideSlug(keyGuide.path),
                  })"
                >
                  {{ keyGuide.title }}
                </NuxtLink>
              </nav>
            </div>

            <div class="flex flex-col gap-3 items-start max-sm:items-center">
              <h3
                class="text-sm font-black text-base-content uppercase
                  tracking-wide"
              >
                Legal
              </h3>
              <nav
                aria-label="Legal links"
                class="flex flex-col gap-2 items-start max-sm:items-center"
              >
                <NuxtLink
                  to="/terms-of-use"
                  class="link link-hover text-sm"
                >
                  Terms of Use
                </NuxtLink>
                <NuxtLink
                  to="/privacy-policy"
                  data-testid="landing-footer-privacy-link"
                  class="link link-hover text-sm"
                >
                  Privacy Policy
                </NuxtLink>
                <NuxtLink
                  to="/cookie-policy"
                  class="link link-hover text-sm"
                >
                  Cookie Policy
                </NuxtLink>
                <button
                  type="button"
                  class="link link-hover text-sm"
                  aria-haspopup="dialog"
                  data-testid="footer-cookie-settings"
                  @click="openCookieSettings"
                >
                  Cookie settings
                </button>
              </nav>
            </div>
          </div>

          <div class="flex flex-col gap-3 items-start max-sm:items-center">
            <h3
              class="text-sm font-black text-base-content uppercase
                tracking-wide"
            >
              Open Source
            </h3>
            <div class="flex flex-col gap-2 items-start max-sm:items-center">
              <address class="not-italic">
                <a
                  href="https://github.com/besidka/besidka"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="link link-hover text-sm"
                  @click="track('footer_link_click', { target: 'github' })"
                >
                  GitHub
                  <span class="sr-only">(opens in new tab)</span>
                </a>
              </address>
              <p class="text-sm text-base-content/70">
                MIT License
              </p>
              <LandingGithubStarsBadge :show-label="false" class="self-start" />
            </div>
          </div>
        </div>
      </div>

      <div
        class="mt-10 pt-6 border-t border-base-300 flex flex-col sm:flex-row
          items-center justify-between gap-2 text-xs text-base-content/70"
      >
        <p>© {{ year }} Besidka. All rights reserved.</p>
        <p class="text-center">
          Made by
          <NuxtLink
            v-if="authorGithubProfile"
            :to="authorGithubProfile"
            class="link"
            target="_blank"
          >
            Serhii Chernenko
          </NuxtLink>
          <template v-else>Serhii Chernenko</template>
          with care for the open-source community.
        </p>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
const year = useState('footer-year', () => new Date().getFullYear())
const { authorGithubProfile } = useRuntimeConfig().public

// One entry per heading id in content/index.md, and the only place that has to
// stay in sync with them.
const sections = [
  { hash: '#community', label: 'Community' },
  { hash: '#subscriptions', label: 'The subscription trap' },
  { hash: '#benefits', label: 'Why Besidka' },
  { hash: '#how-it-works', label: 'How it works' },
  { hash: '#features', label: 'Features' },
  { hash: '#use-cases', label: 'Who it is for' },
  { hash: '#pricing', label: 'Pricing' },
  { hash: '#self-hosting', label: 'Self-hosting' },
  { hash: '#about-the-name', label: 'The name' },
  { hash: '#faq', label: 'FAQ' },
]
const { track } = useLandingAnalytics()
const route = useRoute()

const { data: keyGuides } = await useAsyncData(
  'footer-key-guides',
  async () => {
    try {
      return await queryCollection('keyGuides')
        .select('path', 'title')
        .order('path', 'ASC')
        .all()
    } catch {
      return []
    }
  },
  { default: () => [] },
)

function resolveGuideSlug(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? ''
}

const isHomePage = computed<boolean>(() => route.path === '/')

function openCookieSettings(event: MouseEvent): void {
  useCookieConsentUi().expand({
    userInitiated: true,
    trigger: event.currentTarget as HTMLElement,
  })
}
</script>
