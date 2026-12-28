<template>
  <footer class="px-3 sm:px-4 pb-8 pt-2">
    <div
      class="bubble max-w-3xl mx-auto rounded-2xl px-5 sm:px-6
        pt-2.5 md:pt-5 pb-4"
    >
      <div
        class="grid md:grid-cols-[12rem_1fr_2.1fr] md:items-start gap-2 md:gap-6"
      >
        <div
          class="flex flex-wrap items-center justify-between
            md:flex-col md:flex-nowrap md:items-start"
        >
          <NuxtLink
            to="/"
            class="btn btn-ghost btn-ghost-legacy btn-sm -mx-3.25 md:my-1
              rounded-full hitslop"
            aria-label="Besidka home"
          >
            <Logo class="h-5.5 min-[360px]:h-7 w-auto" />
          </NuxtLink>
          <p
            class="hidden md:block mt-1 text-sm leading-relaxed
              text-base-content/70"
          >
            Your digital besidka for all AI chats. Open-source and private.
          </p>
          <div class="flex items-center -mx-3">
            <a
              v-for="social in socials"
              :key="social.target"
              :href="social.href"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-circle"
              :aria-label="social.label"
              @click="track('footer_link_click', { target: social.target })"
            >
              <Icon
                :name="social.icon"
                size="22"
                aria-hidden="true"
              />
              <span class="sr-only">(opens in new tab)</span>
            </a>
          </div>
        </div>

        <details
          v-for="section in sections"
          :key="`mobile-${section.id}`"
          class="group md:hidden rounded-2xl bg-base-100/50
            open:bg-base-100/70 transition-colors"
          :data-testid="`landing-footer-mobile-${section.id}`"
        >
          <summary
            class="flex items-center justify-between gap-4 min-h-12 px-4 py-3
              cursor-pointer list-none text-base font-medium
              text-base-content select-none rounded-2xl
              focus-visible:outline-2 focus-visible:outline-primary
              focus-visible:outline-offset-2"
          >
            <span>{{ section.title }}</span>
            <Icon
              name="lucide:chevron-down"
              class="w-4 h-4 shrink-0 text-base-content/40
                transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <nav
            :aria-label="section.title"
            class="grid grid-cols-2 gap-x-6 ps-4 pb-2"
          >
            <NuxtLink
              v-for="link in section.links"
              :key="link.to"
              :to="link.to"
              class="link link-hover flex items-center gap-2 text-sm py-1
                pointer-coarse:min-h-12"
              @click="track('footer_link_click', { target: link.target })"
            >
              <ProviderIcon
                v-if="link.providerId"
                :provider-id="link.providerId"
                class="!size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span class="min-[360px]:whitespace-nowrap">
                {{ link.label }}<span
                  v-if="link.hiddenLabel"
                  class="sr-only"
                >{{ ` ${link.hiddenLabel}` }}</span>
              </span>
            </NuxtLink>
          </nav>
        </details>

        <div
          v-for="section in sections"
          :key="section.id"
          class="hidden md:block pt-3.5"
          :data-testid="`landing-footer-${section.id}`"
        >
          <h3
            class="mb-2 text-sm font-black text-base-content uppercase
              tracking-wide"
          >
            {{ section.title }}
          </h3>
          <nav
            :aria-label="section.title"
            class="grid gap-x-5"
            :class="{ 'grid-cols-2': section.isWide }"
          >
            <NuxtLink
              v-for="link in section.links"
              :key="link.to"
              :to="link.to"
              :data-testid="`landing-footer-${link.testId}`"
              class="link link-hover flex items-center gap-2 text-sm py-1
                pointer-coarse:min-h-12"
              @click="track('footer_link_click', { target: link.target })"
            >
              <ProviderIcon
                v-if="link.providerId"
                :provider-id="link.providerId"
                class="!size-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>
                {{ link.label }}<span
                  v-if="link.hiddenLabel"
                  class="sr-only"
                >{{ ` ${link.hiddenLabel}` }}</span>
              </span>
            </NuxtLink>
          </nav>
        </div>
      </div>

      <div
        class="mt-2 md:mt-3.5 md:pt-2.5 md:border-t border-base-300
          flex flex-col gap-2 md:flex-row md:items-center md:justify-between
          md:gap-x-6"
      >
        <nav
          aria-label="Legal links"
          class="grid grid-cols-2 gap-2 md:flex md:items-center md:gap-x-6
            max-md:*:min-h-12 max-md:*:content-center max-md:*:rounded-2xl
            max-md:*:bg-base-100/50 max-md:*:ps-4 max-md:*:pe-2"
        >
          <NuxtLink
            to="/terms-of-use"
            class="link link-hover text-sm py-1 pointer-coarse:min-h-12
              pointer-coarse:content-center"
          >
            Terms of Use
          </NuxtLink>
          <NuxtLink
            to="/privacy-policy"
            data-testid="landing-footer-privacy-link"
            class="link link-hover text-sm py-1 pointer-coarse:min-h-12
              pointer-coarse:content-center"
          >
            Privacy Policy
          </NuxtLink>
          <NuxtLink
            to="/cookie-policy"
            class="link link-hover text-sm py-1 pointer-coarse:min-h-12
              pointer-coarse:content-center"
          >
            Cookie Policy
          </NuxtLink>
          <button
            type="button"
            class="link link-hover text-sm text-start py-1
              pointer-coarse:min-h-12"
            aria-haspopup="dialog"
            data-testid="footer-cookie-settings"
            @click="openCookieSettings"
          >
            Cookie settings
          </button>
        </nav>
        <LandingGithubStarsBadge
          class="md:-mx-2 max-md:w-full max-md:h-12 max-md:justify-start
            max-md:rounded-2xl max-md:bg-base-100/50 max-md:px-4
            max-md:text-sm"
        />
      </div>

      <div
        class="pt-3.5 lg:pt-2.5 lg:pointer-coarse:pt-0
          flex flex-col lg:flex-row items-center lg:items-baseline
          lg:justify-between gap-x-4 gap-y-1 text-xs text-base-content/70"
      >
        <p>© {{ year }} Besidka. MIT License.</p>
        <div class="flex flex-col items-center lg:items-end">
          <p>
            Made by
            <NuxtLink
              :to="authorPortfolio"
              class="link max-lg:hitslop max-lg:before:top-auto
                max-lg:before:bottom-0 max-lg:before:translate-y-0
                lg:pointer-coarse:inline-block lg:pointer-coarse:min-h-12
                lg:pointer-coarse:content-end"
              target="_blank"
            >
              Serhii Chernenko
            </NuxtLink>
          </p>
          <div
            class="flex items-center mt-1 pointer-coarse:mt-0
              pointer-coarse:-mb-2 lg:-me-1.75
              lg:pointer-coarse:-me-4.25"
            data-testid="landing-footer-author-socials"
          >
            <a
              v-for="social in authorSocials"
              :key="social.target"
              :href="social.href"
              target="_blank"
              rel="noopener noreferrer"
              class="btn btn-ghost btn-xs btn-circle pointer-coarse:size-12
                pointer-coarse:min-h-12"
              :aria-label="social.label"
              @click="track('footer_link_click', { target: social.target })"
            >
              <Icon
                :name="social.icon"
                size="14"
                aria-hidden="true"
              />
              <span class="sr-only">(opens in new tab)</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { isGuideOnlySubjectId } from '#shared/utils/key-guide-subjects'

