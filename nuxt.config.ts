import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { defineNuxtModule } from '@nuxt/kit'
import tailwindcss from '@tailwindcss/vite'
import { providers, defaultModel } from './providers/index.ts'
import rehypeStripDirectiveProps from './shared/utils/mdc/rehype-strip-directive-props.ts'
import {
  agentDiscoveryRoutes,
  contentPathRedirects,
} from './config/agent-discovery-routes.ts'
import {
  MCP_DISABLED_TOOLKIT_ROUTES,
  MCP_SERVER_CARD_PATH,
  MCP_SERVER_DESCRIPTION,
  MCP_SERVER_ROUTE,
  MCP_SERVER_TITLE,
  MCP_SERVER_VERSION,
} from './config/mcp-server.ts'
import { assertSecureSiteUrl, resolveSiteUrl } from './config/site-url.ts'
import { buildStaticPageCacheRouteRules } from './config/static-page-cache.ts'
import {
  ACCOUNT_EMAIL_REGISTRY_PATH,
  createGitDependencies,
  LEGAL_NOTICES_REGISTRY_PATH,
  resolveLegalUpdatedAt,
} from './config/legal-updated-at.ts'

const siteUrl = resolveSiteUrl(process.env)

const repositoryRoot = fileURLToPath(new URL('./', import.meta.url))

const legalGitDependencies = createGitDependencies(repositoryRoot)

const contentSignal = 'search=yes, ai-input=yes, ai-train=no'

/**
 * Dependencies Vite finds only when a page first imports them. In `nuxt dev`
 * each discovery re-bundles and full-reloads every open page, which makes a
 * cold e2e run lose a mocked reply or the composer. Listed here so they are
 * bundled at startup; dev only, the production build ignores it. See
 * docs/ci-e2e-webserver-exit.md, "Vite dependency discovery".
 */
const devPrebundledDependencies = [
  '@better-auth/oauth-provider/client',
  '@better-auth/passkey/client',
  'zod',
  'zod/v4',
  'fflate',
  'pele/lazy',
  'web-haptics/vue',
  'remark-breaks',
  'turndown',
  '@joplin/turndown-plugin-gfm',
  'xlsx',
  '@besidka/doc-renderer > docx',
  '@besidka/doc-renderer > pdf-lib',
  '@besidka/doc-renderer > @pdf-lib/fontkit',
  '@besidka/doc-renderer > pptxgenjs',
  '@besidka/doc-renderer > write-excel-file/universal',
  '@videojs/html/i18n',
  '@videojs/html/icons',
  '@videojs/html/ui/airplay-button',
  '@videojs/html/ui/captions-button',
  '@videojs/html/ui/captions-radio-group',
  '@videojs/html/ui/container',
  '@videojs/html/ui/controls-content',
  '@videojs/html/ui/controls-group',
  '@videojs/html/ui/controls',
  '@videojs/html/ui/fullscreen-button',
  '@videojs/html/ui/gesture',
  '@videojs/html/ui/hotkey',
  '@videojs/html/ui/menu-content',
  '@videojs/html/ui/menu-item-indicator',
  '@videojs/html/ui/menu-item',
  '@videojs/html/ui/menu-radio-group',
  '@videojs/html/ui/menu-radio-item',
  '@videojs/html/ui/menu',
  '@videojs/html/ui/mute-button',
  '@videojs/html/ui/pip-button',
  '@videojs/html/ui/play-button',
  '@videojs/html/ui/slider-buffer',
  '@videojs/html/ui/slider-fill',
  '@videojs/html/ui/slider-preview',
  '@videojs/html/ui/slider-thumb',
  '@videojs/html/ui/slider-thumbnail',
  '@videojs/html/ui/slider-track',
  '@videojs/html/ui/slider-value',
  '@videojs/html/ui/time-slider-chapter-title',
  '@videojs/html/ui/time-slider-chapters',
  '@videojs/html/ui/time-slider',
  '@videojs/html/ui/time',
  '@videojs/html/ui/tooltip-group',
  '@videojs/html/ui/tooltip-label',
  '@videojs/html/ui/tooltip',
  '@videojs/html/ui/volume-slider',
  '@videojs/html/video/player',
]

const keyGuidesLlmsSection = {
  title: 'API key guides',
  description: 'Step-by-step guides for getting an API key from each provider.',
  contentCollection: 'keyGuides',
}

const stripDirectivePropsPlugin = {
  src: '~~/shared/utils/mdc/rehype-strip-directive-props',
  instance: rehypeStripDirectiveProps,
}

