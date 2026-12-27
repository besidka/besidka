import { globSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  DIAGRAM_COPY_MENU_ITEMS,
  DIAGRAM_DOWNLOAD_MENU_ITEMS,
} from '@besidka/artifacts-protocol/diagram-menus'
import type { ClientBundleScanOptions } from '@nuxt/icon/utils'
import {
  collectionNames,
  IconUsageScanner,
  resolveBundleIcons,
} from '@nuxt/icon/utils'
import { describe, expect, it, vi } from 'vitest'
import { GOOGLE_G_ICON, GOOGLE_SLIDES_ICON } from '../../../shared/utils/google-brand-icons'
import { GOOGLE_FILE_KIND_ICONS } from '../../../shared/utils/google-created-file'
import { isGuideOnlySubjectId } from '../../../shared/utils/key-guide-subjects'

vi.stubGlobal('defineNuxtConfig', <Configuration>(configuration: Configuration) => {
  return configuration
})
vi.stubEnv('NUXT_PUBLIC_BASE_URL', '')

const { default: configuration } = await import('../../../nuxt.config')

const KEY_GUIDES_DIRECTORY = join(process.cwd(), 'content/key-guides')
const SOURCE_FILES
  = '{app,shared,content,providers,server,modules}/**/*.{vue,ts,md,yml,json}'
const ICON_PACKAGE_SCOPE = '@iconify-json/'
/** OAuth scopes that look like icons of the `memory` set. */
const NOT_ICONS = ['memory:read', 'memory:write']

const { dependencies, devDependencies } = JSON.parse(
  readSource('package.json'),
) as Record<'dependencies' | 'devDependencies', Record<string, string>>
const installedIconSets = Object.keys({ ...dependencies, ...devDependencies })
  .filter(name => name.startsWith(ICON_PACKAGE_SCOPE))
  .map(name => name.slice(ICON_PACKAGE_SCOPE.length))
// The scanner of the module does not know every set, `thesvg` for example, so
// the installed ones are added here.
const iconSetPattern = [...new Set([...installedIconSets, ...collectionNames])]
  .sort((first, second) => second.length - first.length)
  .join('|')
const ICON_NAME_PATTERN = new RegExp(
  `(?<![\\w-])(?:${iconSetPattern}):[a-z0-9]+(?:-[a-z0-9]+)*`,
  'g',
)
const COMPUTED_ICON_NAME_PATTERN = new RegExp(
  `(?<![\\w-])(?:${installedIconSets.join('|')}):(?:\\$\\{|['"]\\s*\\+)`,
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

describe('icons in the client bundle', async () => {
  const { clientBundle, customCollections } = (configuration as unknown as {
    icon: {
      clientBundle: {
        icons: string[]
        includeCustomCollections: boolean
        scan: ClientBundleScanOptions
      }
      customCollections: { prefix: string }[]
    }
  }).icon
  const sourceFiles = globSync(SOURCE_FILES, { cwd: process.cwd() })
  const bundledCollectionPrefixes = clientBundle.includeCustomCollections
    ? customCollections.map(collection => `${collection.prefix}:`)
    : []
  // The same two steps as the build, so an icon that the module does not find
  // or cannot load is missing here too.
  const { collections, failed } = await resolveBundleIcons({
    icons: clientBundle.icons,
    scannedIcons: await new IconUsageScanner(clientBundle.scan)
      .scanFiles(process.cwd()),
  })
  const bundledIcons = new Set(collections.flatMap(({ prefix, icons }) => {
    return Object.keys(icons).map(name => `${prefix}:${name}`)
  }))

  function isInClientBundle(name: string): boolean {
    return bundledIcons.has(name)
      || bundledCollectionPrefixes.some((prefix) => {
        return name.startsWith(prefix)
      })
  }

  it('include every icon that a source file names, because the build drops a '
    + 'name it cannot resolve without an error', () => {
    const used = iconNamesIn(sourceFiles)

    expect(used.size).toBeGreaterThan(200)

    const missing = [...used.entries()]
      .filter(([name]) => {
        return !NOT_ICONS.includes(name) && !isInClientBundle(name)
      })
      .map(([name, files]) => `${name} (${files.join(', ')})`)

    expect(missing).toEqual([])
    expect(failed).toEqual([])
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