interface FooterLink {
  to: string
  label: string
  hiddenLabel?: string
  providerId?: string
  target: string
  testId: string
}

interface FooterSection {
  id: 'guides' | 'keys'
  title: string
  isWide: boolean
  links: FooterLink[]
}

const year = useState('footer-year', () => new Date().getFullYear())
const { track } = useLandingAnalytics()

const socials = [
  {
    target: 'github',
    href: 'https://github.com/besidka/besidka',
    icon: 'streamline-logos:github-logo-2-solid',
    label: 'Besidka on GitHub',
  },
  {
    target: 'twitter',
    href: 'https://x.com/besidka_ai',
    icon: 'streamline-logos:twitter-logo-1-solid',
    label: 'Besidka on X (formerly Twitter)',
  },
  {
    target: 'linkedin',
    href: 'https://www.linkedin.com/company/besidka',
    icon: 'streamline-logos:linkedin-logo-block',
    label: 'Besidka on LinkedIn',
  },
]

const authorPortfolio = 'https://serhiichernenko.com'

const authorSocials = [
  {
    target: 'author-portfolio',
    href: authorPortfolio,
    icon: 'lucide:globe',
    label: 'Portfolio of Serhii Chernenko',
  },
  {
    target: 'author-github',
    href: 'https://github.com/serhii-chernenko',
    icon: 'streamline-logos:github-logo-2-solid',
    label: 'Serhii Chernenko on GitHub',
  },
  {
    target: 'author-linkedin',
    href: 'https://www.linkedin.com/in/serhiichernenko/',
    icon: 'streamline-logos:linkedin-logo-block',
    label: 'Serhii Chernenko on LinkedIn',
  },
  {
    target: 'author-twitter',
    href: 'https://x.com/serhiichernenko',
    icon: 'streamline-logos:twitter-logo-1-solid',
    label: 'Serhii Chernenko on X (formerly Twitter)',
  },
  {
    target: 'author-instagram',
    href: 'https://www.instagram.com/serhiichernenko.ua/',
    icon: 'streamline-logos:instagram-logo-2-solid',
    label: 'Serhii Chernenko on Instagram',
  },
  {
    target: 'author-youtube',
    href: 'https://www.youtube.com/@serhii.chernenko',
    icon: 'streamline-logos:youtube-clip-logo-solid',
    label: 'Serhii Chernenko on YouTube',
  },
]

