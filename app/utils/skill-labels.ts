import type { SkillLicenseClass, SkillSourceKind } from '#shared/utils/skills-policy'
import type { SkillVersionSummary } from '#shared/types/skills.d'
import { BESIDKA_CHAT_CLIENT_ID } from '#shared/utils/besidka-chat-client'
import { formatGithubSourceVersion } from '#shared/utils/skills/release'

const LICENSE_LABELS: Record<SkillLicenseClass, string> = {
  open: 'Open license',
  custom: 'Custom license',
  none: 'No license stated',
  restricted: 'Restricted license',
  authored: 'Written by you',
}

/**
 * A version the assistant or a connected app wrote is never classed as the
 * user's own work, so an edit of the user's own skill reads "none" there. "No
 * license stated" would sound like someone else's unlicensed skill.
 */
export function getSkillLicenseLabel(
  licenseClass: SkillLicenseClass,
  sourceKind: SkillSourceKind | null = null,
): string {
  return licenseClass === 'none' && sourceKind === 'mcp'
    ? 'No license file'
    : LICENSE_LABELS[licenseClass]
}

function shortSha(
  version: Pick<
    SkillVersionSummary,
    'sourceKind' | 'sourceRef' | 'sourceVersion'
  >,
): string {
  const label = version.sourceKind === 'github'
    ? formatGithubSourceVersion(version)
    : null

  return label ? ` @${label}` : ''
}

/**
 * How a version came to be, in the words of the Versions list: "Edited in
 * Besidka", "Imported @abc1234", "From a connected app, pending". A chat writes
 * through the same tools as a connected app, under its own client id.
 */
export function describeSkillVersionOrigin(
  version: Pick<
    SkillVersionSummary,
    | 'origin'
    | 'sourceKind'
    | 'sourceRef'
    | 'sourceVersion'
    | 'createdByClientId'
    | 'isPending'
  >,
): string {
  const suffix = version.isPending ? ', pending' : ''

  switch (version.origin) {
    case 'import':
      return `Imported${shortSha(version)}${suffix}`
    case 'update':
      return `Updated from the source${shortSha(version)}${suffix}`
    case 'editor':
      return `Edited in Besidka${suffix}`
    case 'template':
      return `Created from a template${suffix}`
    case 'mcp':
      return version.createdByClientId === BESIDKA_CHAT_CLIENT_ID
        ? `Written by the assistant in a chat${suffix}`
        : `From a connected app${suffix}`
    case 'rename':
      return `Renamed${suffix}`
    case 'restore':
      return `Restored from an older version${suffix}`
    case 'share':
      return `From a shared link${suffix}`
  }
}

const UPSTREAM_ORIGINS: readonly string[] = ['import', 'update']
const LOCAL_EDIT_ORIGINS: readonly string[] = [
  'editor',
  'template',
  'mcp',
  'rename',
  'restore',
]

/**
 * The versions newer than the last import or update that are local edits, the
 * same rule the server applies when it checks GitHub: accepting an update
 * replaces those edits, so the review warns about them.
 */
export function findLocalEditsSinceImport(
  versions: Array<Pick<SkillVersionSummary, 'version' | 'origin' | 'isPending'>>,
): Array<{ version: number, origin: string }> {
  const settled = versions.filter(version => !version.isPending)
  const lastUpstream = Math.max(
    0,
    ...settled
      .filter(version => UPSTREAM_ORIGINS.includes(version.origin))
      .map(version => version.version),
  )

  return settled
    .filter((version) => {
      return version.version > lastUpstream
        && LOCAL_EDIT_ORIGINS.includes(version.origin)
    })
    .sort((left, right) => left.version - right.version)
    .map((version) => {
      return { version: version.version, origin: version.origin }
    })
}