// nuxt-email-renderer only inlines `vue-i18n` into the Nitro bundle when it
// detects the literal string '@nuxtjs/i18n' in `nuxt.options.modules` (see
// its `hasI18n` check). `@nuxtjs/i18n` is active here, but only as a
// `moduleDependency` of `@besidka/nuxt-cookie-consent`, never as a literal
// entry in this file's `modules` array, so that check misses it and
// nuxt-email-renderer instead marks `vue-i18n` as a Rollup `external`. On
// Cloudflare Workers there is no runtime package resolution, so the bare
// `await import('vue-i18n')` inside its email-rendering path throws on every
// send. This module runs after `nuxt-email-renderer` (module setup order
// follows the `modules` array) and corrects that decision.
//
// This only fixes Nitro's build-time externalization decision for the
// `vue-i18n` import itself. It does NOT fix nuxt-email-renderer's separate
// locale-message-loading hook, which is gated by the same `hasI18n` check
// and is therefore also inert here. Today that's harmless because neither
// `ActionEmail.vue` nor `NoticeEmail.vue` calls `useI18n()`/`$t()`. If a
// future email template adds real i18n calls, it will render with empty
// message catalogs rather than throw — a latent gap, not a bug today.
const forceInlineVueI18nForEmailRenderer = defineNuxtModule({
  meta: { name: 'force-inline-vue-i18n-for-email-renderer' },
  setup(_options, nuxt) {
    nuxt.hook('nitro:config', (nitroConfig) => {
      if (Array.isArray(nitroConfig.rollupConfig?.external)) {
        nitroConfig.rollupConfig.external = nitroConfig.rollupConfig.external
          .filter(external => external !== 'vue-i18n')
      }

      nitroConfig.externals ||= {}

      const inline = Array.isArray(nitroConfig.externals.inline)
        ? nitroConfig.externals.inline
        : []

      if (!inline.includes('vue-i18n')) {
        inline.push('vue-i18n')
      }

      nitroConfig.externals.inline = inline
    })
  },
})

// The toolkit's stateless node transport serves every MCP version it knows,
// also on Workers, and ours adds specification 2026-07-28 beside it. See
// docs/mcp-server.md, "Transport".
const composeMcpTransport = defineNuxtModule({
  meta: { name: 'compose-mcp-transport' },
  setup(_options, nuxt) {
    const toolkitServerPath = fileURLToPath(
      new URL(
        'runtime/server/mcp',
        import.meta.resolve('@nuxtjs/mcp-toolkit'),
      ),
    )

    nuxt.options.nitro.virtual ||= {}
    nuxt.options.nitro.virtual['#nuxt-mcp-toolkit/transport.mjs'] = () => {
      return `
import { readBody } from 'h3'
import { useNitroApp } from 'nitropack/runtime'
import config from '#nuxt-mcp-toolkit/config.mjs'
import legacy from '${toolkitServerPath}/providers/node.js'
import { validateOrigin } from '${toolkitServerPath}/providers/security.js'
import { toWebRequest } from '${toolkitServerPath}/compat.js'
import { normalizeToolResult } from '${toolkitServerPath}/definitions/results.js'
import { normalizeErrorToResult } from '${toolkitServerPath}/definitions/tools.js'
import { createMcpTransport } from '~~/server/utils/mcp/transport'

export default createMcpTransport({
  legacy,
  validateOrigin,
  security: config.security ?? {},
  toWebRequest,
  readBody,
  normalizeToolResult,
  normalizeErrorToResult,
  reportToolCall: (call) => {
    return useNitroApp().hooks.callHook('mcp:tool:called', call)
  },
})
`
    }
  },
})

const removeMcpToolkitOAuthStubs = defineNuxtModule({
  meta: { name: 'remove-mcp-toolkit-oauth-stubs' },
  setup(_options, nuxt) {
    nuxt.hook('nitro:config', (nitroConfig) => {
      nitroConfig.handlers = (nitroConfig.handlers || []).filter((handler) => {
        return !handler?.handler?.includes('mcp/oauth-metadata')
      })
    })
  },
})

// Modules register their routes with `addServerHandler()`, which Nitro imports
// statically by default, so each route and everything it imports ran in the
// Worker's global scope at startup (BES-633). Middleware is left eager; a
// lazy route loads on its first request. See
// docs/worker-startup.md, section 7.
const lazyLoadModuleServerHandlers = defineNuxtModule({
  meta: { name: 'lazy-load-module-server-handlers' },
  setup(_options, nuxt) {
    nuxt.hook('nitro:build:before', (nitro) => {
      for (const handler of nitro.options.handlers) {
        if (handler.middleware || handler.lazy) {
          continue
        }

        handler.lazy = true
      }
    })
  },
})

const guardMdcSlotTransformForVapor = defineNuxtModule({
  meta: { name: 'guard-mdc-slot-transform-for-vapor' },
  setup(_options, nuxt) {
    nuxt.hook('vite:extendConfig', (viteConfig) => {
      const compilerOptions = viteConfig.vue?.template?.compilerOptions

      if (!compilerOptions?.nodeTransforms) {
        return
      }

      compilerOptions.nodeTransforms = compilerOptions.nodeTransforms.map(
        (nodeTransform) => {
          if (nodeTransform.name !== 'viteMDCSlot') {
            return nodeTransform
          }

          return function viteMDCSlot(node, context) {
            if (!context.nodeTransforms) {
              return
            }

            return nodeTransform(node, context)
          }
        },
      )
    })
  },
})

const UNTYPED_CONTENT_PICK_EXPORT
  = 'const pickExport = (mod, exportName, componentName, path) => {'
const TYPED_CONTENT_PICK_EXPORT = 'const pickExport = ('
  + 'mod: Record<string, unknown> | undefined, exportName: string, '
  + 'componentName: string, path: string) => {'

const typeNuxtContentComponentsTemplate = defineNuxtModule({
  meta: { name: 'type-nuxt-content-components-template' },
  setup(_options, nuxt) {
    nuxt.hook('modules:done', () => {
      const template = nuxt.options.build.templates.find((entry) => {
        return entry.filename === 'content/components.ts'
      })

      if (!template?.getContents) {
        return
      }

      const getContents = template.getContents

      template.getContents = async (data) => {
        const contents = await getContents(data)

        return contents.replace(
          UNTYPED_CONTENT_PICK_EXPORT,
          TYPED_CONTENT_PICK_EXPORT,
        )
      }
    })
  },
})

