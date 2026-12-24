export const BUILD_ASSET_KEY_PREFIX = 'build-asset:'

/**
 * Counted from the upload of a build, while its files are needed when the next
 * build replaces it. So it must be longer than the longest pause between two
 * production deploys.
 */
export const BUILD_ASSET_ARCHIVE_TTL_SECONDS = 30 * 24 * 60 * 60

const HASHED_BUILD_ASSET = /^(?:[\w.-]+[.-])?[\w-]{8}\.(?:js|css)$/

/**
 * Whether a file directly under `/_nuxt/` is kept in the build asset archive:
 * a script or style whose name ends with its content hash, such as
 * `BdYGvvOj.js` or `document-render-Cb54ubTD.js`. The name then stands for
 * one content forever. Files under `/_nuxt/builds/` never match, because
 * `01.build-freshness.client.ts` reads them to learn which build an edge
 * really serves.
 */
export function isArchivedBuildAssetName(name: string): boolean {
  return name.length <= 200 && HASHED_BUILD_ASSET.test(name)
}
