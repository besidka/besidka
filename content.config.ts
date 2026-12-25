import { defineCollection, defineContentConfig } from '@nuxt/content'
import { defineSitemapSchema } from '@nuxtjs/sitemap/content'
import { z } from 'zod'
import {
  guideVideoSchema,
  httpsUrl,
  keyGuideSchema,
} from './shared/utils/key-guide-schema'

/**
 * Nuxt Content collections.
 *
 * `landing` powers the home page (content/index.md), edited visually in Nuxt
 * Studio. ALL structured data lives in the frontmatter so it renders as Studio
 * Page Settings forms:
 *   - hero       – main hero section (feeds the LandingHero component)
 *   - carousel   – product screenshots
 *   - steps      – how-it-works steps
 *   - features   – feature grid items
 *   - useCases   – optional and currently unused; the landing page renders no
 *                  use-case cards, so content/index.md does not set it
 *   - faqs       – FAQ entries (also emitted as FAQPage JSON-LD)
 *
 * The markdown body is the chat-style conversation built from custom MDC
 * components in `app/components/content/`; those widgets read data from
 * inject('home:data') — no data is passed inline in the body.
 *
 * WARNING: keep this schema in sync with the top-level frontmatter keys in
 * content/index.md. Nuxt Content + Studio on the cloudflare_module preset do
 * NOT migrate the dev content table when fields are added — the persistent
 * D1 emulation keeps the old column set and Studio then errors with
 * "table _content_landing has N columns but M values". After adding or
 * removing a field here, delete the dev content DB and restart so the table
 * is recreated with the new columns:
 *   rm .data/content/contents.sqlite
 * (Do NOT run `pnpm run db:reset` — that resets the app D1, not this one.)
 */
const cta = z.object({
  label: z.string().describe('Button text'),
  href: z.string().describe('Link target — an in-app path (/signup) or a URL'),
  icon: z
    .string()
    .optional()
    .describe('Optional icon name, e.g. lucide:arrow-right or streamline-logos:github-logo-2-solid'),
})