const externalizeComponentsImportInDependencyScan = {
  name: 'externalize-components-import-in-dependency-scan',
  resolveId(id: string) {
    if (id !== '#components') {
      return
    }

    return { id, external: true }
  },
}

// Stable per-build identifier, shared by Nuxt's app manifest
// (runtimeConfig.app.buildId) and the '/' SWR cache key. In CI this is the
// commit SHA; locally it is a fresh UUID per build. Binding the cache key to
// it guarantees every deploy misses the cached home-page render and re-renders
// with the live buildId. Otherwise a stale cross-deploy render inlines a
// buildId whose /_nuxt/builds/meta/<id>.json no longer exists, which 404s and
// breaks Nuxt Studio's editor (its activation awaits getAppManifest() before
// mounting the "Edit this page" UI).
const buildId = process.env.NUXT_BUILD_ID
  || process.env.GITHUB_SHA
  || randomUUID()

const iconCollections = ['lucide', 'simple-icons', 'bxl', 'streamline-logos']

const videoJsElements = new Set([
  'video-player',
  'media-container',
  'media-controls',
  'media-controls-content',
  'media-controls-group',
  'media-tooltip-group',
  'media-tooltip',
  'media-tooltip-label',
  'media-play-button',
  'media-mute-button',
  'media-volume-slider',
  'media-time',
  'media-time-slider',
  'media-time-slider-chapters',
  'media-time-slider-chapter-title',
  'media-slider-track',
  'media-slider-buffer',
  'media-slider-fill',
  'media-slider-thumb',
  'media-slider-preview',
  'media-slider-thumbnail',
  'media-slider-value',
  'media-captions-button',
  'media-captions-radio-group',
  'media-menu',
  'media-menu-content',
  'media-menu-item',
  'media-menu-radio-group',
  'media-menu-radio-item',
  'media-menu-item-indicator',
  'media-pip-button',
  'media-airplay-button',
  'media-fullscreen-button',
  'media-hotkey',
  'media-gesture',
  'media-icon',
])

const modules = [
  '@nuxt/content',
  typeNuxtContentComponentsTemplate,
  '@nuxt/fonts',
  'nuxt-studio',
  '@nuxt/eslint',
  '@nuxt/icon',
  '@nuxt/image',
  '@nuxt/scripts',
  '@nuxtjs/color-mode',
  '@nuxtjs/device',
  '@nuxtjs/mdc',
  guardMdcSlotTransformForVapor,
  '@nuxtjs/mcp-toolkit',
  composeMcpTransport,
  removeMcpToolkitOAuthStubs,
  lazyLoadModuleServerHandlers,
  '@nuxtjs/robots',
  '@nuxtjs/sitemap',
  'nuxt-llms',
  'nuxt-agent-discovery',
  'nuxt-svgo',
  '@vueuse/nuxt',
  '@vite-pwa/nuxt',
  'evlog/nuxt',
  '@besidka/nuxt-cookie-consent',
  'nuxt-email-renderer',
  forceInlineVueI18nForEmailRenderer,
]

const frameProtectionHeaders = {
  'Content-Security-Policy': 'frame-ancestors \'none\'',
  'X-Frame-Options': 'DENY',
}

function createArtifactShareRouteRule() {
  return {
    cache: false as const,
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Security-Policy': 'frame-ancestors \'none\'',
      'Referrer-Policy': 'no-referrer',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  }
}

