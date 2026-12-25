import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { keyGuideSchema } from '../../../shared/utils/key-guide-schema'
import { GUIDE_ONLY_SUBJECT_IDS } from '../../../shared/utils/key-guide-subjects'
import { providerMeta } from '../../../shared/utils/provider-meta'

const guidesDirectory = join(process.cwd(), 'content/key-guides')
const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*-api-key\.md$/
const guideOnlySubjectIds: readonly string[] = GUIDE_ONLY_SUBJECT_IDS

const guideFiles = readdirSync(guidesDirectory).filter((fileName) => {
  return fileName.endsWith('.md')
})

async function readFrontmatter(
  fileName: string,
): Promise<Record<string, unknown>> {
  const source = readFileSync(join(guidesDirectory, fileName), 'utf8')
  const { data } = await parseMarkdown(source)

  return data as Record<string, unknown>
}

function validVideo(overrides: Record<string, unknown> = {}) {
  return {
    src: '/videos/key-guide-google.mp4',
    poster: '/key-guides/google.webp',
    duration: 'PT34S',
    uploadDate: '2026-10-20',
    ...overrides,
  }
}

function validGuide(): Record<string, unknown> {
  return {
    provider: 'google',
    shortTitle: 'Gemini',
    description: 'Create a Gemini API key',
    updatedAt: '2026-10-20',
    keyUrl: 'https://aistudio.google.com/apikey',
    checkedAt: '2026-10-20',
    requirements: {
      card: false,
      sources: [{ label: 'Docs', url: 'https://ai.google.dev/docs' }],
    },
  }
}

describe('content/key-guides', () => {
  it('has at least one guide', () => {
    expect(guideFiles.length).toBeGreaterThan(0)
  })

  it('has a unique short title without "API key" for the footer', async () => {
    const shortTitles = await Promise.all(guideFiles.map(async (fileName) => {
      return (await readFrontmatter(fileName)).shortTitle
    }))

    expect(new Set(shortTitles).size).toBe(guideFiles.length)

    for (const shortTitle of shortTitles) {
      expect(shortTitle).toEqual(expect.any(String))
      expect(shortTitle).not.toMatch(/api key/i)
    }
  })

  it('has at most one guide per provider', async () => {
    const providers = await Promise.all(guideFiles.map(async (fileName) => {
      return (await readFrontmatter(fileName)).provider
    }))

    expect(new Set(providers).size).toBe(providers.length)
  })

  for (const fileName of guideFiles) {
    describe(fileName, () => {
      it('uses a query-shaped <name>-api-key slug, or the subject id for '
        + 'a guide-only subject', async () => {
        const frontmatter = await readFrontmatter(fileName)
        const provider = String(frontmatter.provider)

        if (guideOnlySubjectIds.includes(provider)) {
          expect(fileName).toBe(`${provider}.md`)

          return
        }

        expect(fileName).toMatch(SLUG_PATTERN)
      })

      it('names a known provider id or a guide-only subject id', async () => {
        const frontmatter = await readFrontmatter(fileName)
        const provider = String(frontmatter.provider)

        expect(
          Object.hasOwn(providerMeta, provider)
          || guideOnlySubjectIds.includes(provider),
        ).toBe(true)
      })

      it('points the video and poster at the provider files, with an '
        + 'optional ?v=<n> cache-busting version', async () => {
        const frontmatter = await readFrontmatter(fileName)
        const video = frontmatter.video as
          | { src: string, poster: string }
          | undefined

        if (!video) {
          return
        }

        const provider = String(frontmatter.provider)

        expect(video.src).toMatch(
          new RegExp(`^/videos/key-guide-${provider}\\.mp4(\\?v=\\d+)?$`),
        )
        expect(video.poster).toMatch(
          new RegExp(`^/key-guides/${provider}\\.webp(\\?v=\\d+)?$`),
        )
        expect(existsSync(join(
          process.cwd(),
          'public',
          video.poster.split('?')[0]!,
        ))).toBe(true)
      })

      it('offers 1080, 720 and 360 renditions of its own provider, the '
        + '720 one being video.src and each with an optional ?v=<n>',
      async () => {
        const frontmatter = await readFrontmatter(fileName)
        const video = frontmatter.video as
          | {
            src: string
            qualities: Array<{ src: string, size: number }>
          }
          | undefined

        if (!video) {
          return
        }

        const provider = String(frontmatter.provider)

        const renditionSource = (suffix: string) => {
          return expect.stringMatching(new RegExp(
            `^/videos/key-guide-${provider}${suffix}\\.mp4(\\?v=\\d+)?$`,
          ))
        }

        expect(video.qualities).toEqual([
          { src: renditionSource('-1080'), size: 1080 },
          { src: video.src, size: 720 },
          { src: renditionSource('-360'), size: 360 },
        ])
      })

      it('parses against the keyGuides schema', async () => {
        const frontmatter = await readFrontmatter(fileName)
        const result = keyGuideSchema.safeParse(frontmatter)

        expect(
          result.success ? [] : result.error.issues,
          `${fileName} frontmatter issues`,
        ).toEqual([])
      })
    })
  }
})

