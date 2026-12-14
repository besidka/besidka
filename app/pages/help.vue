<template>
  <article
    class="max-w-3xl mx-auto w-full px-3 sm:px-6 py-10 flex flex-col gap-8"
    data-testid="help-page"
    @click.capture="onAnchorClick"
  >
    <header class="flex flex-col gap-2">
      <h1 class="text-3xl sm:text-4xl font-black text-base-content">
        Help
      </h1>
      <p class="text-sm opacity-70">
        Short how-to guides for what Besidka can do.
      </p>
    </header>

    <nav
      aria-label="Help topics"
      class="rounded-box bg-base-200/60 border border-base-300 p-4
        flex flex-col gap-2"
      data-testid="help-contents"
    >
      <h2 class="text-xs font-black uppercase tracking-wide opacity-70">
        On this page
      </h2>
      <ul class="grid gap-1 sm:grid-cols-2 text-sm list-none p-0 m-0">
        <li
          v-for="section in sections"
          :key="section.id"
        >
          <a
            :href="`#${section.id}`"
            class="link link-hover inline-flex min-h-6 items-center"
          >
            {{ section.title }}
          </a>
        </li>
        <li v-if="canSendFeedback">
          <a
            href="#feedback"
            class="link link-hover inline-flex min-h-6 items-center"
          >
            Feedback
          </a>
        </li>
        <li>
          <a
            href="#more-help"
            class="link link-hover inline-flex min-h-6 items-center"
          >
            More help
          </a>
        </li>
      </ul>
    </nav>

    <section
      v-for="section in sections"
      :id="section.id"
      :key="section.id"
      :aria-labelledby="`${section.id}-title`"
      :data-testid="`help-section-${section.id}`"
      class="scroll-mt-24 flex flex-col gap-3"
    >
      <header class="flex flex-col gap-1">
        <h2
          :id="`${section.id}-title`"
          class="text-2xl font-black text-base-content"
        >
          {{ section.title }}
        </h2>
        <p class="text-sm opacity-70">
          {{ section.description }}
        </p>
      </header>
      <ContentRenderer
        :value="section.document"
        tag="div"
        class="prose prose-sm sm:prose-base max-w-none"
      />
      <p class="text-xs opacity-70">
        Updated
        <time :datetime="section.updatedAt">{{ section.updatedLabel }}</time>
      </p>
    </section>

    <section
      v-if="canSendFeedback"
      id="feedback"
      aria-labelledby="feedback-title"
      class="scroll-mt-24 flex flex-col gap-3"
      data-testid="help-feedback"
    >
      <header class="flex flex-col gap-1">
        <h2
          id="feedback-title"
          class="text-2xl font-black text-base-content"
        >
          Send feedback
        </h2>
        <p class="text-sm opacity-70">
          Tell me what works, what breaks and what you miss. Screenshots help.
        </p>
      </header>
      <div class="rounded-box bg-base-200/60 border border-base-300 p-4">
        <ClientOnly>
          <FeedbackForm
            variant="page"
            channel="help"
          />
          <template #fallback>
            <div class="skeleton skeleton--default h-64 w-full" />
          </template>
        </ClientOnly>
      </div>
    </section>

    <section
      id="more-help"
      class="scroll-mt-24 flex flex-col gap-3"
      data-testid="help-more"
    >
      <h2 class="text-2xl font-black text-base-content">
        More help
      </h2>
      <ul
        class="list-none p-0 m-0 flex flex-col gap-2"
        data-testid="help-more-links"
      >
        <li
          v-for="link in moreLinks"
          :key="link.to"
        >
          <NuxtLink
            :to="link.to"
            class="link link-hover font-bold"
          >
            {{ link.label }}
          </NuxtLink>
          <span class="block text-sm opacity-70">
            {{ link.description }}
          </span>
        </li>
      </ul>
      <template v-if="keyGuides.length">
        <h3 class="text-base font-black text-base-content">
          How to get an API key
        </h3>
        <ul
          class="list-none p-0 m-0 flex flex-col gap-1 text-sm"
          data-testid="help-key-guides"
        >
          <li
            v-for="keyGuide in keyGuides"
            :key="keyGuide.path"
          >
            <NuxtLink
              :to="keyGuide.path"
              class="link link-hover"
            >
              {{ keyGuide.title }}
            </NuxtLink>
          </li>
        </ul>
      </template>
    </section>
  </article>
</template>

<script setup lang="ts">
definePageMeta({
  layout: 'legal',
})

const { onAnchorClick } = useHashAnchorScroll()
const { loggedIn } = useAuth()
const feedbackFeature = useFeature('feedback')

const canSendFeedback = computed<boolean>(() => {
  return loggedIn.value && feedbackFeature.value.enabled
})

const { data: documents } = await useAsyncData('help-sections', () => {
  return queryCollection('help').order('order', 'ASC').all()
}, { default: () => [] })

const { data: keyGuides } = await useAsyncData('help-key-guides', async () => {
  try {
    return await queryCollection('keyGuides')
      .select('path', 'title')
      .order('path', 'ASC')
      .all()
  } catch {
    return []
  }
}, { default: () => [] })

const moreLinks = [
  {
    to: '/byok',
    label: 'BYOK guide',
    description: 'Get a key, add it and see what it costs.',
  },
  {
    to: '/memory',
    label: 'Memory guide',
    description: 'What Besidka remembers and how to change it.',
  },
  {
    to: '/privacy-policy',
    label: 'Privacy Policy',
    description: 'What Besidka stores, who receives it and your rights.',
  },
  {
    to: '/terms-of-use',
    label: 'Terms of Use',
    description: 'The rules for using Besidka.',
  },
  {
    to: '/cookie-policy',
    label: 'Cookie Policy',
    description: 'Which cookies Besidka sets and why.',
  },
]

function formatUpdatedAt(value: string): string {
  const parsed = new Date(value)

  if (Number.isNaN(parsed.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(parsed)
}

const sections = computed(() => {
  return documents.value.map((helpDocument) => {
    return {
      id: helpDocument.stem.split('/').pop() ?? helpDocument.stem,
      title: helpDocument.title,
      description: helpDocument.description,
      updatedAt: helpDocument.updatedAt,
      updatedLabel: formatUpdatedAt(helpDocument.updatedAt),
      document: helpDocument,
    }
  })
})

const description
  = 'Short how-to guides for Besidka: artifacts, documents, Run code, '
    + 'connectors, Google, skills, the chat context panel and Labs.'

useSeoMeta({
  title: 'Help',
  ogTitle: 'Help',
  description,
  ogDescription: description,
  robots: 'noindex, nofollow',
})
</script>