export default defineNuxtConfig({
  compatibilityDate: '2026-01-28',
  buildId,
  devtools: { enabled: true },
  features: {
    // devLogs: true,
  },
  routeRules: {
    /**
     * Sign-in pages carry one-time values in the query. The browser would
     * repeat it in the `Referer` of every same-origin request.
     */
    '/**': { headers: { 'Referrer-Policy': 'strict-origin' } },
    '/privacy': { redirect: { to: '/privacy-policy', statusCode: 301 } },
    '/terms': { redirect: { to: '/terms-of-use', statusCode: 301 } },
    '/organizations': {
      redirect: { to: '/profile/organizations', statusCode: 302 },
    },
    ...contentPathRedirects,
    ...Object.fromEntries(
      MCP_DISABLED_TOOLKIT_ROUTES.map((route) => {
        return [route, { redirect: { to: '/', statusCode: 404 } }]
      }),
    ),
    '/oauth/**': {
      headers: {
        'Cache-Control': 'private, no-store',
        'Content-Security-Policy': 'frame-ancestors \'none\'',
        'X-Frame-Options': 'DENY',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    },
    ...Object.fromEntries(
      ['/signin', '/signup', '/2fa', '/organizations/**'].map((route) => {
        return [route, { headers: frameProtectionHeaders }]
      }),
    ),
    ...Object.fromEntries(
      ['/artifacts', '/artifacts/**'].map((route) => {
        return [route, createArtifactShareRouteRule()]
      }),
    ),
  },
  nitro: {
    preset: 'cloudflare_module',
    moduleSideEffects: [
      'reflect-metadata/',
    ],
    cloudflare: {
      deployConfig: false,
    },
    storage: {
      cache: {
        driver: 'cloudflare-kv-binding',
        binding: 'KV',
      },
    },
    devStorage: {
      cache: {
        driver: 'fs',
        base: '.nitro/cache',
      },
    },
  },
  $development: {
    routeRules: {
      '/.well-known/appspecific/**': {
        headers: { 'cache-control': 'max-age=31536000' },
        redirect: { to: '/', statusCode: 404 },
      },
      '/__webpack_hmr/**': {
        headers: { 'cache-control': 'max-age=31536000' },
        redirect: { to: '/', statusCode: 404 },
      },
    },
    runtimeConfig: {
      drizzleDebug: false,
    },
    pwa: {
      devOptions: {
        enabled: false,
        suppressWarnings: true,
        navigateFallback: '/',
        type: 'module',
      },
    },
    studio: {
      /**
       * Uncomment to debug Nuxt Studio GitHub OAuth
       * Make sure you setup ENV vars in .dev.vars(.production|.preview)
       * and GitHub OAuth app with correct callback URL
       * @docs https://nuxt.studio/setup#dev-mode
       * @docs https://nuxt.studio/auth-providers#github
       */
      // dev: false,
    },
  },
  $production: {
    routeRules: {
      ...buildStaticPageCacheRouteRules(buildId),
    },
  },
  runtimeConfig: {
    encryptionHashids: '',
    encryptionKey: '',
    emailNoopEnabled: false,
    emailSenderNoreply: '',
    emailSenderPersonalized: '',
    betterAuthSecret: '',
    authAdditionalAllowedHosts: '',
    googleClientId: '',
    googleClientSecret: '',
    googleDriveClientId: '',
    googleDriveClientSecret: '',
    githubClientId: '',
    githubClientSecret: '',
    turnstileSecretKey: '',
    turnstileEnforced: false,
    authSmokeEmail: '',
    authSmokeToken: '',
    filesHardMaxStorageBytes: 1 * 1024 * 1024 * 1024, // 1GB
    filesGlobalTransformLimitMonthly: 1000,
    enableAssistantFilePersistence: false,
    filesRetentionCleanupEnabled: false,
    filesRetentionCleanupBatchSize: 100,
    filesRetentionCleanupMaxRuntimeMs: 20000,
    filesMaintenanceToken: '',
    mailAlertSecret: '',
    researchSweepEnabled: false,
    researchSweepBatchSize: 20,
    researchSweepMaxRuntimeMs: 20000,
    memoryExtractionSweepEnabled: false,
    memoryExtractionSweepBatchSize: 20,
    memoryExtractionSweepMaxRuntimeMs: 120000,
    memoryBackfillSweepEnabled: false,
    memoryBackfillSweepMaxRuntimeMs: 45000,
    legalNoticeSweepEnabled: false,
    legalNoticeSweepBatchSize: 25,
    legalNoticeSweepMaxRuntimeMs: 60000,
    legalNoticeDailyCap: 300,
    researchMockEnabled: false,
    adminEmails: '',
    featuresDisabled: '',
    featuresHostMode: 'byok',
    featuresRolloutEnabled: '',
    messageSearchSweepEnabled: false,
    messageSearchSweepBatchSize: 200,
    messageSearchSweepMaxRuntimeMs: 20000,
    knowledgeSweepEnabled: false,
    knowledgeSweepBatchSize: 1000,
    knowledgeSweepMaxRuntimeMs: 20000,
    axiomDataset: '',
    axiomToken: '',
    axiomAuditDataset: '',
    axiomAuditToken: '',
    axiomConsentDataset: '',
    axiomConsentToken: '',
    vapidPrivateKey: '',
    vapidSubject: '',
    // Public by design (served at /indexnow-key.txt); see docs/seo.md.
    indexnowKey: '',
    openaiAppsChallenge: '',
    public: {
      baseUrl: '',
      privacyEmail: '',
      supportEmail: '',
      authorGithubProfile: '',
      artifactsOrigin: process.env.NUXT_PUBLIC_ARTIFACTS_ORIGIN
        || 'https://besidka-artifacts.chernenko.workers.dev',
      defaultModel,
      providers,
      redirectUserTo: '/chats/new',
      redirectGuestTo: '/signin',
      allowedFileFormats: [
        'image/png',
        'image/jpeg',
        'image/webp',
        'application/pdf',
        'text/plain',
        'text/markdown',
        'text/csv',
        'text/tab-separated-values',
      ],
      maxFilesPerMessage: 10,
      maxMessageFilesBytes: 1000 * 1024 * 1024, // 1GB
      vapidPublicKey: '',
      turnstileSiteKey: '',
      googlePickerApiKey: '',
      googleCloudProjectNumber: '',
      googlePickerMode: 'auto',
      cloudflareWebAnalyticsToken: '',
      webmcpOriginTrialToken: '',
      e2eTestHooksEnabled: false,
      googleSearchCostPerThousandQueriesUsd: '',
      googleSearchCostPerThousandGroundedPromptsUsd: '',
      anthropicWebSearchCostPerThousandSearchesUsd: '',
      openaiWebSearchCostPerThousandCallsUsd: '',
      braveSearchCostPerThousandRequestsUsd: '',
      exaLiteSearchCostPerThousandRequestsUsd: '',
      exaSearchCostPerThousandRequestsUsd: '',
      exaDeepSearchCostPerThousandRequestsUsd: '',
      exaContentsCostPerThousandPagesUsd: '',
      deepseekSearchCostPerThousandRequestsUsd: '',
      xaiWebSearchCostPerThousandCallsUsd: '',
      moonshotSearchCostPerThousandRequestsUsd: '',
      qwenWebSearchCostPerThousandCallsUsd: '',
      openaiCodeInterpreterCostPerSessionUsd: '',
      anthropicCodeExecutionCostPerHourUsd: '',
      anthropicCodeExecutionFreeHoursPerMonth: '',
    },
  },
  site: {
    // Canonical host is the apex: a Cloudflare redirect rule sends
    // www.besidka.com to the apex (besidka.com), so robots/sitemap/canonical
    // URLs must use the apex to match the post-redirect host. Override at
    // runtime with NUXT_PUBLIC_BASE_URL (set it to https://besidka.com in
    // prod).
    url: siteUrl,
    name: 'Besidka',
  },
  // /signin, /signup and /reset-password are crawler-reachable and rely on a
  // useSeoMeta `noindex` instead — a Disallow-ed URL is never fetched, so its
  // noindex is never read. /new-password and /2fa stay disallowed: nothing
  // crawlable links to either — /2fa is only reached via a client-side
  // redirect after a password sign-in that requires a second factor. See
  // docs/seo.md.
  robots: {
    // The sitemap module adds /sitemap.xml to this list by itself.
    sitemap: ['/sitemap-shared.xml'],
    groups: [
      {
        userAgent: ['*'],
        contentSignal,
      },
    ],
    disallow: [
      '/api/',
      '/chats/',
      '/files/',
      '/profile/',
      '/admin',
      '/new-password',
      '/2fa',
      '/oauth/',
      '/organizations/',
      '/_studio',
      '/__nuxt_studio',
      '/__nuxt_content/',
      '/mcp',
    ],
  },
  llms: {
    domain: siteUrl,
    title: 'Besidka',
    description: 'Open-source bring-your-own-key AI chat app that runs on Cloudflare Workers. Users bring their own API keys for AI providers such as Anthropic, OpenAI and Google, and pay the providers directly.',
    prerender: false,
    notes: [
      'This llms.txt covers only the Besidka app and landing site.',
      'Product documentation and a blog are planned as separate apps at /docs and /blog, each with its own llms.txt. They are not published yet.',
      'Besidka has no public application API: application endpoints require a signed-in session. The MCP server at /mcp has public read-only tools, and per-user tools behind OAuth.',
      'Content signals in robots.txt allow search and AI input and disallow AI training.',
    ],
    sections: [
      {
        title: 'Overview',
        links: [
          {
            title: 'Besidka',
            description: 'What Besidka is, its features and answers to common questions.',
            href: `${siteUrl}/`,
          },
        ],
      },
      {
        title: 'Guides',
        links: [
          {
            title: 'BYOK: use GPT, Claude and Gemini with your own API key',
            description: 'How bring-your-own-key works, what it costs and how keys are stored.',
            href: `${siteUrl}/byok`,
          },
          {
            title: 'How memory works in Besidka',
            description: 'What Besidka remembers, and how to see, edit and delete it.',
            href: `${siteUrl}/memory`,
          },
        ],
      },
      keyGuidesLlmsSection,
      {
        title: 'Legal',
        links: [
          {
            title: 'Privacy Policy',
            href: `${siteUrl}/privacy-policy`,
          },
          {
            title: 'Terms of Use',
            href: `${siteUrl}/terms-of-use`,
          },
          {
            title: 'Cookie Policy',
            href: `${siteUrl}/cookie-policy`,
          },
        ],
      },
      {
        title: 'Agent resources',
        links: [
          {
            title: 'Agent skills index',
            description: 'Agent Skills Discovery index of the skills published by this site.',
            href: `${siteUrl}/.well-known/agent-skills/index.json`,
          },
          {
            title: 'AI catalog',
            description: 'ARD catalog of the AI resources published by this site.',
            href: `${siteUrl}/.well-known/ai-catalog.json`,
          },
          {
            title: 'MCP server card',
            description: 'Server card of the MCP server at /mcp: public read-only tools and OAuth-protected per-user tools.',
            href: `${siteUrl}${MCP_SERVER_CARD_PATH}`,
          },
        ],
      },
    ],
  },
  agentDiscovery: {
    siteUrl,
    siteName: 'Besidka',
    routes: agentDiscoveryRoutes,
    excludePrefixes: {
      extend: ['/chats', '/profile', '/admin', '/files', '/shared'],
    },
    discovery: {
      link: true,
      apiCatalog: true,
      sitemapXml: true,
      links: [
        {
          href: '/.well-known/ai-catalog.json',
          rel: 'describedby',
          type: 'application/ai-catalog+json',
          title: 'AI catalog: AI resources published by this site',
        },
        {
          href: MCP_SERVER_CARD_PATH,
          rel: 'service-desc',
          type: 'application/json',
          anchor: MCP_SERVER_ROUTE,
          header: false,
        },
        {
          href: '/llms.txt',
          rel: 'service-doc',
          type: 'text/plain',
          anchor: MCP_SERVER_ROUTE,
          header: false,
        },
        {
          href: '/.well-known/agent-skills/index.json',
          rel: 'index',
          type: 'application/json',
          title: 'Agent skills index in the Agent Skills Discovery format',
        },
      ],
    },
    robots: {
      aiPolicy: false,
      contentSignal,
    },
    sitemap: {
      markdown: false,
    },
    skills: {
      dir: 'skills',
    },
  },
  sitemap: {
    exclude: [
      '/api/**',
      '/chats/**',
      '/files/**',
      '/profile/**',
      '/admin',
      '/admin/**',
      '/signin',
      '/signup',
      '/new-password',
      '/reset-password',
      '/2fa',
      '/help',
      '/oauth/**',
      '/organizations/**',
      '/artifacts',
      '/artifacts/**',
      '/_studio',
      '/__nuxt_studio',
      '/__nuxt_content/**',
    ],
  },
  colorMode: {
    dataValue: 'theme',
    persistOnLoad: false,
  },
  modules,
  evlog: {
    redact: true,
    exclude: ['/api/v1/push/presence'],
    sampling: {
      keep: [
        { status: 400 },
        { duration: 1000 },
      ],
    },
    transport: {
      enabled: true,
      endpoint: '/api/_evlog/ingest',
    },
  },
  mcp: {
    name: MCP_SERVER_TITLE,
    version: MCP_SERVER_VERSION,
    description: MCP_SERVER_DESCRIPTION,
    route: MCP_SERVER_ROUTE,
    browserRedirect: '/',
    logging: false,
  },
  nuxtEmailRenderer: {
    emailsDir: 'app/emails',
    codeHighlighting: false,
  },
  eslint: {
    checker: process.env.CI !== 'true'
      ? {
        eslintPath: 'eslint',
      }
      : false,
  },
  svgo: {
    autoImportPath: '~/assets/icons',
    defaultImport: 'component',
    svgoConfig: {
      multipass: true,
      plugins: [
        'removeDimensions',
        {
          name: 'preset-default',
          params: {
            overrides: {
              cleanupIds: false,
              inlineStyles: {
                onlyMatchedOnce: false,
              },
              removeDoctype: false,
              removeUnknownsAndDefaults: {
                keepDataAttrs: true,
                keepAriaAttrs: true,
                keepRoleAttr: true,
                unknownAttrs: false,
                defaultAttrs: false,
              },
            },
          },
        },
      ],
    },
  },
  fonts: {
    defaults: {
      weights: [400, 700, 900],
      styles: ['normal'],
      subsets: [
        'cyrillic-ext',
        'cyrillic',
        'latin-ext',
        'latin',
      ],
    },
    provider: 'npm',
  },
  icon: {
    collections: iconCollections,
    fallbackToApi: false,
    customCollections: [
      {
        prefix: 'google-brand',
        dir: './app/assets/google-brand',
      },
    ],
    serverBundle: {
      remote: 'jsdelivr',
      collections: iconCollections,
    },
    clientBundle: {
      includeCustomCollections: true,
      icons: [
        // Model picker (BES-613): row, rail and filter icons, so its first
        // open does not wait on /api/_nuxt_icon after the list renders.
        'lucide:brain',
        'lucide:chevron-right',
        'lucide:eye',
        'lucide:globe',
        'lucide:image-plus',
        'lucide:list-filter',
        'lucide:star',
        'lucide:telescope',
        'lucide:wrench',
        'lucide:chevron-down',
        'lucide:circle-alert',
        'lucide:circle-check',
        'lucide:circle-question-mark',
        'lucide:cloud-upload',
        'lucide:copy',
        'lucide:git-branch-plus',
        'lucide:id-card',
        'lucide:info',
        'lucide:key-round',
        'lucide:plug',
        'lucide:table-2',
        'lucide:trash',
        'lucide:triangle-alert',
        'lucide:unplug',
        'thesvg:zhipu',
        // Provider logos of the landing footer (BES-735). Logos that only the
        // model picker shows stay remote.
        'bxl:grok',
        'simple-icons:anthropic',
        'simple-icons:brave',
        'simple-icons:cloudflare',
        'simple-icons:deepseek',
        'simple-icons:googlegemini',
        'simple-icons:moonshotai',
        'simple-icons:openai',
        'simple-icons:openrouter',
        'simple-icons:qwen',
        'simple-icons:vercel',
        'logos:google-icon',
        'streamline-logos:github-logo-2-solid',
        'streamline-logos:instagram-logo-2-solid',
        'streamline-logos:linkedin-logo-block',
        'streamline-logos:twitter-logo-1-solid',
        'streamline-logos:youtube-clip-logo-solid',
      ],
    },
  },
  future: {
    compatibilityVersion: 5,
  },
  vue: {
    vapor: true,
    compilerOptions: {
      isCustomElement: (tag) => {
        return videoJsElements.has(tag)
      },
    },
  },
  typescript: {
    typeCheck: process.env.CI !== 'true',
  },
  vite: {
    build: {
      // Vite 8's new cssMinify default ('lightningcss') breaks this app's
      // light theme in production builds via a DaisyUI/Lightning CSS
      // selector-specificity interaction. See docs/vite-css-minify.md
      // before changing or reverting this.
      cssMinify: 'esbuild',
    },
    worker: {
      format: 'es',
    },
    optimizeDeps: {
      include: [
        'better-auth/vue',
        'better-auth/client/plugins',
        'ai',
        '@ai-sdk/vue',
        'ulid',
        '@shikijs/stream',
        'shiki/core',
        'shiki/engine/javascript',
        '@panzoom/panzoom',
        'dompurify',
        'shiki/langs',
        'shiki/themes/github-dark-high-contrast.mjs',
        'shiki/themes/github-light-high-contrast.mjs',
        ...devPrebundledDependencies,
      ],
      // mediabunny spawns a Web Worker for UrlSource range reads; Vite's dep
      // pre-bundler breaks the worker's `new URL(..., import.meta.url)`
      // resolution, so it must be served unbundled.
      exclude: ['mediabunny'],
      rolldownOptions: {
        plugins: [externalizeComponentsImportInDependencyScan],
      },
    },
    plugins: [
      tailwindcss(),
    ],
  },
  css: ['~/assets/css/main.css'],
  app: {
    head: {
      htmlAttrs: {
        lang: 'en',
      },
      meta: [
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no',
        },
        {
          name: 'description',
          content: 'Open-source AI chat application. Bring your API key and start chatting with available LLMs!',
        },
        {
          name: 'apple-mobile-web-app-title',
          content: 'Besidka',
        },
      ],
      link: [
        { rel: 'shortcut icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'icon', type: 'image/png', href: '/favicon-96x96.png', sizes: '96x96' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
      ],
    },
  },
  experimental: {
    componentIslands: true,
    asyncContext: true,
    early404: true,
    stripNeverHydratedData: true,
    strictRouteTypes: true,
    extractAsyncDataHandlers: true,
    typescriptPlugin: true,
    // https://github.com/nuxt/nuxt/issues/34142#issuecomment-3791192527
    nitroAutoImports: true,
    prefetchPreloadTags: true,
    entryImportMap: false,
  },
  hooks: {
    'ready': (nuxt) => {
      if (nuxt.options.dev || nuxt.options.test || nuxt.options._prepare) {
        return
      }

      assertSecureSiteUrl(siteUrl)
    },
    // App-level cookie texts must merge through the same lazy locale-file
    // pipeline as the module's own messages — config-file messages get
    // replaced when registered locale files load.
    'i18n:registerModule': (register) => {
      register({
        langDir: fileURLToPath(new URL('./i18n/locales', import.meta.url)),
        locales: [
          { code: 'en', file: 'cookie-consent.en.ts' },
          { code: 'uk', file: 'cookie-consent.uk.ts' },
        ],
      })
    },
    'content:file:afterParse': ({ file, content, collection }) => {
      if (collection.name !== 'legal') {
        return
      }

      const updatedAt = resolveLegalUpdatedAt(
        {
          frontmatterValue: content.updatedAt,
          filePath: file.path,
          body: file.body,
          registryPath: ACCOUNT_EMAIL_REGISTRY_PATH,
          noticesRegistryPath: LEGAL_NOTICES_REGISTRY_PATH,
        },
        legalGitDependencies,
      )

      if (updatedAt) {
        content.updatedAt = updatedAt
      }
    },
    // Wraps the Workers entry so a failed static asset is never cached
    // (BES-624, see server/utils/http/asset-error-cache-control.ts).
    'nitro:init': (nitro) => {
      if (nitro.options.dev) {
        return
      }

      const isCloudflareModulePreset = /^cloudflare[-_]module$/
        .test(String(nitro.options.preset))

      if (
        !/[/\\]cloudflare-module(?:\.mjs)?$/.test(nitro.options.entry)
      ) {
        if (isCloudflareModulePreset) {
          throw new Error(
            'BES-624: the Cloudflare module preset entry moved, so missing'
            + ' build assets would be cached for a year again. Update the'
            + ` entry match in nuxt.config.ts (entry: ${nitro.options.entry}).`,
          )
        }

        return
      }

      nitro.options.alias['#nitro-preset-entry'] = nitro.options.entry
      nitro.options.entry = fileURLToPath(
        new URL('./server/entry/cloudflare-module.ts', import.meta.url),
      )
    },
    'nitro:build:before': (nitro) => {
      nitro.hooks.hook('prerender:routes', (routes) => {
        routes.clear()
      })
    },
    // @nuxt/content marks /__nuxt_content/**/sql_dump.txt routes as
    // prerender:true so the SQL dumps are embedded in the static output.
    // The Cloudflare Workers preset (cloudflare_module) cannot prerender
    // server-side routes that import cloudflare: bindings. Remove those
    // prerender rules after all modules have set them so the build succeeds.
    'nitro:config': (nitroConfig) => {
      if (!nitroConfig.routeRules) {
        return
      }

      for (const route of Object.keys(nitroConfig.routeRules)) {
        if (
          route.startsWith('/__nuxt_content/')
          || route === '/__preview.json'
        ) {
          nitroConfig.routeRules[route] = {
            ...nitroConfig.routeRules[route],
            prerender: false,
          }
        }
      }
    },
  },
  cookieConsent: {
    revision: 2,
    categories: [
      {
        id: 'necessary',
        required: true,
        entries: [
          {
            id: 'consent',
            name: 'cookies_consent',
            type: 'cookie',
          },
          {
            id: 'session-token',
            name: 'better-auth.session_token',
            type: 'cookie',
          },
          {
            id: 'session-data',
            name: 'better-auth.session_data',
            type: 'cookie',
          },
          {
            id: 'dont-remember',
            name: 'better-auth.dont_remember',
            type: 'cookie',
          },
          {
            id: 'oauth-state',
            name: 'better-auth.state',
            type: 'cookie',
          },
          {
            id: 'two-factor',
            name: 'better-auth.two_factor',
            type: 'cookie',
          },
          {
            id: 'trust-device',
            name: 'better-auth.trust_device',
            type: 'cookie',
          },
          {
            id: 'passkey-challenge',
            name: 'better-auth.better-auth-passkey',
            type: 'cookie',
          },
          {
            id: 'studio-session-check',
            name: 'studio-session-check',
            type: 'cookie',
          },
          {
            id: 'chat-input-backup',
            name: 'chat_input_backup',
            type: 'localStorage',
          },
          {
            id: 'push-endpoint',
            name: 'besidka:push-endpoint',
            type: 'localStorage',
          },
          {
            id: 'knowledge-folders',
            name: 'knowledge-folders:*',
            type: 'localStorage',
          },
          {
            id: 'pwa-refresher-dismissed',
            name: 'pwa:refresher-dismissed-until',
            type: 'sessionStorage',
          },
          {
            id: 'pwa-auto-refresh-applied',
            name: 'pwa:auto-refresh-applied-until',
            type: 'sessionStorage',
          },
        ],
      },
      {
        id: 'preferences',
        entries: [
          {
            id: 'last-login-method',
            // Real Better Auth cookie name (hyphenated prefix,
            // "last_used_login_method") — see the lastLoginMethod plugin's
            // default cookieName. Do not "fix" this back to
            // better_auth.last_login_method; that name matches nothing.
            name: 'better-auth.last_used_login_method',
            type: 'cookie',
          },
          {
            id: 'color-mode',
            name: 'nuxt-color-mode',
            type: 'localStorage',
          },
          {
            id: 'color-mode-cookie',
            name: 'nuxt-color-mode',
            type: 'cookie',
          },
          {
            id: 'file-manager-view-mode',
            name: 'file-manager-view-mode',
            type: 'localStorage',
          },
          {
            id: 'reasoning-expanded',
            name: 'settings_reasoning_expanded',
            type: 'localStorage',
          },
          {
            id: 'reasoning-auto-hide',
            name: 'settings_reasoning_auto_hide',
            type: 'localStorage',
          },
          {
            id: 'reasoning-level',
            name: 'settings_reasoning_level',
            type: 'localStorage',
          },
          {
            id: 'exa-search-level',
            name: 'settings_exa_search_level',
            type: 'localStorage',
          },
          {
            id: 'chat-input',
            name: 'chat_input',
            type: 'localStorage',
          },
          {
            id: 'model',
            name: 'model',
            type: 'localStorage',
          },
          {
            id: 'video-player',
            name: 'video-player',
            type: 'localStorage',
          },
          {
            id: 'sidebar-pinned',
            name: 'settings_sidebar_pinned',
            type: 'localStorage',
          },
          {
            id: 'side-panel-width',
            name: 'besidka:side-panel-width',
            type: 'localStorage',
          },
          {
            id: 'favorite-models',
            name: 'settings_favorite_models',
            type: 'localStorage',
          },
          {
            id: 'favorite-gateway-models',
            name: 'settings_favorite_gateway_models',
            type: 'localStorage',
          },
          {
            id: 'web-search-tool',
            name: 'settings_web_search_tool',
            type: 'localStorage',
          },
          {
            id: 'web-search-auto',
            name: 'settings_web_search_auto',
            type: 'localStorage',
          },
          {
            id: 'knowledge-cache-info-seen',
            name: 'knowledge-cache-info-seen',
            type: 'localStorage',
          },
        ],
      },
      {
        id: 'analytics',
        entries: [],
      },
      // {
      //   id: 'marketing',
      //   entries: [],
      // },
    ],
  },
  mdc: {
    remarkPlugins: {
      'remark-breaks': {},
    },
    rehypePlugins: {
      'rehype-strip-directive-props': stripDirectivePropsPlugin,
    },
    highlight: {
      shikiEngine: 'javascript',
    },
  },
  content: {
    // Nuxt Content forces D1 on the cloudflare_module preset (even in dev,
    // where wrangler provides a local D1 emulation), so we always point it
    // at the dedicated CONTENT_DB binding — never the app's `DB` binding.
    // Do NOT override this to sqlite for dev: the module's cloudflare
    // preset silently switches sqlite back to D1 with the default `DB`
    // binding, mixing content tables into the app database.
    //
    // The client-side dump endpoint
    // (/__nuxt_content/<collection>/sql_dump.txt) is broken in dev by the
    // wrangler ASSETS proxy binding — fixed by
    // server/plugins/content-assets-dev.ts (see its comment).
    //
    // The landing page is runtime SSR: CONTENT_DB is queried at runtime on
    // each cache miss (see routeRules '/' swr above). It is NOT prerendered.
    database: {
      type: 'd1',
      bindingName: 'CONTENT_DB',
    },
  },
  studio: {
    repository: {
      provider: 'github',
      owner: 'besidka',
      repo: 'besidka',
      branch: 'main',
      private: false,
    },
    editor: {
      iconLibraries: ['lucide', 'streamline-logos'],
    },
    git: {
      commit: {
        messagePrefix: 'content:',
      },
    },
  },
  // https://stackblitz.com/edit/vite-pwa-nuxt-42xnmfqg?file=playground%2Fnuxt.config.ts
  pwa: {
    registerWebManifestInRouteRules: true,
    strategies: 'injectManifest',
    srcDir: 'service-worker',
    filename: 'sw.ts',
    injectManifest: {
      injectionPoint: '',
      rollupFormat: 'iife',
      buildPlugins: {
        vite: [
          {
            name: 'besidka:sw-build-id',
            config: () => {
              return { define: { __SW_BUILD_ID__: JSON.stringify(buildId) } }
            },
          },
        ],
      },
    },
    client: {
      installPrompt: true,
      periodicSyncForUpdates: 60 * 5,
    },
  },
})
