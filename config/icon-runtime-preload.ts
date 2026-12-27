interface ManifestChunk {
  isEntry?: boolean
  imports?: string[]
}

const ICON_RUNTIME_SUFFIX
  = '/@nuxt/icon/dist/runtime/components/css-runtime.js'

/**
 * Makes every page preload the chunk that holds the icon runtime and all
 * bundled icons (BES-833). `@nuxt/icon` imports that chunk only when the first
 * icon renders in the browser, so without the preload the icon's place stays
 * empty for one more round trip. A chunk that the manifest lists as an import
 * of the entry gets a `modulepreload` link; the entry file itself does not
 * change.
 */
export function preloadIconRuntime(
  manifest: Record<string, ManifestChunk>,
): void {
  const iconRuntime = Object.keys(manifest).find((id) => {
    return id.endsWith(ICON_RUNTIME_SUFFIX)
  })
  const entries = Object.values(manifest).filter(chunk => chunk.isEntry)

  if (!iconRuntime || !entries.length) {
    throw new Error(
      `The build has no chunk for ${ICON_RUNTIME_SUFFIX}. An update of `
      + '@nuxt/icon may have moved it: see docs/nuxt-icon-collections.md',
    )
  }

  for (const entry of entries) {
    entry.imports = [...new Set([...entry.imports ?? [], iconRuntime])]
  }
}