const mainGuideLinks: FooterLink[] = [
  { to: '/help', label: 'Help', target: 'help', testId: 'help-link' },
  { to: '/byok', label: 'BYOK guide', target: 'byok', testId: 'byok-link' },
  {
    to: '/memory',
    label: 'Memory guide',
    target: 'memory',
    testId: 'memory-link',
  },
]

const { data: keyGuides } = await useAsyncData(
  'footer-key-guides',
  async () => {
    try {
      return await queryCollection('keyGuides')
        .select('path', 'shortTitle', 'provider')
        .order('shortTitle', 'ASC')
        .all()
    } catch {
      return []
    }
  },
  { default: () => [] },
)

const sections = computed<FooterSection[]>(() => {
  const guideLinks = [...mainGuideLinks]
  const keyLinks: FooterLink[] = []

  for (const keyGuide of keyGuides.value) {
    const slug = resolveGuideSlug(keyGuide.path)
    const link: FooterLink = {
      to: keyGuide.path,
      label: keyGuide.shortTitle,
      target: slug,
      testId: `guide-link-${slug}`,
    }

    if (isGuideOnlySubjectId(keyGuide.provider)) {
      guideLinks.push(link)
      continue
    }

    keyLinks.push({
      ...link,
      hiddenLabel: 'API key',
      providerId: keyGuide.provider,
    })
  }

  const result: FooterSection[] = [
    { id: 'guides', title: 'Guides', isWide: false, links: guideLinks },
  ]

  if (keyLinks.length) {
    result.push({
      id: 'keys',
      title: 'API keys',
      isWide: true,
      links: keyLinks,
    })
  }

  return result
})

function resolveGuideSlug(path: string): string {
  return path.split('/').filter(Boolean).pop() ?? ''
}

function openCookieSettings(event: MouseEvent): void {
  useCookieConsentUi().expand({
    userInitiated: true,
    trigger: event.currentTarget as HTMLElement,
  })
}
</script>