export default defineContentConfig({
  collections: {
    landing: defineCollection({
      type: 'page',
      source: 'index.md',
      schema: z.object({
        description: z
          .string()
          .describe('SEO meta description and social share text'),
        hero: z
          .object({
            eyebrow: z
              .string()
              .optional()
              .describe('Small uppercase tagline shown above the headline'),
            headline: z.string().describe('Main headline (the page H1)'),
            subheadline: z
              .string()
              .optional()
              .describe('Supporting sentence under the headline'),
            primaryCta: cta.describe('Primary call-to-action button'),
            secondaryCta: cta
              .optional()
              .describe('Secondary call-to-action button'),
            guideLink: cta
              .optional()
              .describe('Small text link under the call-to-action buttons'),
          })
          .describe('Hero section'),
        carousel: z
          .array(
            z.object({
              src: z
                .string()
                .describe(
                  'Image path, e.g. /carousel/any-model.webp',
                ),
              alt: z
                .string()
                .describe('Alt text for accessibility/SEO'),
              caption: z
                .string()
                .optional()
                .describe('Caption shown under the image'),
            }),
          )
          .default([])
          .describe('Product screenshots shown in the carousel'),
        steps: z
          .array(
            z.object({
              icon: z
                .string()
                .describe('Lucide icon name, e.g. lucide:user-plus'),
              title: z.string().describe('Step title'),
              body: z.string().describe('Step description'),
            }),
          )
          .default([])
          .describe('How-it-works steps'),
        features: z
          .array(
            z.object({
              icon: z.string().describe('Lucide icon name'),
              title: z.string().describe('Feature title'),
              body: z.string().describe('Feature description'),
            }),
          )
          .default([])
          .describe('Feature grid items'),
        useCases: z
          .array(
            z.object({
              icon: z
                .string()
                .describe('Lucide icon name, e.g. lucide:code-2'),
              persona: z
                .string()
                .describe('Short label for the user type, e.g. Developer'),
              scenario: z
                .string()
                .describe('What this person does with Besidka'),
              payoff: z
                .string()
                .describe('The concrete benefit they get'),
            }),
          )
          .default([])
          .describe('Use-case cards describing who Besidka is for'),
        faqs: z
          .array(
            z.object({
              question: z.string().describe('Question'),
              answer: z.string().describe('Answer'),
            }),
          )
          .default([])
          .describe(
            'FAQ entries — also emitted as FAQPage structured data',
          ),
        benefits: z
          .array(
            z.object({
              icon: z.string().describe('Lucide icon name'),
              title: z.string().describe('Benefit title'),
              body: z
                .string()
                .describe('Customer-outcome description — what\'s in it for me'),
            }),
          )
          .default([])
          .describe(
            'Customer-outcome benefits — distinct from capability features',
          ),
        comparison: z
          .object({
            caption: z
              .string()
              .optional()
              .describe('Accessible table caption, for screen readers only'),
            columns: z
              .array(z.string())
              .default([])
              .describe('Column headers: first is Besidka, then competitors'),
            rows: z
              .array(
                z.object({
                  label: z
                    .string()
                    .describe('Row label describing the criterion'),
                  group: z
                    .string()
                    .optional()
                    .describe(
                      'Topic heading behind the button. Leave it empty only'
                      + ' for a row of the short table that is always shown.',
                    ),
                  values: z
                    .array(z.string())
                    .default([])
                    .describe(
                      'Cell values matching column order. "yes" and "no" show'
                      + ' a mark, "Yes, in the mobile app" adds a line under'
                      + ' the row name, "Not listed" shows a dash, any other'
                      + ' short text is shown as written.',
                    ),
                }),
              )
              .default([])
              .describe('Table rows'),
            moreLabel: z
              .string()
              .optional()
              .describe('Button that opens the rows with a group'),
            note: z
              .string()
              .optional()
              .describe('Worked cost example shown below the table'),
            method: z
              .string()
              .optional()
              .describe(
                'How the plans were compared, shown behind "How we compared"',
              ),
            priceDate: z
              .string()
              .optional()
              .describe(
                'Date competitor prices were checked, ISO format, e.g.'
                + ' 2026-10-20. Shown as "Checked 20 October 2026";'
                + ' any other text is shown as written.',
              ),
            sources: z
              .array(
                z.object({
                  label: z
                    .string()
                    .describe('Link text, e.g. "ChatGPT Go"'),
                  url: httpsUrl
                    .describe('Official page the price or feature came from'),
                }),
              )
              .optional()
              .describe(
                'Official pages the comparison was checked against,'
                + ' shown as a Sources line under the table',
              ),
          })
          .optional()
          .describe('Competitor comparison table data'),
        video: z
          .object({
            src: z
              .string()
              .optional()
              .describe(
                'Default video URL, e.g. /videos/demo.mp4 from CMS_BUCKET',
              ),
            poster: z
              .string()
              .optional()
              .describe('Poster image URL shown before the video plays'),
            caption: z
              .string()
              .optional()
              .describe('Short caption displayed below the video player'),
            qualities: z
              .array(
                z.object({
                  src: z
                    .string()
                    .describe('Resolution URL, e.g. /videos/demo-720.mp4'),
                  size: z
                    .number()
                    .describe('Frame height in px, e.g. 720 (quality key)'),
                  label: z
                    .string()
                    .optional()
                    .describe('Optional label; defaults to "${size}p"'),
                }),
              )
              .default([])
              .describe('Selectable resolutions for the quality menu'),
            captions: z
              .array(
                z.object({
                  src: z
                    .string()
                    .describe('WebVTT URL, e.g. /videos/demo.en.vtt'),
                  label: z
                    .string()
                    .describe('Menu label, e.g. "English"'),
                  srclang: z
                    .string()
                    .describe('BCP 47 language tag, e.g. "en"'),
                  default: z
                    .boolean()
                    .optional()
                    .describe('Active by default when true'),
                }),
              )
              .default([])
              .describe('WebVTT caption tracks'),
            markers: z
              .array(
                z.object({
                  time: z
                    .string()
                    .describe('Timecode "m:ss"/"mm:ss"/"h:mm:ss", e.g. 0:12'),
                  label: z
                    .string()
                    .describe('Chapter label shown on hover, e.g. "Projects"'),
                }),
              )
              .default([])
              .describe('Chapter markers rendered on the progress bar'),
            thumbnails: z
              .boolean()
              .optional()
              .describe(
                'Generate hover preview thumbnails on the client'
                + ' via mediabunny (default true)',
              ),
          })
          .optional()
          .describe('Demo video shown in the how-it-works section'),
      }),
    }),
    legal: defineCollection({
      type: 'page',
      source: 'legal/*.md',
      schema: z.object({
        description: z
          .string()
          .describe('SEO meta description and social share text'),
        updatedAt: z
          .string()
          .describe(
            'ISO date this document last changed, e.g. 2026-07-26. Shown to'
            + ' users — bump it whenever the substance changes.',
          ),
        summary: z
          .string()
          .optional()
          .describe(
            'Plain-language summary shown above the formal text. GDPR Art. 12'
            + ' requires clear and plain language; this is where it lives.',
          ),
      }),
    }),
    // Indexable explainer pages (content/guides/*.md), one route each in
    // app/pages. Capped at two or three routes — see docs/seo.md.
    guides: defineCollection({
      type: 'page',
      source: 'guides/*.md',
      schema: z.object({
        description: z
          .string()
          .describe('SEO meta description and social share text'),
        updatedAt: z
          .string()
          .describe(
            'ISO date this guide last changed, e.g. 2026-10-11. Shown to'
            + ' users and emitted as the JSON-LD dateModified — bump it'
            + ' whenever the substance changes.',
          ),
        summary: z
          .string()
          .optional()
          .describe('Short plain-language answer shown above the guide'),
        video: guideVideoSchema
          .optional()
          .describe(
            'Walkthrough video shown above the guide. Omit it entirely until'
            + ' a real video exists.',
          ),
      }),
    }),
    help: defineCollection({
      type: 'page',
      source: 'help/*.md',
      schema: z.object({
        description: z
          .string()
          .describe('One plain sentence shown under the section title'),
        order: z
          .number()
          .describe('Position of the section on /help, lowest first'),
        updatedAt: z
          .string()
          .describe('ISO date this section last changed, e.g. 2026-11-30'),
      }),
    }),
    // Public "how to get an API key" pages (content/key-guides/*.md), served at
    // /guides/<slug> by app/pages/guides/[slug].vue. The `/guides` prefix makes
    // the content path equal the public URL, so the sitemap needs no rewrite.
    keyGuides: defineCollection({
      type: 'page',
      source: {
        include: 'key-guides/*.md',
        prefix: '/guides',
      },
      schema: keyGuideSchema.extend({
        sitemap: defineSitemapSchema(),
      }),
    }),
  },
})
