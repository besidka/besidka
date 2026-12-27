import { globSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  DIAGRAM_COPY_MENU_ITEMS,
  DIAGRAM_DOWNLOAD_MENU_ITEMS,
} from '@besidka/artifacts-protocol/diagram-menus'
import { describe, expect, it, vi } from 'vitest'
import { GOOGLE_G_ICON, GOOGLE_SLIDES_ICON } from '../../../shared/utils/google-brand-icons'
import { GOOGLE_FILE_KIND_ICONS } from '../../../shared/utils/google-created-file'
import { isGuideOnlySubjectId } from '../../../shared/utils/key-guide-subjects'

vi.stubGlobal('defineNuxtConfig', <Configuration>(configuration: Configuration) => {
  return configuration
})
vi.stubEnv('NUXT_PUBLIC_BASE_URL', '')

const { default: configuration } = await import('../../../nuxt.config')

interface IconSet {
  icons: Record<string, unknown>
  aliases?: Record<string, unknown>
}

const KEY_GUIDES_DIRECTORY = join(process.cwd(), 'content/key-guides')
const SOURCE_FILES
  = '{app,shared,content,providers,server,modules}/**/*.{vue,ts,md,yml,json}'
const ICON_SETS = [
  'lucide',
  'simple-icons',
  'bxl',
  'streamline-logos',
  'logos',
  'thesvg',
]
const ICON_NAME_PATTERN = new RegExp(
  `(?<![\\w-])(?:${ICON_SETS.join('|')}):[a-z0-9]+(?:-[a-z0-9]+)*`,
  'g',
)
const COMPUTED_ICON_NAME_PATTERN = new RegExp(
  `(?:${ICON_SETS.join('|')}):(?:\\$\\{|['"]\\s*\\+)`,
)

function readSource(file: string): string {
  return readFileSync(join(process.cwd(), file), 'utf8')
}

function iconNamesIn(files: string[]): Map<string, string[]> {
  const found = new Map<string, string[]>()

  for (const file of files) {
    for (const [name] of readSource(file).matchAll(ICON_NAME_PATTERN)) {
      found.set(name, [...(found.get(name) ?? []), file])
    }
  }

  return found
}

describe('icons in the client bundle', () => {
  const { clientBundle, customCollections } = (configuration as unknown as {
    icon: {
      clientBundle: {
        icons: string[]
        includeCustomCollections: boolean
        scan: { globInclude: string[] }
      }
      customCollections: { prefix: string }[]
    }
  }).icon
  const sourceFiles = globSync(SOURCE_FILES, { cwd: process.cwd() })
  const scannedIcons = iconNamesIn(
    globSync(clientBundle.scan.globInclude, { cwd: process.cwd() }),
  )
  const bundledCollectionPrefixes = clientBundle.includeCustomCollections
    ? customCollections.map(collection => `${collection.prefix}:`)
    : []

  function isInClientBundle(name: string): boolean {
    return scannedIcons.has(name)
      || clientBundle.icons.includes(name)
      || bundledCollectionPrefixes.some((prefix) => {
        return name.startsWith(prefix)
      })
  }

  it('include every icon that a source file names', () => {
    const used = iconNamesIn(sourceFiles)

    expect(used.size).toBeGreaterThan(200)

    const missing = [...used.entries()]
      .filter(([name]) => !isInClientBundle(name))
      .map(([name, files]) => `${name} (${files.join(', ')})`)

    expect(missing).toEqual([])
  })

  it('exist in the installed icon sets, because the build drops an unknown '
    + 'name without an error', () => {
    const iconSets = new Map(ICON_SETS.map((prefix) => {
      const iconSet = JSON.parse(
        readSource(`node_modules/@iconify-json/${prefix}/icons.json`),
      ) as IconSet

      return [prefix, iconSet]
    }))
    const unknown = [...scannedIcons.keys(), ...clientBundle.icons]
      .filter((name) => {
        const [prefix, icon] = name.split(':') as [string, string]
        const iconSet = iconSets.get(prefix)

        return !iconSet?.icons[icon] && !iconSet?.aliases?.[icon]
      })

    expect(unknown).toEqual([])
  })

  it('include the diagram menu icons, the only names built from a variable',
    () => {
      const filesWithComputedNames = sourceFiles.filter((file) => {
        return COMPUTED_ICON_NAME_PATTERN.test(readSource(file))
      })

      expect(filesWithComputedNames).toEqual([
        'app/utils/mermaid-menu-actions.ts',
      ])

      for (const item of [
        ...DIAGRAM_COPY_MENU_ITEMS,
        ...DIAGRAM_DOWNLOAD_MENU_ITEMS,
      ]) {
        expect(clientBundle.icons).toContain(`lucide:${item.icon}`)
      }
    })

  it('include the Google mark and every logo of a created Google file card',
    () => {
      expect(isInClientBundle(GOOGLE_G_ICON)).toBe(true)

      for (const icon of Object.values(GOOGLE_FILE_KIND_ICONS)) {
        expect(isInClientBundle(icon), icon).toBe(true)
      }

      expect(isInClientBundle(GOOGLE_SLIDES_ICON)).toBe(true)
    })

  it('include the logo of every provider with a key guide, which the landing '
    + 'footer shows', () => {
    const providerIconSource = readSource('app/components/ProviderIcon.vue')
    const providerIds = readdirSync(KEY_GUIDES_DIRECTORY)
      .map((file) => {
        const source = readFileSync(join(KEY_GUIDES_DIRECTORY, file), 'utf8')

        return source.match(/^provider: (.+)$/m)?.[1] ?? file
      })
      .filter(providerId => !isGuideOnlySubjectId(providerId))

    expect(providerIds.length).toBeGreaterThan(0)

    const missing = providerIds.filter((providerId) => {
      if (providerIconSource.includes(
        `resolvedProviderId === '${providerId}'`,
      )) {
        return false
      }

      const iconName = providerIconSource.match(
        new RegExp(`^  ${providerId}: '(.+)',$`, 'm'),
      )?.[1]

      return !iconName || !isInClientBundle(iconName)
    })

    expect(missing).toEqual([])
  })
})