describe('keyGuideSchema', () => {
  it('accepts a minimal valid guide', () => {
    expect(keyGuideSchema.safeParse(validGuide()).success).toBe(true)
  })

  it('accepts a guide with a faq and without one', () => {
    const withFaq = keyGuideSchema.safeParse({
      ...validGuide(),
      faq: [{ question: 'Why?', answer: 'Because **markdown**.' }],
    })
    const withoutFaq = keyGuideSchema.safeParse(validGuide())

    expect(withFaq.success).toBe(true)
    expect(withoutFaq.success && withoutFaq.data.faq).toBeUndefined()
  })

  it.each([
    [{ question: 'Why?' }],
    [{ answer: 'Because.' }],
    [{ question: 1, answer: 'Because.' }],
  ])('rejects the malformed faq item %j', (item) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      faq: [item],
    })

    expect(result.success).toBe(false)
  })

  it('carries a faq in the Gemini guide that parses against the schema',
    async () => {
      const frontmatter = await readFrontmatter('gemini-api-key.md')
      const faq = frontmatter.faq as Array<Record<string, unknown>>
      const result = keyGuideSchema.safeParse(frontmatter)

      expect(faq.length).toBeGreaterThan(0)
      expect(
        result.success ? [] : result.error.issues,
        'gemini-api-key.md frontmatter issues',
      ).toEqual([])
      expect(result.success).toBe(true)
    })

  it('accepts a guide with a complete video', () => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo(),
    })

    expect(result.success).toBe(true)
  })

  it.each([
    'http://example.com/keys',
    'javascript:alert(1)',
    '/relative/keys',
  ])('rejects keyUrl = %s', (keyUrl) => {
    const result = keyGuideSchema.safeParse({ ...validGuide(), keyUrl })

    expect(result.success).toBe(false)
  })

  it.each([
    ['src', '//evil.example/video.mp4'],
    ['src', '/\\evil.example/video.mp4'],
    ['src', 'http://example.com/video.mp4'],
    ['src', 'video.mp4'],
    ['poster', 'data:image/png;base64,AAAA'],
    ['poster', '//evil.example/poster.webp'],
    ['duration', '34'],
  ])('rejects video.%s = %s', (field, value) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({ [field]: value }),
    })

    expect(result.success).toBe(false)
  })

  it('rejects a non-https source url', () => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      requirements: {
        card: false,
        sources: [{ label: 'Docs', url: 'http://example.com' }],
      },
    })

    expect(result.success).toBe(false)
  })

  it.each([
    '2026-10-20',
    '2026-10-20T00:00:00+00:00',
    '2026-10-20T09:30:00+02:00',
    '2026-10-20T09:30:00Z',
  ])('accepts video.uploadDate = %s', (uploadDate) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({ uploadDate }),
    })

    expect(result.success).toBe(true)
  })

  it.each([
    '',
    'yesterday',
    '20/10/2026',
    '2026-10-20T00:00:00',
    '2026-10-20T00:00',
    '2026-10-20 00:00:00+00:00',
    '2026-02-30',
    '2026-10-20T00:00:00+0000',
  ])('rejects video.uploadDate = %j', (uploadDate) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({ uploadDate }),
    })

    expect(result.success).toBe(false)
  })

  it.each([
    '/videos/key-guide-google.mp4',
    'https://cdn.example.com/key-guide-google.mp4',
  ])('accepts the video url %s', (src) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({ src }),
    })

    expect(result.success).toBe(true)
  })

  it.each([
    ['src', '/videos/key-guide-google.mp4?v=2'],
    ['poster', '/key-guides/google.webp?v=2'],
    ['src', 'https://cdn.example.com/key-guide-google.mp4?v=2'],
  ])('accepts a cache-busting query on video.%s = %s', (field, value) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({ [field]: value }),
    })

    expect(result.success).toBe(true)
  })

  it('accepts video qualities and defaults them to an empty list', () => {
    const withQualities = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({
        qualities: [
          { src: '/videos/key-guide-google-1080.mp4', size: 1080 },
          { src: '/videos/key-guide-google.mp4?v=2', size: 720, label: 'HD' },
        ],
      }),
    })
    const withoutQualities = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo(),
    })

    expect(withQualities.success).toBe(true)
    expect(withoutQualities.success && withoutQualities.data.video?.qualities)
      .toEqual([])
  })

  it.each([
    ['src', '//evil.example/key-guide-google-360.mp4'],
    ['src', 'http://example.com/key-guide-google-360.mp4'],
    ['src', 'key-guide-google-360.mp4'],
    ['size', 0],
    ['size', -360],
    ['size', 360.5],
    ['size', '360'],
  ])('rejects video.qualities %s = %s', (field, value) => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({
        qualities: [{
          src: '/videos/key-guide-google-360.mp4',
          size: 360,
          [field]: value,
        }],
      }),
    })

    expect(result.success).toBe(false)
  })

  it.each(GUIDE_ONLY_SUBJECT_IDS)(
    'accepts the guide-only subject id %s',
    (provider) => {
      const result = keyGuideSchema.safeParse({ ...validGuide(), provider })

      expect(result.success).toBe(true)
    },
  )

  it('accepts a guide-only subject with a video named after its id', () => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      provider: 'google-oauth-client',
      video: validVideo({
        src: '/videos/key-guide-google-oauth-client.mp4',
        poster: '/key-guides/google-oauth-client.webp',
      }),
    })

    expect(result.success).toBe(true)
  })

  it('rejects an unknown provider id', () => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      provider: 'not-a-provider',
    })

    expect(result.success).toBe(false)
  })

  it('rejects a near-miss of a guide-only subject id', () => {
    const result = keyGuideSchema.safeParse({
      ...validGuide(),
      provider: 'google-oauth',
    })

    expect(result.success).toBe(false)
  })

  it('accepts video markers and defaults them to an empty list', () => {
    const withMarkers = keyGuideSchema.safeParse({
      ...validGuide(),
      video: validVideo({
        markers: [
          { time: '0:00', label: 'Start' },
          { time: '1:05', label: 'Next' },
        ],
      }),
    })
    const withoutMarkers = keyGuideSchema.parse({
      ...validGuide(),
      video: validVideo(),
    })

    expect(withMarkers.success).toBe(true)
    expect(withoutMarkers.video?.markers).toEqual([])
  })

  it.each(['12', '0:75', 'soon', '0:3.5'])(
    'rejects the marker timecode %s',
    (time) => {
      const result = keyGuideSchema.safeParse({
        ...validGuide(),
        video: validVideo({ markers: [{ time, label: 'Bad' }] }),
      })

      expect(result.success).toBe(false)
    },
  )
})
